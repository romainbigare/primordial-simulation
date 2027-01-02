// The Earth view's style: the step from the physical colours (reflectances in linear light, colour.wgsl) to a
// hand-painted map, for the Earth view only; the layer views keep the physical colours under their ramp. Each look
// here still means what the model holds: the water's colour is its depth, a beach lies where the ground is low and
// gentle by the liquid, a slope's light is its slope. The kinds' colours are styled on the page (web/src/style.ts).
// Nothing here reads the view: a place keeps its look at any pan or zoom.

// How far the step goes, `STYLE`, 0 (the physical colours) .. 1 (layout.wgsl). At full strength: the colours' departure from their grey is `PAINT_SATURATE`
// stronger, their departure from the middle grey `PAINT_CONTRAST` stronger, and the whole lifted towards white by `PAINT_LIFT`.

// The relief: the light's departure from flat ground's this many times stronger at full strength, held between the
// shade's soft ambient light and the brightest lit side; the shaded side cool, the lit side warm.
const RELIEF = 2.16; const AMBIENT = 0.25; const LIT_TOP = 1.72;
// Steep ground is darker whichever way it faces, by up to `STEEP_SHADE` from a slope of `STEEP_SLOPES.x` (rise over
// run) to `STEEP_SLOPES.y`: a ridge that runs along the light, whose two sides it lights alike, still shows its sides.
// Ground the light does not reach, in the shade of higher ground toward it, is lit by the sky alone, `CAST_SHADE` of the
// light on lit flat ground whichever way it faces (the sun no longer lights its slope: `sun_on`): where the
// slope up to that ground (rock.wgsl `Laid.horizon`) passes the light's rise, eased from `CAST_EDGE.x` under it to
// `CAST_EDGE.y` over it (a soft edge: the sun is a disc and the air scatters its light). The relief finer than the
// samples (relief.wgsl) raises a knob toward the light and lowers a hollow: the slope up to the shading ground falls by
// its height over `CAST_REACH_M`, so a knob rises out of the shade before the ground about it and the shade's edge
// breaks into lit knobs and dark hollows. The edge widens by the knobs' change over `CAST_KNOB_PX` pixels: a knob of a
// few pixels would break it into a pixel's steps.
const STEEP_SHADE = 0.58; const STEEP_SLOPES = vec2f(0.03, 0.7);
const CAST_SHADE = 0.63; const CAST_EDGE = vec2f(-0.17, 0.12); const CAST_REACH_M = 60.0; const CAST_KNOB_PX = 3.0;
// Ground of one colour over kilometres is not of one tone: the Earth view lightens and darkens it by up to `TONE_SWAY`
// either way over the noise of the samples' places (rock.wgsl `sample_place`, from hundreds of metres to a kilometre),
// as a painted map's wash is uneven.
const TONE_SWAY = 0.06;
const SHADE_TINT = vec3f(0.70, 0.85, 1.36); const LIT_TINT = vec3f(1.15, 1.035, 0.85);
// Bare ground is drawn by its grain (a painted map's earth): its colour times a tint at full strength, the tints of its
// grains by their shares. Coarse grain (sand) pale and warm: quartz grains bare of coatings; middle grain (silt) warm;
// fine grain (clay) darker and redder, as the iron oxides that coat it stain it (Schwertmann 1993). Organic matter
// darkens it further towards black-brown, at full strength whatever the style: none of it up to `HUMUS_FROM` of its
// solid volume, all of it from `HUMUS_FULL` (about 1.5 % of its mass), evenly in the logarithm of the share between: a
// soil's lightness falls about with the logarithm of its organic carbon, and a few per cent make it dark (Schulze and
// others 1993; Konen and others 2003).
const SAND_TINT = vec3f(1.58, 1.25, 0.95);
const SILT_TINT = vec3f(1.17, 0.95, 0.86);
const CLAY_TINT = vec3f(1.16, 0.60, 0.49);
const HUMUS_TINT = vec3f(0.43, 0.49, 0.35); const HUMUS_FROM = 0.002; const HUMUS_FULL = 0.02;

