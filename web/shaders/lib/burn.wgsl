// Burn scars and cured grass on the live map's dry ground (land.wgsl), from what fire did on each square (fire.wgsl):
// in the patches of a square's scar, the ground is black with char and grey with ash where the flames left it, the char
// fades to the scorched brown of bare burnt soil and that to the ground's own colour as the months pass, under the
// plants that come back by the core's own numbers (the cover's field, drawn as it is). The Earth view draws the cured
// leaves standing as straw over the cover.

// Reflectances, linear (char: fire.wgsl `CHAR`): ash, grey to white where the flames burnt all (white ash 30 to 50 %,
// grey ash about 15 %: Smith and Hudak 2005, Bodí and others 2014); scorched soil, the reddish brown of mineral soil
// heated and bared (Certini 2005).
const ASH = vec3f(0.36, 0.35, 0.33);
const SCORCHED = vec3f(0.20, 0.12, 0.07);
// Cured leaves standing cover all but e^-1 of a herb layer at this much, kg/m² (a dry grass sward holds a few tenths
// of a kg/m² of standing dead leaf, from memory); the Earth view tints the low plants' cover towards straw by that share
// (`STRAW`, the pale yellow of dry grass in the style).
const CURED_HIDES_KG = 0.15; const STRAW = vec3f(0.62, 0.50, 0.22);
// The char's photograph (fire.jpg's second layer, burnt ground: char, ash, needles and stalks left) is this many metres
// across; up close it gives the char its own colours about the char's (its colour over its mean, squared: the photograph
// is of a weathered burn, a fresh one's grey ash and pale stalks stand out of blacker char). A fire leaves `UNBURNT` of
// the ground it runs over only scorched, in ragged spots from `UNBURNT_M` across (a burn's patchiness down to the
// metre: Key and Benson 2006, read).
const CHAR_PHOTO_M = 1.0; const UNBURNT = 0.07; const UNBURNT_M = 0.6; const UNBURNT_OCTAVES = 2;
// The unburnt spots' edge fades over this much of the spots' noise either side (soft, as char thins out at its edge).
const UNBURNT_EDGE = 0.2;
// Ash lies in drifts where the fuel lay thickest (logs, shrubs, litter heaped), from `ASH_DRIFT_M` across (noise stream
// `ASH_NOISE`), as much of the ground as the scar's ash covers: seen close, a point is ash or char; as a drift takes
// fewer pixels than `ASH_PX.y`, down to `ASH_PX.x`, their mean (a noise of a few pixels reads as grain, not drifts;
// the span is wide, so the drifts come out of the mean over several steps of zoom).
const ASH_DRIFT_M = 8.0; const ASH_OCTAVES = 4; const ASH_NOISE = 94; const ASH_EDGE = 0.3; const ASH_PX = vec2f(2.0, 16.0);

// Far away, where they are not drawn one by one (cover.wgsl, snag.wgsl), the Earth view draws the dead trees standing
// on a patch as specks of their bark and shadow (cover_field.wgsl `specks`), as many as the marks draw near: one at
// most a cell of the trees' lattice (fire.wgsl `dead_in_cell`), each as wide as the ground one covers (fire.wgsl
// `dead_seen_w`).
const DEAD_BARK = vec3f(0.035, 0.032, 0.03);

// Spot p with the marks of fire on it: where it lies dry, the share of it under a scar (`Spot.scar.x`), how much of it
// is char, ash and scorched soil (`.yzw`); in the Earth view its cover tinted by the cured leaves standing in it, under
// the dead trees of its patch seen from afar (`dead_far`).
// (The fire's numbers at the spot are read once, where it lies dry and the page draws fire, `fire_at`.)
fn burnt_spot(p: Spot) -> Spot {
  let fired = p.depth <= 0.0 && fire.map.x > 0.0;
  var f = FireAt();
  var seen = p.at;
  if (fired) {
    // (Seen from far, the fire's squares are read about points moved along noise: its marks wander over the land, not in
    // the squares' own blends.)
    let far = ease(ASH_FAR_E.x, ASH_FAR_E.y, p.e);
    let drawn = vec2f(ragged(p.at, p.e, ASH_WARP_M, 3, ASH_WARP_NOISE), ragged(p.at, p.e, ASH_WARP_M, 3, ASH_WARP_NOISE + 1));
    seen = p.at + far * ASH_WARP * fire.map.x * drawn;
    f = fire_at(seen);
  }
  return dead_far(scarred(p, f, seen, fired), f, fired);
}