// Water seen through: the attenuation of the clearest coastal water, its green and blue drawn stretched (Jerlov 1976,
// type 1 and clearer), so the bed shows to tens of metres, its red half as much as water itself takes it (Pope and
// Fry 1997), so clear shallows over sand turn a little turquoise; beyond the bed's last light the open water's colour, darkening from `OPEN_M` to
// `DEEP_M` deep (linear reflectances).
const CLEAR_ATTENUATION = vec3f(0.26, 0.085, 0.065);
const OPEN_WATER = vec3f(0.022, 0.19, 0.286); const DEEP_WATER_PAINT = vec3f(0.012, 0.075, 0.18);
const OPEN_M: f32 = 30.0; const DEEP_M: f32 = 600.0;
// Inland water by what it holds: one law for every stream and lake (Kirk 1994). Light is attenuated by the water itself
// (`INLAND_CLEAR`, stretched as the clear sea's is), by the organic matter dissolved from organic soils, which takes
// the blue most and the red least (its absorption falls as exp(-0.014 (λ - 440 nm)): Bricaud and others 1981, red,
// green and blue `DOM_SPECTRUM`), and by the grains it carries. What comes back from water too deep to show its bed is
// based on R = 0.33 b_b / (a + b_b) (Gordon and others 1975). The map colours the return from rock flour (`FLOUR_BLUE`).
// Inland water always carries the finest grains and colloids, which hardly settle and scatter the blue most (its wash
// load; with pure water's own scatter, Morel 1974), `BB_FINES` (stretched: a river's backscatter is some 0.01 to 0.05
// per m), so deep water keeps a blue-green hue and is never black. Three more kinds of grains scatter: the load it
// carries (`load` g/m³; `BB_LOAD` a g/m³, brown: a muddy river); rock flour, fresh fine rock ground by ice and snow,
// carried by meltwater, so as much as the ground it runs on lies at melting (`MELT_K`): glacial blue; and the fine calcite
// that warm water lays down, as the solubility of calcium carbonate falls as water warms (whitings, Thompson and others
// 1997), from `WHITING_K.x` to `WHITING_K.y`: turquoise. So cool clear water reads dark blue-green, warm clear water
// turquoise, meltwater bright blue, the water of peat amber to dark brown, a loaded river muddy. The numbers are fitted, on
// that structure, to the colours on screen of clear lakes and rivers of those kinds (the owner's pictures).
// The organic matter dissolved, as its absorption at 440 nm, 1/m (stretched): `DOM_MOST` times how dark the soil is
// with it (`humus`) to the power `DOM_POW` (only peat-dark soils give brown water), none where the ground is frozen, all
// of it from `DOM_THAW.y` (microbes make it in thawed soil). The flour backscatter rises to `FLOUR` times `FLOUR_TINT`
// from `MELT_K.x` to `MELT_K.y` K, then falls to zero from `MELT_K.z` to `MELT_K.w` (below, the water is frozen; above,
// the snow has melted). The map emphasizes the fine grains' blue scatter to give meltwater its bright blue. Calcite
// scatters back up to `WHITING` times `WHITING_TINT`.
const INLAND_CLEAR = vec3f(0.36, 0.067, 0.022);
const DOM_SPECTRUM = vec3f(0.06, 0.25, 0.9); const DOM_MOST = 3.0; const DOM_POW = 2.3; const DOM_THAW = vec2f(273.0, 283.0);
const BB_FINES = vec3f(0.003, 0.003, 0.1); const BACKSCATTER = 0.33;
const BB_LOAD = vec3f(0.05, 0.044, 0.03);
const FLOUR = 1.5; const FLOUR_TINT = vec3f(1.04, 1.0, 3.0); const MELT_K = vec4f(271.0, 273.5, 275.5, 279.0);
const WHITING = 0.36; const WHITING_TINT = vec3f(0.25, 1.0, 0.84); const WHITING_K = vec2f(285.0, 300.0);
// The painted return of the light scattered by rock flour. Its icy blue changes the colour alone.
// How much of the bed shows through still comes from the total attenuation of all the grains.
const FLOUR_BLUE = vec3f(0.045, 0.76, 1.0);
// What inland water takes from light, 1/m, and sends back where it is too deep to show its bed (linear).
struct Optics { k: vec3f, deep: vec3f }
// The meltwater band, with little flour below freezing or after the thaw.
fn meltwater(t: f32) -> f32 { return ease(MELT_K.x, MELT_K.y, t) * (1.0 - ease(MELT_K.z, MELT_K.w, t)); }
// The optics of inland water on ground at `t` K whose soil's organic share is `organic`, carrying `load` g/m³.
fn inland_optics(t: f32, organic: f32, load: f32) -> Optics {
  let dom = DOM_MOST * pow(humus(organic), DOM_POW) * ease(DOM_THAW.x, DOM_THAW.y, t);
  let flour = FLOUR * meltwater(t);
  let whiting = WHITING * ease(WHITING_K.x, WHITING_K.y, t);
  let grains = BB_FINES + whiting * WHITING_TINT + load * BB_LOAD;
  let ice_fines = flour * FLOUR_TINT;
  let a = INLAND_CLEAR + dom * DOM_SPECTRUM + load * LOAD_ATTENUATION;
  let k = a + grains + ice_fines;
  return Optics(k, (BACKSCATTER * grains + FLOUR_BLUE * ice_fines) / k);
}
// A river's water: the grey-green of the fines it washes from its banks, turned to the mud's brown as its load grows
// (water.wgsl `water_body`). Broken water scatters more light than a calm pool. Only the fine rock of meltwater has an icy
// blue return.
const THREAD_SHALLOW = vec3f(0.116, 0.39, 0.34); const THREAD_DEEP = vec3f(0.019, 0.109, 0.215);
const MELT_SHALLOW = vec3f(0.14, 0.46, 0.50); const MELT_DEEP = vec3f(0.026, 0.18, 0.31);
// A riffle lifts up to this share of the thread toward its shallows.
const RIFFLE_LIFT = 0.35;
// The attenuation of an ordinary river's suspended fines, 1/m, keeps the bed visible near the edge while the deep water
// hides even light gravel; a muddy river's (water.wgsl `mud_share`) adds up to `MUD_K`.
const THREAD_FINES = vec3f(1.58, 1.53, 1.39); const MUD_K = vec3f(2.5);
fn channel_optics(t: f32, organic: f32, load: f32, rel: f32, rough: f32) -> Optics {
  let thread = ease(0.0, 1.0, rel) * (1.0 - RIFFLE_LIFT * rough);
  let clear = mix(THREAD_SHALLOW, THREAD_DEEP, thread);
  let ice = mix(MELT_SHALLOW, MELT_DEEP, thread);
  let stain = humus(organic) * ease(DOM_THAW.x, DOM_THAW.y, t);
  let colour = mix(clear, ice, meltwater(t)) / (1.0 + stain * DOM_SPECTRUM);
  let k = inland_optics(t, organic, 0.0).k + THREAD_FINES + mud_share(load) * MUD_K;
  return Optics(k, water_body(colour, 0.5 * thread, load));
}
// Clear inland water at no particular place: no organic matter, no load, cool (the water about a plant's stem,
// `seen_in_liquid`).
fn clear_inland() -> Optics { return inland_optics(WHITING_K.x, 0.0, 0.0); }
// A lake is coloured by its own law (the owner's choice): its attenuation `LAKE_CLEAR` of the way from inland water's
// (`inland_optics`) to the sea's clear water, over `LAKE_WATER`, the turquoise of a clear lake whose fine pale grains
// send the green back with the blue, darkening from `LAKE_OPEN_M` to `LAKE_DEEP_M` deep (as the colour reads its depth)
// into `LAKE_DEEP`, the dark blue green of a deep lake; turbid with its load as the sea is (water.wgsl `loaded_deep`).
const LAKE_CLEAR = 0.85;
const LAKE_WATER = vec3f(0.023, 0.27, 0.30); const LAKE_DEEP = vec3f(0.015, 0.102, 0.20);
const LAKE_OPEN_M: f32 = 6.0; const LAKE_DEEP_M: f32 = 60.0;
// High terrain's share from its height above the sea, m, shared by the ground and plant programs.
const ALPINE_HEIGHT_M = vec2f(500.0, 1800.0);
fn alpine_height(z: f32, sea: f32) -> f32 { return ease(ALPINE_HEIGHT_M.x, ALPINE_HEIGHT_M.y, z - sea); }
// Alpine rock forms fade with their broad beds when they become smaller than the pixel.
const MASS_BAND_M = 140.0;
fn alpine_detail(z: f32, sea: f32, e: f32) -> f32 { return alpine_height(z, sea) * shows_at(MASS_BAND_M, e); }
// Clear high lakes have a blue-green shelf and a deep blue centre. Suspended load still clouds either colour.
const ALPINE_LAKE = vec3f(0.049, 0.32, 0.39); const ALPINE_LAKE_DEEP = vec3f(0.018, 0.114, 0.24);
// Foam at the sea's edge: white, at most this share, over the water shallower than `FOAM_M`. Close up it is the swash's
// lines, which follow the shore (lines of the bed's depth): one at the water's edge and `FOAM_LINES` more, each
// `FOAM_LINE_M` of depth farther out and `FOAM_LINE_FALL` as strong as the last, `FOAM_LINE_W` of that spacing wide to
// each side, soft, and broken along the shore over `FOAM_BREAK_M` (the first at the edge thinned to `FOAM_EDGE_KEPT`
// where it breaks, not gone). Out from the edge the broken waves' foam lies in ragged bands: each wanders across its
// line by `FOAM_WANDER` of the spacing over `FOAM_WANDER_M`, its width varies by half over that, and it breaks where two
// octaves of noise (`FOAM_BREAK_M` and a third of it) fall, into patches with no two alike. Where the lines lie under `FOAM_LINE_PX` pixels apart they are one rim, `FOAM_RIM` of
// the foam.
const FOAM = 0.46; const FOAM_M = 0.4; const FOAM_RGB = vec3f(0.86, 0.97, 0.88);
const FOAM_LINES = 2.0; const FOAM_LINE_M = 0.05; const FOAM_LINE_FALL = 0.55; const FOAM_LINE_W = 0.36;
const FOAM_BREAK_M = 6.0; const FOAM_LINE_PX = vec2f(1.5, 4.0); const FOAM_RIM = 0.39; const FOAM_EDGE_KEPT = 0.4;
const FOAM_WANDER = 0.3; const FOAM_WANDER_M = 4.0;
// The pixels across the foam's band over which it fades in.
const FOAM_PX = vec2f(0.5, 1.5);
// The bed under standing water is drawn this far towards pale sand (`BEACH_SAND` times `BED_TONE`), so shallows read a
// little light over a dark soaked bed too, and the bed's own stones and sand still show.
const BED_LIGHTEN = 0.28; const BED_TONE = 0.85;
// A stream's bed under clear shallow water is wet gravel: darker, `GRAVEL_DARK` of its dry colour, and richer in colour,
// `GRAVEL_SAT` times its dry colour's distance from grey (wet stones take on their own hue as a film of water fills the
// pores that scatter white light: Lekner and Dorf 1988), under a film of algae and fine dead matter that coats its stones
// grey-green, `GRAVEL_FILM` times its colour (from memory).
const GRAVEL_DARK = 0.62; const GRAVEL_SAT = 1.13; const GRAVEL_FILM = vec3f(0.85, 1.1, 0.95);
fn wet_gravel(c: vec3f) -> vec3f { return GRAVEL_DARK * GRAVEL_FILM * max(mix(vec3f(dot(c, LUMA)), c, GRAVEL_SAT), vec3f(0.0)); }
// Lakes and rivers are metres deep where the sea is tens: each is coloured as if `LAKE_SCALE` times as deep, and by
// one law (`river_seen`): lighter towards its shore, where it is less than a rim's depth deep (`LAKE_RIM_M`): a band
// as wide as the bed's slope makes it, wide where the bed is gentle and no narrower than `LAKE_RIM_PX` pixels where
// it is steep, so every shore has its light shallows. Under lake and river alike the bed shows `BED_SHOWN` of its
// light: it reads through the shallows, and the water's own colour stays.
const LAKE_SCALE = 1.5;
const LAKE_RIM_M = 0.3; const LAKE_RIM_PX = 2.5;
// Standing liquid is coloured as shallows out to `SHELF_M` from its waterline, or `LAKE_SHELF_M` on an inland
// shore (as its bed's slope says how deep that lies), or to its rim if that is wider. The bed grades into open water.
const SHELF_M = 30.0; const LAKE_SHELF_M = 90.0;
const BED_SHOWN = 0.8;

// A hot summer day alone gives no tropical coast. Fade through the subtropics between
// these latitudes in degrees, equally on either side of the equator. The band runs north to south.
const TROPICAL_DEG = vec2f(23.5, 35.0);
fn tropics(band: vec2f, south: f32) -> f32 {
  return 1.0 - ease(TROPICAL_DEG.x, TROPICAL_DEG.y, abs(mix(band.x, band.y, south)));
}

// Beach sand (colour_spot.wgsl `beach`), bright and dry; a beach takes this share of its colour from its loose ground's
// own, lifted this many times (washed and dry, a ground is lighter).
// From a sandy shore to a cliff by its slope (rise over run), for the beach and the trees behind it.
const BEACH_SLOPE = 0.15; const ROCK_SLOPE = 0.35;
const BEACH_SAND = vec3f(0.77, 0.54, 0.275);
const BEACH_OWN = 0.3; const BEACH_LIFT = 1.48;

// The weights of red, green and blue in a colour's lightness (Rec. 601).
const LUMA = vec3f(0.299, 0.587, 0.114);

// How many times steeper than it is the ground is shaded: under the low light (`LIGHT`) a gentle slope already
// departs far from flat ground's light, and a steep one must still read steeper.
const EXAGGERATE = 3.4;

// The light from the north-west on ground of slope (gx, gy) (east, south), made `k` times steeper, over the light on
// flat ground.
fn hill_shade(g: vec2f, k: f32) -> f32 {
  let n = -k * g;
  return ((n.x * LIGHT.x + n.y * LIGHT.y + LIGHT.z) / sqrt(dot(n, n) + 1.0)) / LIGHT.z;
}