// The dead trees standing at spot p as its field is read (cover_patch.wgsl `dead_here`: the rest of the cells' and its
// patch's over the share of it the patch takes) seen from afar, in the Earth view, where it lies dry: specks as many as
// their walls make, those of a burn spread over its cell on the land it burnt (fire_burn.wgsl `dead_on_scar`), as far as the
// marks do not draw them one by one, and no more than the marks would. The fire's numbers there are `f`, where `fired`
// (`burnt_spot`). Where no square holds the trees' lattice (side 0), the marks draw no dead tree, nor do the specks.
fn dead_far(p: Spot, f: FireAt, fired: bool) -> Spot {
  var q = p;
  let side = cover_look.sides[STANDS];
  if (p.depth > 0.0 || !styled() || side <= 0.0) { return q; }
  let dead = dead_here();
  q.dead_wood = ease(COMPOSE_FOREST_DEAD.x, COMPOSE_FOREST_DEAD.y, dead.x);
  if (dead.x <= 0.0 || dead.y <= 0.0) { return q; }
  // (Drawn one by one as they take pixels enough, by the test the marks take them by: mark_dead.wgsl `dead_decided`.)
  let w = dead_seen_w(dead.y);
  let near = cover_look.shown[STANDS] * as_crown(w, p.e);
  if (near >= 1.0) { return q; }
  var on_scar = 1.0;
  if (cell_patch == 0 && fired) { on_scar = dead_on_scar(f, dead.z, p.scar.x); }
  let per_m2 = min(on_scar * dead_in_cell(p.at, dead.x / snag_kg(dead.y), side), 1.0) / (side * side);
  let seen = specks(p.at, w, per_m2 * 0.25 * PI * w * w, p.e, 89);
  let share = seen.on * (1.0 - near);
  q.cover = vec4f(DEAD_BARK * seen.tone * share + q.cover.rgb * (1.0 - share), share + q.cover.a * (1.0 - share));
  return q;
}

// Spot p with the scar and the cured leaves of fire on it, the fire's numbers there `f` read at the point `seen` (the
// spot's own, or moved along noise: all of one scar is read at one point, its share, rank, age and burn), where `fired`
// (`burnt_spot`).
fn scarred(p: Spot, f: FireAt, seen: vec2f, fired: bool) -> Spot {
  var q = p;
  // (Squares of side 0: the page knows no fire, or draws none, fire.ts `groundBinds`.)
  if (!fired) { return q; }
  if (styled() && f.cured > 0.0) {
    // (The cured leaves stand in the low plants: the share of the cover that is theirs takes the tint.)
    let cured = low_seen(p) * -expm1(-f.cured / CURED_HIDES_KG);
    let rest = q.cover - q.alpine_living;
    q.cover = vec4f(mix(rest.rgb, STRAW * rest.a, cured) + q.alpine_living.rgb, q.cover.a);
  }
  let b = burn_at(seen, p.e);
  q.scar = scar_of(f, b, seen, p.e);
  // The Earth view draws the plants on a scar burnt (as the marks drawn one by one, cover.wgsl).
  if (styled()) { q.cover = burnt_field(q.cover, low_seen(p), plant_fire(f, q.scar, b), q.scar.x); }
  return q;
}

// The share of the cover of spot p seen from above that is its low plants: their share of the ground (`Spot.low`)
// less what the trees' crowns over them hide (`Spot.canopy`), over the cover's share. The trees' crowns are not low
// plants: they take neither the cured leaves' straw nor a burn of the low plants.
fn low_seen(p: Spot) -> f32 { return min(p.low * (1.0 - min(p.canopy, 1.0)) / max(p.cover.a, 1e-3), 1.0); }