// The fill light (`FILL`) on ground of slope (gx, gy) made `k` times steeper, over its light on flat ground;
// none where the ground turns from it.
fn fill_shade(g: vec2f, k: f32) -> f32 {
  let n = vec3f(-k * g, 1.0);
  return max(dot(n, FILL), 0.0) / (length(n) * FILL.z);
}

// The sun's light on ground of hill light `shade` (`hill_shade`) under snow `snow` (0..1), over flat ground's: snow
// shows the relief a little more.
fn snow_lit(shade: f32, snow: f32) -> f32 { return 1.0 + (shade - 1.0) * (0.8 + 0.3 * snow); }

// A display colour (the screen's share, 0..1) in the style: more saturated, more contrast, lifted.
fn painted(c: vec3f) -> vec3f {
  let grey = dot(c, LUMA);
  var out = vec3f(grey) + (c - vec3f(grey)) * (1.0 + PAINT_SATURATE * STYLE);
  out = vec3f(0.5) + (out - vec3f(0.5)) * (1.0 + PAINT_CONTRAST * STYLE);
  return mix(out, vec3f(1.0), PAINT_LIFT * STYLE);
}

// The display colour that `painted` made `y` from (its steps backwards: the lift, the contrast, then the saturation,
// which keeps the grey).
fn unpainted(y: vec3f) -> vec3f {
  let out2 = (y - vec3f(PAINT_LIFT * STYLE)) / (1.0 - PAINT_LIFT * STYLE);
  let out1 = vec3f(0.5) + (out2 - vec3f(0.5)) / (1.0 + PAINT_CONTRAST * STYLE);
  let grey = dot(out1, LUMA);
  return vec3f(grey) + (out1 - vec3f(grey)) / (1.0 + PAINT_SATURATE * STYLE);
}

// The light on ground whose light is `x` times flat ground's: its departure made stronger, held softly between the
// ambient light and the lit top.
fn relief_light(x: f32) -> f32 {
  let k = 1.0 + (x - 1.0) * (1.0 + (RELIEF - 1.0) * STYLE);
  // Below 1 it falls towards the ambient light, above towards the top, each as steeply as k at 1 (no crease).
  if (k < 1.0) { return AMBIENT + (1.0 - AMBIENT) * exp((k - 1.0) / (1.0 - AMBIENT)); }
  return LIT_TOP - (LIT_TOP - 1.0) * exp(-(k - 1.0) / (LIT_TOP - 1.0));
}

// What the colour of dry ground of slope `slope` (rise over run) is multiplied by where the slope up to the highest
// ground toward the light is `horizon` and the fine relief raises the point `knob.x` m, that changing by `knob.y` m
// across a pixel: its steepness' shade and the shade cast on it (`STEEP_SHADE`, `CAST_SHADE`).
fn relief_shade(slope: f32, horizon: f32, knob: vec2f) -> f32 {
  return mix(1.0, STEEP_SHADE, smoothstep(STEEP_SLOPES.x, STEEP_SLOPES.y, slope)) * mix(1.0, CAST_SHADE, cast_unlit(horizon, knob));
}
// How far ground of horizon `horizon` and fine relief `knob` (`relief_shade`) lies in the shade higher ground casts,
// 0 (lit) .. 1.
fn cast_unlit(horizon: f32, knob: vec2f) -> f32 {
  let wide = CAST_KNOB_PX * knob.y / CAST_REACH_M;
  return smoothstep(CAST_EDGE.x - wide, CAST_EDGE.y + wide, horizon - knob.x / CAST_REACH_M - LIGHT.z / length(LIGHT.xy));
}
// The sun's light on ground of slope `g` made `k` times steeper (`hill_shade`) where it lies in the cast shade as far as
// `unlit` (`cast_unlit`): there the sun does not reach it, and its slope's turn to the sun is no longer seen (the shade
// itself is `relief_shade`'s).
fn sun_on(g: vec2f, k: f32, unlit: f32) -> f32 { return mix(hill_shade(g, k), 1.0, unlit); }

// What the Earth view's colours of dry ground of slope `slope` (rise over run, as drawn) are multiplied by, as the
// screen shows them: its steepness' shade and the shade cast on it (`relief_shade`, of `horizon` and `knob`), its tone
// `tone` (`tone_of`), and the dark of its gullies' broad hollows and of its rills' floors where it stands `fold` and
// `rill` high in them. One rule for the ground and for the plants drawn one by one on it (live_map.wgsl, mark.wgsl
// `foot`), so a wood's crowns take the shade the field under them takes.
fn dry_shade(slope: f32, horizon: f32, knob: vec2f, tone: f32, fold: f32, rill: f32) -> f32 {
  return relief_shade(slope, horizon, knob) * tone * hollow_tone(fold) * rill_tone(rill);
}

// What the colour of the dry ground is multiplied by where the noise of the samples' places is `n` (`TONE_SWAY`).
fn tone_of(n: f32) -> f32 { return 1.0 + TONE_SWAY * clamp(n, -1.0, 1.0); }

// The broad hollows of the gullies are darker and their tops lighter by up to `HOLLOW_TONE`: less of the sky reaches a
// hollow, and its soil is damper (a painted map's shading of its valleys). What the colour of dry ground is multiplied
// by where it stands `fold` high in them (gullies.wgsl `Gullies.fold`, 0 a floor .. 1 a top).
const HOLLOW_TONE = 0.235;
fn hollow_tone(fold: f32) -> f32 { return 1.0 + HOLLOW_TONE * (2.0 * fold - 1.0); }
// So are a rill's floor and its crests, by up to `RILL_TONE` (`Gullies.rill`): the shade of a groove in any light, so a
// slope the sun lights whole still shows its grain.
const RILL_TONE = 0.09;
fn rill_tone(rill: f32) -> f32 { return 1.0 + RILL_TONE * (2.0 * rill - 1.0); }

// Ground turned from the low sun is lit by the sky's light alone, which lights it the more the more it faces the sky
// opposite the sun: a fill light from the south-west, `FILL.z` up (a unit vector), adds `FILL_SHARE` of the ambient
// light in the shade (none on lit ground), so a shaded wall still shows its gullies, not a flat dark stain.
const FILL = vec3f(-0.612, 0.612, 0.5); const FILL_SHARE = 0.37;
// The light on ground lit `lit` (`relief_light`) whose fill light is `fill` (style.wgsl `fill_shade`).
fn filled(lit: f32, fill: f32) -> f32 { return lit + ease(1.0, AMBIENT, lit) * AMBIENT * FILL_SHARE * fill; }