// The low plants on a scar burnt away in its flames and grow back by e^-(months / `LOW_REGROW_MONTHS`) (fire.wgsl). The woody plants its burn killed stand dead and bare, charred
// (`DEAD_BARK`), covering `BARE_COVER` of what their crowns did (a bare crown's stems and twigs hide about a third of
// the ground under them: from memory); from afar they fall and give way by e^-(months / `DEAD_STAND_MONTHS`) (the
// years over which the dead trees drawn one by one break down, snag.wgsl `BREAK_YEARS`).
const BARE_COVER = 0.3; const DEAD_STAND_MONTHS = 96.0;

// The cover `c` of the field (premultiplied), `low` of it low plants, on a scar of share `scar` with fire `g` on its
// plants (fire_burn.wgsl `plant_fire`): the low plants on it burnt away, the woody plants it killed dead and bare, the rest
// sooted and burning as a front passes.
fn burnt_field(c: vec4f, low: f32, g: vec4f, scar: f32) -> vec4f {
  let burnt = low * scar * exp(-g.z / LOW_REGROW_MONTHS);
  let dead = (1.0 - low) * g.y * exp(-g.z / DEAD_STAND_MONTHS);
  let living = max(1.0 - burnt - dead, 0.0);
  return vec4f(burnt_plant(c.rgb, c.a, g.x, g.w) * living + DEAD_BARK * c.a * BARE_COVER * dead, c.a * (living + BARE_COVER * dead));
}

// A scar is not paint. Its share (fire_burn.wgsl `under_share`, eased over a wide zone at its edge) is drawn as burnt and
// spared ground in islands from `SCAR_ISLAND_M` across down (`SCAR_ISLAND_OCTAVES`, noise stream `SCAR_NOISE`), a point
// burnt where the share passes its islands' number, eased over `SCAR_ISLAND_EDGE` of it; so the edge breaks into
// spared islands and stray burnt spots, and the share is kept on the mean. The ash gathers in the hollows and washes
// thin off the rises: `ASH_LOW` times the scar's ash in the lowest of the hollows (`Spot.hollow`) to `ASH_HIGH` on the
// highest. The scorched soil is its own soil burnt: `SCORCH_SOIL` of the way from `SCORCHED` to the soil's colour times
// `SCORCH_TINT` (a soil's iron reddens and its organic matter chars, Certini 2005).
// White ash covers at most `ASH_COVER` of a fresh burn's ground, in its drifts: the rest is char (a fresh crown fire's
// ground reads black with grey ash in patches, not grey: Smith and Hudak 2005, read).
const ASH_COVER = 0.45;
// Seen from far (a pixel `ASH_FAR_E.x` to `ASH_FAR_E.y` m, none nearer), the ash is not a map of the core's squares: it keeps
// `ASH_FAR` of itself, mottled soft (`ASH_MOTTLE_M` across, `ASH_MOTTLE_NOISE`) and drawn out into streaks `ASH_STREAK` times
// as long as wide along the prevailing wind (east), and the burn is mostly dark char.
const ASH_FAR_E = vec2f(2.0, 8.0); const ASH_FAR = 0.55; const ASH_MOTTLE_M = 260.0; const ASH_MOTTLE_NOISE = 97; const ASH_STREAK = 5.0;
// The squares are read about points moved by `ASH_WARP` of a square's side, along noise `ASH_WARP_M` across (`ASH_WARP_NOISE`).
const ASH_WARP = 0.25; const ASH_WARP_M = 700.0; const ASH_WARP_NOISE = 98;
const ISLAND_EDGE_PX = 4.0;
const SCAR_ISLAND_M = 60.0; const SCAR_ISLAND_OCTAVES = 5; const SCAR_NOISE = 95; const SCAR_ISLAND_EDGE = 0.45;
// A fire does not blacken evenly: the scar's depth (how much of its marks show) varies over patches from `SCAR_TONE_M` across (noise
// stream `SCAR_TONE_NOISE`) from `SCAR_TONE_LEAST` of itself to all, so a burnt stretch is mottled and its edge thins out, not a flat
// grey shape with an outline.
const SCAR_TONE_M = 120.0; const SCAR_TONE_NOISE = 99; const SCAR_TONE_LEAST = 0.45;
const ASH_LOW = 1.5; const ASH_HIGH = 0.4; const SCORCH_SOIL = 0.85; const SCORCH_TINT = vec3f(0.78, 0.6, 0.5);
// A fire scorches the soil unevenly, as its fuel lay: the scorch is `SCORCH_PATCHY` of itself either way over the
// islands' noise, deepest in the islands' hearts.
const SCORCH_PATCHY = 0.6;
// Exposed rises and wet ground weather a scar faster; hollows shelter it. Low cover hides old scorch.
const SCAR_WEATHER_NOISE = 0.2; const SCAR_WEATHER_RELIEF = 0.4; const SCAR_WEATHER_WET = 0.2; const SCAR_REGROW_HIDE = 0.5;
// The litter, moss and herbs a fire passed over but did not burn are blackened and browned by its heat: under a fresh
// scar the floor goes to `LITTER_SCORCHED` of its own lightness in the scorched soil's hue, as far as the scorch is fresh
// (from memory: scorched leaves lose their green within hours and darken), so its unburnt spots are no pasted shapes of
// the floor's own colour.
const LITTER_SCORCHED = 0.3;
fn scorched_litter(c: vec3f, fresh: f32) -> vec3f {
  return mix(c, LITTER_SCORCHED * dot(c, LUMA) * SCORCH_TINT / dot(SCORCH_TINT, LUMA), fresh);
}

// The Earth view's floor `c` (colour_ground.wgsl `ground_of`) under the scar at spot p: its scorched soil, its char, its ash
// (`burnt_spot`), each over the last, in its islands; up close the char in the photograph's colours and its unburnt
// spots scorched alone, their litter blackened (`scorched_litter`). And the share of the soil's own tint the scar takes: as much as its char, ash or scorch still
// show (an old scar whose marks have faded leaves the soil its colour, not a grey stain).
fn burnt_floor(c: vec3f, p: Spot) -> vec4f {
  var s = p.scar;
  if (s.x <= 0.0) { return vec4f(c, 0.0); }
  let n = smoothstep(-EVEN_ONE, EVEN_ONE, ragged(p.at, p.e, SCAR_ISLAND_M, SCAR_ISLAND_OCTAVES, SCAR_NOISE));
  // (The islands' numbers run over 0..1 widened by their edge, so ground burnt whole keeps no island.)
  let level = s.x * (1.0 + 2.0 * SCAR_ISLAND_EDGE) - SCAR_ISLAND_EDGE;
  // (An island's edge is eased over no fewer than `ISLAND_EDGE_PX` pixels: from far it is a soft change, not a cut line.)
  let edge = max(SCAR_ISLAND_EDGE, ISLAND_EDGE_PX * p.e / (0.5 * SCAR_ISLAND_M));
  s.x = mix(s.x, smoothstep(n - edge, n + edge, level), shows_at(SCAR_ISLAND_M, p.e));
  s.x *= mix(SCAR_TONE_LEAST, 1.0, smoothstep(-EVEN_ONE, EVEN_ONE, ragged(p.at, p.e, SCAR_TONE_M, 4, SCAR_TONE_NOISE)));
  // The recorded age sets the fade; wetness and exposed rises speed weathering, while hollow ground protects it.
  let weather = 1.0 + SCAR_WEATHER_NOISE * (2.0 * n - 1.0) + SCAR_WEATHER_RELIEF * (p.hollow - 0.5) + SCAR_WEATHER_WET * p.filled;
  s.y = pow(s.y, weather);
  s.w = pow(s.w, weather);
  // Existing low cover hides the old soil in patches without creating new vegetation.
  s.x *= 1.0 - SCAR_REGROW_HIDE * clamp(p.low, 0.0, 1.0) * (1.0 - p.scar.w) * (1.0 - n);
  let far = ease(ASH_FAR_E.x, ASH_FAR_E.y, p.e);
  let mottle = 0.5 + 0.5 * ragged(p.at * vec2f(1.0 / ASH_STREAK, 1.0), p.e, ASH_MOTTLE_M / ASH_STREAK, 3, ASH_MOTTLE_NOISE);
  s.z = clamp(ASH_COVER * s.z * mix(ASH_LOW, ASH_HIGH, p.hollow) * mix(1.0, ASH_FAR * (0.3 + 1.4 * mottle), far), 0.0, 1.0);
  s.w = clamp(s.w * (1.0 + SCORCH_PATCHY * (1.0 - 2.0 * n)), 0.0, 1.0);
  let near = shows_at(CHAR_PHOTO_M, p.e);
  var char_rgb = CHAR;
  var char_share = s.y;
  var ash_rgb = ASH;
  var powder = 1.0;
  if (near > 0.0) {
    let g = p.e / CHAR_PHOTO_M;
    let photo_rgb = photo(FIRE_FROM + 1, p.at / CHAR_PHOTO_M, vec2f(g, 0.0), vec2f(0.0, g)) / max(photo_mean(FIRE_FROM + 1), vec3f(1e-3));
    char_rgb = CHAR * mix(vec3f(1.0), photo_rgb * photo_rgb, near);
    // The ash lies thin over the burnt litter: its twigs, needles and stones show through it in their light, and it
    // lies unevenly, thinner where the powder's noise falls (`ash_powder`).
    ash_rgb = ASH * mix(1.0, clamp(dot(photo_rgb, LUMA), ASH_RELIEF.x, ASH_RELIEF.y), ASH_SHOWS * near);
    powder = ash_powder(p, near);
    let spots = smoothstep(-EVEN_ONE, EVEN_ONE, ragged(p.at, p.e, UNBURNT_M, UNBURNT_OCTAVES, 93));
    char_share *= 1.0 - near * shows_at(UNBURNT_M, p.e) * (1.0 - smoothstep(UNBURNT - UNBURNT_EDGE, UNBURNT + UNBURNT_EDGE, spots));
  }
  let litter = scorched_litter(c, p.scar.w);
  var rgb = mix(litter, mix(SCORCHED, litter * SCORCH_TINT, SCORCH_SOIL), s.w);
  rgb = mix(rgb, char_rgb, char_share);
  let drift = smoothstep(-EVEN_ONE, EVEN_ONE, ragged(p.at, p.e, ASH_DRIFT_M, ASH_OCTAVES, ASH_NOISE));
  rgb = mix(rgb, ash_rgb, powder * mix(s.z, smoothstep(drift - ASH_EDGE, drift + ASH_EDGE, s.z), ease(ASH_PX.x * p.e, ASH_PX.y * p.e, ASH_DRIFT_M)));
  return vec4f(mix(c, rgb, s.x), s.x * max(max(s.y, s.z), s.w));
}