// What the colour of ground whose share `bare` is bare, and whose share `seen` shows its soil from above
// (`Ground.seen`), is multiplied by: its bare part tinted by its grain `grain` (`Spot.grain`: the shares of coarse and
// fine grain and of organic matter) as `SAND_TINT` to `CLAY_TINT` say, and the soil seen darkened by its organic matter
// (`humus`). The grain's tint is even in its shares, so the mean of patches of grain is the tint of their mean grain;
// the organic share is the cells', with no patches.
fn bare_tint(bare: f32, seen: f32, grain: vec4f) -> vec3f {
  let mineral = grain.x * SAND_TINT + grain.y * CLAY_TINT + max(1.0 - grain.x - grain.y, 0.0) * SILT_TINT;
  return mix(vec3f(1.0), mineral, bare * STYLE) * mix(vec3f(1.0), HUMUS_TINT, seen * humus(grain.z));
}

// How far organic matter of the share `organic` of the solid volume darkens bare ground, 0..1 (`HUMUS_FROM`).
fn humus(organic: f32) -> f32 { return ease(log(HUMUS_FROM), log(HUMUS_FULL), log(max(organic, HUMUS_FROM))); }

// Linear colour `c` lit by `lit` (`relief_light`), tinted cool in the shade and warm in the light.
fn relief_tint(c: vec3f, lit: f32) -> vec3f {
  let tint = select(mix(vec3f(1.0), SHADE_TINT, ease(1.0, AMBIENT, lit)), mix(vec3f(1.0), LIT_TINT, ease(1.0, LIT_TOP, lit)), lit >= 1.0);
  // A blue sky contributes its own diffuse light in deep shade. The
  // reflected light keeps shaded cliffs distinct from the trunks below.
  let sky = vec3f(0.012, 0.024, 0.052) * ease(1.0, AMBIENT, lit);
  return c * lit * mix(vec3f(1.0), tint, STYLE) + STYLE * sky;
}

// How far from its shore standing liquid `depth` m deep lies, 0 at its edge to 1 where it is as deep as its rim: its
// bed rises at `slope` (rise over run) to a rim `rim_m` deep, seen at `e` m a pixel (`LAKE_RIM_PX`). The share of
// the deep water's colour it takes (`river_seen`'s `rel`: a lake's shallows are a river's).
fn shore_rim(depth: f32, slope: f32, e: f32, rim_m: f32) -> f32 {
  return ease(0.0, rim_depth(slope, e, rim_m), depth);
}
// The depth from which standing liquid is past its shore's band, m (`shore_rim`).
fn rim_depth(slope: f32, e: f32, rim_m: f32) -> f32 { return max(rim_m, slope * LAKE_RIM_PX * e); }

// A channel is a thin line of water decimetres deep: coloured by that depth alone it shows only its bed, a grey line
// of gravel. A map draws a river as water, and its bed's shape is what reads: it is coloured as its own depth as a
// lake's (`LAKE_SCALE`) and `RIVER_SEEN_M` more where it is as deep as the channel law makes its middle, that share
// (`rel`) to the power `RIVER_SEEN_POW`: the shallows show their bed, the deep thread is darker and greener. Standing
// liquid past its shore's band is coloured `STANDING_SEEN_M` deeper (`rel` how far through the band), so its open
// water reads as water over a shallow shelf too, and its shallows grade to it.
// Near, where a pixel takes under `RIVER_TRUE_E.y` m (all of it under `.x`), a channel's water is seen as it is: the
// `RIVER_SEEN_M` more takes the share of it its middle's depth is of `RIVER_SEEN_FULL_M`, so a stream a hand deep shows
// its bed's stones through clear water, and a river a metre deep or more is
// drawn as from afar (a stream 5 cm deep coloured by the far rule would read as flat, bright, opaque cyan close up).
const RIVER_SEEN_M = 5.0; const RIVER_SEEN_POW = 1.6; const STANDING_SEEN_M = 8.0;
const RIVER_SEEN_FULL_M = 0.64; const RIVER_TRUE_E = vec2f(0.05, 0.3);
// The depth a channel's water `depth` m deep is coloured as, `rel` of the depth of its middle by the channel law, seen
// at `e` m a pixel.
fn river_seen(depth: f32, rel: f32, e: f32) -> f32 {
  let middle = depth / max(rel, 1e-3);
  let extra = mix(min(middle / RIVER_SEEN_FULL_M, 1.0), 1.0, ease(RIVER_TRUE_E.x, RIVER_TRUE_E.y, e));
  return LAKE_SCALE * depth + RIVER_SEEN_M * pow(max(rel, 0.0), RIVER_SEEN_POW) * extra;
}
// The depth standing liquid `depth` m deep (as a lake's) is coloured as, `rel` of the way through its shore's band.
fn standing_seen(depth: f32, rel: f32) -> f32 { return LAKE_SCALE * depth + STANDING_SEEN_M * pow(max(rel, 0.0), RIVER_SEEN_POW); }