// Ash up close is a thin powder, not a slab: within a drift it covers `ASH_THIN` of the ground where its noise
// (`ASH_GRAIN_M` and a third of it across) is lowest, all of it where highest, softly between; it takes the light of the
// burnt ground under it (the char's photograph) by `ASH_SHOWS`, that light held within `ASH_RELIEF` of its mean.
const ASH_THIN = 0.35; const ASH_GRAIN_M = 0.25; const ASH_SHOWS = 0.7; const ASH_RELIEF = vec2f(0.45, 1.6);
const ASH_GRAIN_NOISE = 410;
fn ash_powder(p: Spot, near: f32) -> f32 {
  let n = ragged(p.at, p.e, ASH_GRAIN_M, 2, ASH_GRAIN_NOISE);
  return mix(1.0, mix(ASH_THIN, 1.0, smoothstep(-0.7, 0.7, n)), near * shows_at(ASH_GRAIN_M, p.e));
}

// A fire's char lies over the stones on its scar as over the soil between them: their colour `c` is drawn `SOOTED`
// of the way to char as far as the char lies at spot p (`Spot.scar`), so a fresh burn reads as black ground with dark
// stones in it, not as pale stones strewn on black; as its char fades (`CHAR_MONTHS`), they come back.
// The ash falling over the scar dusts them as far as it lies, `ASH_DUST` of the way to its grey: stones on ash are
// grey with it, not black holes in it.
const SOOTED = 0.75; const ASH_DUST = 0.6;
fn sooted(c: vec3f, p: Spot) -> vec3f { return mix(mix(c, CHAR, SOOTED * p.scar.x * p.scar.y), ASH * (0.6 + 0.4 * dot(c, LUMA) / max(dot(ASH, LUMA), 1e-3)), ASH_DUST * p.scar.x * p.scar.z); }