// Bed `bed` (linear, lit) seen through `depth` m of water in the style of optics `o` (`inland_optics`), whose surface
// has slope g with waves of mean square slope `hidden` too small to show (water.wgsl `surface_seen`), seen from the
// map's view: the bed lightened (`BED_LIGHTEN`), over the water's deep colour; the sky a flat surface mirrors drawn at
// `SHEEN` of its light (a painted map shows the water's own colour first: the sky would grey every water alike), the
// play of light of its waves, and of those too small to show, whole; the light a wave's tilt takes from the flat
// surface's mirrored sky is not taken from the water's own colour (a mirror adds light, it takes none: the sheen is no
// less than none).
const SHEEN = 0.24;
fn painted_through(bed: vec3f, depth: f32, g: vec2f, hidden: f32, o: Optics, lift: f32) -> vec3f {
  let t = exp(-2.0 * o.k * depth);
  return mix(bed, BEACH_SAND * BED_TONE, BED_LIGHTEN * lift) * t + o.deep * (1.0 - t) + painted_reflection(g, hidden);
}
fn painted_reflection(g: vec2f, hidden: f32) -> vec3f {
  let flat = surface_seen(vec2f(0.0), MAP_VIEW, 0.0);
  return max(surface_seen(g, MAP_VIEW, hidden) - (1.0 - SHEEN) * flat, vec3f(0.0));
}
// Painted light returned over pale tropical sand (linear) and its attenuation per metre.
// Red fades first. The cyan return builds as the wet bed fades from view.
const SHOAL_WATER = vec3f(0.078, 0.52, 0.45);
const SHOAL_ATTENUATION = vec3f(0.62, 0.26, 0.23);
// A mineral or muddy sea bed keeps most of its own colour. Shell-rich shoals
// receive the full painted lightening; lakes keep their existing bed treatment.
const MIN_COAST_BED_LIFT = 0.25;
// Standing liquid, `sea` of it the sea's (the rest a lake's, its inland optics `o`), carrying `load` g/m³: the sea's
// clear water over the open sea's colour, which darkens with depth; a lake's (`LAKE_CLEAR`) over its own colour
// (`LAKE_WATER`); each turbid with its load (water.wgsl `loaded_k`).
// The shoal's share and light come from colour.wgsl `sand_shoal`.
fn standing_painted(bed: vec3f, depth: f32, shoal: vec2f, hidden: f32, sea: f32, o: Optics, load: f32, alpine: f32) -> vec3f {
  let open = mix(OPEN_WATER, DEEP_WATER_PAINT, ease(log(OPEN_M), log(DEEP_M), log(max(depth, 1.0))));
  let deep = ease(log(LAKE_OPEN_M), log(LAKE_DEEP_M), log(max(depth, 1.0)));
  let lake = mix(mix(LAKE_WATER, LAKE_DEEP, deep), mix(ALPINE_LAKE, ALPINE_LAKE_DEEP, deep), alpine);
  let clear = mix(CLEAR_ATTENUATION, SHOAL_ATTENUATION, shoal.x);
  let k = mix(o.k, loaded_k(clear, load), mix(LAKE_CLEAR, 1.0, sea));
  let colour = mix(mix(lake, open, sea), SHOAL_WATER * shoal.y, shoal.x);
  let lift = mix(1.0, mix(MIN_COAST_BED_LIFT, 1.0, shoal.x), sea);
  return painted_through(bed, depth, vec2f(0.0), hidden, Optics(k, loaded_deep(colour, load)), lift);
}

// A point of a plant of colour `c` (linear) `height` m over the ground at its foot, where liquid stands `depth` m deep
// over its foot (0: on land): over the surface as it is; under it seen as the water drawn shows its bed
// (`standing_painted`: a pond's, where the plants stand), through the share of the water's column over the foot that
// lies over the point, the column seen as deep as the map draws it on the flat ground the plants stand on
// (`standing_seen`, `shore_rim`): a shallow root shows dimly, one near the bed takes the bed's look and the water's
// colour; where it meets the surface, within `e` m of height (a pixel), lighter by `WATERLINE` of the sky's light (the
// surface's ring about a stem, `waterline_ring`).
const WATERLINE = 0.25;
fn seen_in_liquid(c: vec3f, depth: f32, height: f32, e: f32) -> vec3f {
  if (depth <= 0.0) { return c; }
  let below = depth - height;
  var seen = c;
  if (below > 0.0) {
    let column = standing_seen(depth, shore_rim(depth, 0.0, e, LAKE_RIM_M));
    seen = standing_painted(BED_SHOWN * c, column * min(below / depth, 1.0), vec2f(0.0), 0.0, 0.0, clear_inland(), 0.0, 0.0);
  }
  return seen + waterline_ring(depth, below, e) * SKY;
}
// The share of the sky's light the surface's ring lays about a stem, where a point lies `below` m under a surface `depth` m
// over the foot, within `e` m of it. A ring shows from a few pixels of depth on: over the foot of a stem in less, it is
// the stem's own foot row that it would light, a line across the sprite's width.
fn waterline_ring(depth: f32, below: f32, e: f32) -> f32 {
  return WATERLINE * (1.0 - smoothstep(0.0, e, abs(below))) * smoothstep(e, 3.0 * e, depth);
}
// The same where the liquid is a flood's sheet (`FLOOD_K`): the colour of a point under its surface, and how much of the
// water drawn behind it that colour hides. Under the surface a point is seen through the silt: it keeps what the silt lets
// through (Beer-Lambert) and the rest is the sheet's own colour behind it, as drawn there, so a trunk fades into the
// water about it and is cut by no flat edge; where it meets the surface lies a ring of the sky's light, `FLOOD_RING` of a clear liquid's (silt dulls it).
const FLOOD_RING = 0.4;
// How much of a shadow falls on a flood's sheet `depth` m deep, 0..1: on the muddy surface a shadow shows only as far as
// the light reaches the bed through the silt (Beer-Lambert, as `flood_wade`), plus `FLOOD_SHADOW` of it, which the
// water's own body, lit and unlit, always keeps.
const FLOOD_SHADOW = 0.25;
fn flood_shadow(depth: f32) -> f32 {
  return FLOOD_SHADOW + (1.0 - FLOOD_SHADOW) * dot(exp(-2.0 * FLOOD_K * depth), vec3f(1.0 / 3.0));
}
fn flood_wade(c: vec3f, depth: f32, height: f32, e: f32) -> vec4f {
  let below = depth - height;
  let ring = FLOOD_RING * waterline_ring(depth, below, e);
  var seen = c;
  var hides = 1.0;
  if (below > 0.0) {
    let t = exp(-2.0 * FLOOD_K * below);
    hides = dot(t, vec3f(1.0 / 3.0));
    seen = c * t / hides;
  }
  return vec4f(seen + ring * SKY, max(hides, ring));
}

// The foam over water `depth` m deep at `at` where the bed rises at `slope` (rise over run), seen at `e` m a pixel: its
// lines (`FOAM_LINES`) where they show, else its rim; fading out as its band grows narrower than a pixel (`FOAM_PX`),
// where it would only show the pixels. (Where that fades it to none nothing more is read; and more than `FOAM_PAST` of
// the lines' spacing past the last line, the lines are none: a line's wander and width reach 0.68 of it at most.)
const FOAM_PAST = 1.0;
// From this many metres a pixel on, the foam of a shore is its rim alone.
const FOAM_LINES_UNTIL_E = 20.0;
fn foam(depth: f32, slope: f32, e: f32, at: vec2f) -> f32 {
  let rise = max(slope, 1e-3);
  let shows = ease(FOAM_PX.x, FOAM_PX.y, FOAM_M / rise / max(e, 1e-3));
  if (shows <= 0.0) { return 0.0; }
  var white = FOAM_RIM * (1.0 - ease(0.0, FOAM_M, depth));
  // (The lines' breaks cannot show in a draw from far, draw.wgsl `least_e`: there the foam is its rim, and the lines
  // are skipped.)
  if (least_e() < FOAM_LINES_UNTIL_E) {
    let lines = ease(FOAM_LINE_PX.x, FOAM_LINE_PX.y, FOAM_LINE_M / rise / max(e, 1e-3));
    // The lines, counted from the edge of the water drawn (`FILM_M`): the nearest one's share at this depth.
    let x = max(depth - FILM_M, 0.0) / FOAM_LINE_M;
    var line = 0.0;
    if (lines > 0.0 && x <= FOAM_LINES + FOAM_PAST) {
      let k = min(floor(x + 0.5), FOAM_LINES);
      let n = noise_turned(at / FOAM_BREAK_M + 7.3 * k, 110);
      if (k == 0.0) {
        line = (1.0 - smoothstep(0.0, FOAM_LINE_W, x)) * mix(FOAM_EDGE_KEPT, 1.0, ease(-0.2, 0.3, n));
      } else {
        let wander = noise_turned(at / FOAM_WANDER_M + 3.1 * k, 115);
        let across = abs(x - k + FOAM_WANDER * wander) / (FOAM_LINE_W * (1.0 + 0.5 * noise_turned(at / FOAM_WANDER_M + 5.7, 116)));
        let breaks = smoothstep(-0.1, 0.45, n + 0.5 * noise_turned(at * (3.0 / FOAM_BREAK_M) + 1.9 * k, 117));
        line = (1.0 - smoothstep(0.3, 1.0, across)) * breaks * pow(FOAM_LINE_FALL, k);
      }
    }
    white = mix(white, line, lines);
  }
  return FOAM * white * shows;
}

// The marks (cover.wgsl): each mark differs a little from its kind in hue and tone. A mark's hue turns from its kind's
// by up to this many radians either way, and its tone by up to this share.
const HUE_JITTER = 0.2; const TONE_JITTER = 0.2;

// Colour `c` (linear) of a mark turned in hue and tone by its own random numbers `r` (0..1 each): a turn about the grey
// axis keeps its lightness.
fn vary(c: vec3f, r: vec2f) -> vec3f {
  let turn = HUE_JITTER * (2.0 * r.x - 1.0);
  let k = (1.0 - cos(turn)) / 3.0;
  let q = sin(turn) * 0.57735;
  let m = mat3x3f(cos(turn) + k, k + q, k - q, k - q, cos(turn) + k, k + q, k + q, k - q, cos(turn) + k);
  return clamp(m * c, vec3f(0.0), vec3f(1.0)) * (1.0 + TONE_JITTER * (2.0 * r.y - 1.0));
}
