// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl fire.wgsl fire_burn.wgsl smoke.wgsl flame.wgsl live_depth.wgsl live_view.wgsl live_ground.wgsl trees_read.wgsl visibility.wgsl
// The fires burning this month over the live map, over its plants (web/src/fire.ts; drawn only over the squares they
// burn and the smoke's reach): the glow of the burning ground, the flames along the front of each burning patch (the
// outer edge of the square's burnt share, fire_burn.wgsl `under_share`) and of a burn of god mode as it grows (fire.wgsl
// `burn_at`), the embers behind them, the sparks and smoke rising from them (lib/flame.wgsl), and the smoke drifting
// down the low wind far from them (the core's, fire.wgsl `FireAt.wind`). Light the flames give is added to the map's
// colour; smoke covers it. Colours are the screen's shares, 0..1, premultiplied.

// Flames show as flames from `FLAME_PX.x` pixels tall
// (the map's angled view draws them `MAP_VIEW.y` as tall as they are), fully from `FLAME_PX.y`; the front they stand
// on is read without the patches finer than `FRONT_SMOOTH` of their length: a flame's foot spans those.
const FLAME_PX = vec2f(4.0, 10.0); const FRONT_SMOOTH = 0.5;
// A burn of god mode flares as it takes: its flames are `FLARE_GAIN` times as long at first (fire.wgsl `BurnAt.flare`).
const FLARE_GAIN = 1.5;
// A fire line glows over the ground about it: bright over its zone, whose width is no less than `GLOW_PX` pixels (a
// front seen from afar is a glowing line), and as a halo ahead of it that dies away over `HALO_LENGTHS` flame lengths
// (no less than `HALO_PX` pixels) as bright as `HALO_SHARE` of the line's; by `FLAME_GLOW` of it where flames show.
const GLOW_PX = 5.0; const HALO_LENGTHS = 2.5; const HALO_PX = 6.0; const HALO_SHARE = 0.4; const FLAME_GLOW = 0.5;
const FRONT_GLOW = 0.9; const GLOW_RGB = vec3f(1.0, 0.36, 0.06);
const FRONT_COOL = 0.3; const FRONT_VARY_LENGTHS = 12.0; const FRONT_VARY_PX = 24.0; const FRONT_VARY_HZ = 0.15;
const FRONT_HEAT_GAIN = 1.8;
// Hot ground's light at its hottest (`glowing`).
const HOT_GAIN = 2.0;
// Its brightness flickers by `GLOW_FLICKER.y` about `GLOW_FLICKER.x` in patches a flame length across (no less than
// `GLOW_FLICKER_PX` pixels), `GLOW_HZ` flame lengths a second.
const GLOW_FLICKER = vec2f(0.8, 0.45); const GLOW_FLICKER_PX = 6.0; const GLOW_HZ = 1.2;
// Behind the front the burnt share of this month glows with embers (`embers_at`), `EMBERS` bright: mostly black ash
// with, in beds about `EMBER_M` across (where their noise passes `EMBER_BED`), thin glowing cracks and small glowing
// coals `EMBER_COAL_M` across, hottest at their cores and dimmer and redder at their edges, pulsing; seen from afar,
// their mean (`EMBER_MEAN` of `EMBER_RGB`). Cracks run where a finer noise `EMBER_CRACK_M` across meets its middle,
// within `EMBER_CRACK_W` of it; the embers pulse by `EMBER_PULSE` about their heat at `EMBER_HZ` a second
// (smouldering wood glows and fades with the air about it: from memory).
const EMBERS = 0.35; const EMBER_M = 0.6; const EMBER_BED = vec2f(-0.1, 0.6); const EMBER_MEAN = 0.1;
const EMBER_RGB = vec3f(0.95, 0.25, 0.04); const EMBER_FAR_FLOOR = 0.1;
const EMBER_CRACK_M = 0.18; const EMBER_CRACK_W = 0.08; const EMBER_COAL_M = 0.1; const EMBER_PULSE = 0.35;
const EMBER_HZ = 0.7; const EMBER_NOISE = 23;
const WISPS = 0.25; const WISP_M = 1.5;
// Hot ground's crust cracks as it cools into plates, in nets at every scale (`HOT_NETS` of them, from plates
// `HOT_NET_M` across, each net's `HOT_NET_STEP` times coarser): its cracks run along the edges between plates (the
// cells of a jittered lattice, a crack where a point's two nearest plate centres lie nearly as near, so they branch at
// the plates' corners), `HOT_CRACK_W` of a plate wide but no wider than `HOT_CRACK_MOST_M` (cooling cracks are
// centimetres to a metre wide: from memory); drawn no thinner than `HOT_CRACK_PX` pixels, and as much dimmer; a net finer
// than its pixels shows as its mean. The coarser a net, the deeper and hotter its cracks (`HOT_DEEP` more heat each
// step). From afar the hot ground glows dull red as a whole (`HOT_AMBIENT` of its heat, `HOT_AMBIENT_GAIN` bright).
// The crust between is dark (`HOT_CRUST` of the map covered by it where the ground is hottest). Cracks pulse; they
// wander and open in stretches (`HOT_WANDER`, `HOT_OPEN_STEP`).
const HOT_NETS = 4; const HOT_NET_M = 0.4; const HOT_NET_STEP = 7.0; const HOT_CRACK_W = 0.06; const HOT_CRACK_MOST_M = 0.25;
// The land a burn's front crossed since the plates shown were drawn lies under a thin veil of char, `VEIL` of it at most, till the
// plates are drawn again: the veil is the burnt share now less the burnt share the plates show (one arrival, fire_burn.wgsl `burn_by`).
const VEIL = 0.6;
const HOT_CRACK_PX = 1.2; const HOT_DEEP = 0.12; const HOT_CRUST = 0.7; const HOT_AMBIENT = 0.7; const HOT_AMBIENT_GAIN = 0.2;
// The far glow is broken: it shows through the crust in patches `HOT_PATCH_M` across (`HOT_PATCH_NOISE`), the crust's gaps,
// and keeps `HOT_PATCH_FLOOR` of itself between them, so a hot floor is dark with glowing places, not uniformly red.
// The crust is dark where the floor lies under melt (fire_burn.wgsl `hot_at`); the pulverised rock about the melt keeps
// `HOT_BARE_CRUST` of its darkness and `HOT_BARE_GLOW` of its glow: it lies pale, with the relief of the bowl's walls shaded on it.
const HOT_BARE_CRUST = 0.1; const HOT_BARE_GLOW = 0.3;
const HOT_PATCH_M = 40.0; const HOT_PATCH_NOISE = 440; const HOT_PATCH_FLOOR = 0.08;
const HOT_WANDER = 0.15; const HOT_OPEN_STEP = 3.0;
// How far point `l` (of a lattice of plates a cell across) lies from the edge between its two nearest plates, in cells:
// half the difference of their distances (Worley 1996), each plate's centre jittered in its cell by stream `k`.
fn plate_edge(l: Lat, k: i32) -> f32 {
  var d1 = 9.0;
  var d2 = 9.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = l.i + vec2i(i, j);
      let p = vec2f(f32(i), f32(j)) + vec2f(unit(c, k), unit(c, k + 1)) - l.f;
      let d = length(p);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return 0.5 * (d2 - d1);
}
fn hot_cracks(at: vec2f, e: f32, time: f32, hot: f32) -> vec3f {
  // (The dull glow is the far stand-in for the cracks: where the plates show, the crust between them is dark.)
  let gap = smoothstep(-EVEN_ONE, EVEN_ONE, ragged(at, e, HOT_PATCH_M, 3, HOT_PATCH_NOISE));
  var light = HOT_AMBIENT_GAIN * mix(HOT_PATCH_FLOOR, 1.0, gap * gap) * glowing(HOT_AMBIENT * hot) * (1.0 - shows_at(HOT_NET_STEP * HOT_NET_M, e));
  var size = HOT_NET_M;
  let pulse = 1.0 + EMBER_PULSE * noise_l(lat_axes(4.0 * EMBER_M, vec2f(0.0, EMBER_HZ * time)), EMBER_NOISE + 6).x;
  for (var k = 0; k < HOT_NETS; k++) {
    let width = min(HOT_CRACK_W * size, HOT_CRACK_MOST_M);
    let drawn = max(width, HOT_CRACK_PX * e);
    let heat = hot * (0.55 + HOT_DEEP * f32(k)) * pulse;
    // (Unseen: its light over the share of the ground its cracks cover, about two widths a plate's side.)
    var net = glowing(heat) * min(2.0 * width / size, 1.0);
    let seen = shows_at(size, e);
    if (seen > 0.0) {
      // (The plates' edges wander, `HOT_WANDER` of a plate, so a crack is jagged; and a net's cracks open in places
      // and close in others, by its noise `HOT_OPEN_STEP` plates across.)
      let wander = HOT_WANDER * vec2f(noise_l(lat_turned(0.3 * size, vec2f(0.5)), EMBER_NOISE + 20 + k).x, noise_l(lat_turned(0.3 * size, vec2f(0.9)), EMBER_NOISE + 24 + k).x);
      var l = lat_turned(size, vec2f(0.37 * f32(k), 0.11 * f32(k)));
      l.f += wander;
      let edge = plate_edge(l, EMBER_NOISE + 10 + 2 * k) * size;
      let open = ease(-0.3, 0.4, noise_l(lat_turned(HOT_OPEN_STEP * size, vec2f(0.2)), EMBER_NOISE + 30 + k).x);
      net = mix(net, glowing(heat * open * (1.0 - smoothstep(0.0, drawn, edge))) * width / drawn, seen);
    }
    light = max(light, net);
    size *= HOT_NET_STEP;
  }
  return light;
}

// The light of glowing char by its heat h (0..1, `glowing`): a blackbody's colour from dull red at about 800 K through
// orange to yellow-white at about 1400 K (Planck's law through the eye's colour, as a glowing coal reads), its
// brightness rising steeply with it (Stefan–Boltzmann: as T⁴).
fn glowing(h: f32) -> vec3f {
  let t = clamp(h, 0.0, 1.0);
  let hue = mix(mix(vec3f(0.55, 0.04, 0.0), vec3f(1.0, 0.28, 0.03), ease(0.0, 0.55, t)), vec3f(1.0, 0.75, 0.38), ease(0.55, 1.0, t));
  return hue * t * t * (0.6 + 0.4 * t);
}
// The embers' light at `at`, seen at `e` m a pixel at time `time` s: their heat through `glowing` (a coal's core
// glows brightest, a dim red halo about it); from afar their mean.
fn embers_at(at: vec2f, e: f32, time: f32) -> vec3f {
  let near = shows_at(EMBER_CRACK_M, e);
  // (From afar the embers are not a red disc: their mean shows in the patches the crust leaves open, `hot_cracks`'s.)
  let gap = smoothstep(-EVEN_ONE, EVEN_ONE, ragged(at, e, HOT_PATCH_M, 3, HOT_PATCH_NOISE + 7));
  let far = EMBER_MEAN * mix(EMBER_FAR_FLOOR, 1.0, gap * gap) * EMBER_RGB;
  if (near <= 0.0) { return far; }
  let live = ease(EMBER_BED.x, EMBER_BED.y, noise_l(lat_axes(EMBER_M, vec2f(0.0)), EMBER_NOISE).x);
  let crack = 1.0 - smoothstep(0.0, EMBER_CRACK_W, abs(noise_l(lat_turned(EMBER_CRACK_M, vec2f(0.3)), EMBER_NOISE + 1).x));
  let coal = noise_l(lat_turned(EMBER_COAL_M, vec2f(0.7)), EMBER_NOISE + 4).x;
  let pulse = 1.0 + EMBER_PULSE * noise_l(lat_axes(0.5 * EMBER_M, vec2f(0.0, EMBER_HZ * time)), EMBER_NOISE + 2).x;
  let heat = live * max(0.8 * crack, ease(0.5, 1.0, coal)) * pulse;
  let halo = 0.3 * live * ease(0.1, 0.8, coal);
  return mix(far, 2.5 * glowing(max(heat, halo)), near);
}
// The ground a burn of god mode left glows with embers for the month it burnt in (`SMOULDER_MONTHS`) as they cool
// (fire.wgsl `BurnAt.heat`; their light falls with its cube, as `glowing`'s does), `EMBER_FLOOR` of them far behind its
// flames.
const SMOULDER_MONTHS = 0.5; const EMBER_FLOOR = 0.4;
// A burning square glows over its ground and the squares about it, seen from afar: as bright as `GLOW` times its
// burning share over `GLOW_SHARE` (held to 1) times its flames' length over `GLOW_M` (held to 1), fading in as a pixel
// takes from `GLOW_E.x` to `GLOW_E.y` m, where its fronts are too thin to see. The map draws it stronger by
// `GLOW_EARTH`.
const GLOW = 0.3; const GLOW_SHARE = 0.05; const GLOW_M = 3.0; const GLOW_E = vec2f(10.0, 60.0); const GLOW_EARTH = 1.6;
// Inside a square's burning share its fire runs as fronts across it, each point swept once by a front as `SWEEP` runs
// down through a whole number: `SWEEP` is a ragged field of the place (ragged.wgsl, its patches from `SWEEP_M` across
// down to the pixel, `SWEEP_LEVELS` whole numbers deep, so fronts lie some hundred metres apart and run ragged, as a
// fire's front does along its fuel) less the time over `SWEEP_S` s, so the fronts move while the world plays. A front
// flames over its flaming zone (fire_burn.wgsl `flame_depth`); behind it the embers fade over `EMBER_FADE` of the way to the
// next front, to `EMBER_BASE` of their glow: the burning share smoulders all month.
const SWEEP_M = 400.0; const SWEEP_OCTAVES = 6; const SWEEP_LEVELS = 3.0; const SWEEP_S = 6.0; const EMBER_FADE = 0.35; const EMBER_BASE = 0.4;
// A point's flames fade in over the first `FLAME_FADE` of a square's burning share; none stands on liquid (its ponds'
// as the ground's tiles draw them, land_state.wgsl `standing`, deeper than `FILM_M`). The outer front of the burnt share
// burns this month along the share of it the square's burning share is of its scar: where a second number of the
// patches (noise streams from `FRONT_NOISE`) lies under that share's level (ragged.wgsl `share_level`), so the burning
// stretches of the front thin out in patches as the share blended between the squares' centres falls to none, and do
// not end on the straight line where it reaches none.
const FLAME_FADE = 0.005; const FLAME_COVER = 0.8; const FRONT_NOISE = 97;
// The fronts inside a burning share are drawn as lines where their flaming depth takes from `INNER_PX.x` to
// `INNER_PX.y` pixels: thinner, a share's glow is its embers' mean.
const INNER_PX = vec2f(1.0, 3.0);
// The column of smoke over a fire line (lib/flame.wgsl `smoke_volume`) shows where it stands `PLUME_PX.x` to `PLUME_PX.y`
// pixels tall; farther, the plume drawn from afar stands in for it. The fires it rises from are read without the patches
// finer than `COLUMN_SMOOTH` of its height (in flame lengths, lib/flame.wgsl `SMOKE_Z`).
const PLUME_PX = vec2f(4.0, 12.0); const COLUMN_SMOOTH = 0.4;

// Smoke: its column of particles, g/m², and how far it came, worked out once a world frame (smoke.wgsl, read here
// through lib/smoke.wgsl `smoke_at`). Light passes the column by e^-(`EXTINCTION` × g/m²): biomass smoke takes 3.5 to
// 5 m² a gram (Reid and others 2005). The map draws it `SMOKE_EARTH` times as thick, so a fire's plume shows,
// and covers no more than `SMOKE_EARTH_MOST` of the map under it, so a fire shows through its own smoke. It shows from
// `SMOKE_NEAR_E` m a pixel on, fading in over a wide span of zoom, so the ground a fire left changes slowly as the map
// nears it, not from a veil to bare char within one step.
const EXTINCTION = 4.5; const SMOKE_EARTH = 2.0; const SMOKE_EARTH_MOST = 0.4;
const SMOKE_NEAR_E = vec2f(SMOKE_NEAR_M, 4.0);
// Smoke scatters light about evenly over colours: grey to white (`SMOKE_RGB`), dark brown-grey within `SMOKE_YOUNG_M` of
// the flames (`SMOKE_YOUNG_RGB`), where unburnt tar and soot darken it, and lit orange from below by the fire within
// `SMOKE_LIT_M` of it, by `SMOKE_LIT` of its light.
const SMOKE_RGB = vec3f(0.62, 0.62, 0.64); const SMOKE_YOUNG_RGB = vec3f(0.20, 0.18, 0.17); const SMOKE_YOUNG_M = 3000.0;
const SMOKE_LIT = 0.5; const SMOKE_LIT_M = 400.0;
// The smoke's texture: noise `SMOKE_TEXTURE_M` across, its billows `SMOKE_BILLOWS` times smaller, moving with the wind;
// it lies in plumes and billows with clear air between them, none where their sum falls under `SMOKE_GAPS.x`, all from
// `.y` (smoke from a fire rises in columns and drifts in streaks, not as an even fog).
const SMOKE_TEXTURE_M = 900.0; const SMOKE_BILLOWS = 3.0; const SMOKE_GAPS = vec2f(0.5, 1.6);
// Its texture is drawn out along the wind into streaks `SMOKE_STREAK` times as long as wide, and has a mottle `SMOKE_MOTTLE`
// times finer than its billows, `SMOKE_MOTTLE_SHARE` as strong: smoke seen from above lies in soft streaks, not blobs.
const SMOKE_COLUMN_MOST = 0.25; const SMOKE_DRIFT_S = 18.0;
const SMOKE_STREAK = 4.0; const SMOKE_MOTTLE = 4.0; const SMOKE_MOTTLE_SHARE = 0.25;

// What a fire line gives at `at`, its flames `len` m long over a zone `depth` m deep, seen at `e` m a pixel at time
// `time` s: its flames where they show and the glow of its zone and ahead of it, and the sparks over it: the light and
// how much of the map it hides.
fn line_light(at: vec2f, line: Line, len: f32, depth: f32, wind: vec2f, e: f32, time: f32) -> vec4f {
  let shown = ease(FLAME_PX.x * e, FLAME_PX.y * e, MAP_VIEW.y * len);
  let w = max(depth, GLOW_PX * e);
  let band = ease(-0.1 * w, 0.1 * w, line.m) * (1.0 - ease(0.5 * w, w, line.m));
  let halo = HALO_SHARE * exp(-max(-line.m, 0.0) / max(HALO_LENGTHS * len, HALO_PX * e)) * (1.0 - ease(0.0, 0.1 * w, line.m));
  var glow = max(band, halo);
  if (glow > 0.0) { glow *= GLOW_FLICKER.x + GLOW_FLICKER.y * noise(at / max(len, GLOW_FLICKER_PX * e) + vec2f(0.0, time * GLOW_HZ), 18).x; }
  // The band glows by its heat (`glowing`): hottest, yellow-white, in a thin line at the front itself, cooling to deep
  // orange-red and dark red behind it over `FRONT_COOL` of its depth; along the front its heat flares and fails in
  // stretches `FRONT_VARY_LENGTHS` flame lengths long (no less than `FRONT_VARY_PX` pixels) that shift at
  // `FRONT_VARY_HZ`, with gaps where the fuel runs out; up close it is hottest on the embers' beds.
  let along = ease(-0.35, 0.65, noise_l(lat_axes(max(FRONT_VARY_LENGTHS * len, FRONT_VARY_PX * e), vec2f(0.0, FRONT_VARY_HZ * time)), EMBER_NOISE + 5).x);
  let lead = exp(-max(line.m, 0.0) / max(FRONT_COOL * w, e));
  let bed = embers_at(at, e, time);
  let on_bed = mix(1.0, 0.55 + 0.45 * ease(0.0, 0.3, max(bed.r, max(bed.g, bed.b))), shows_at(4.0 * EMBER_M, e));
  let heat = glow * mix(0.4, 1.0, lead) * mix(0.2, 1.15, along) * on_bed;
  var light = vec4f(FRONT_GLOW * FRONT_HEAT_GAIN * glowing(heat) * mix(1.0, FLAME_GLOW, shown), 0.0);
  if (shown > 0.0) {
    light += shown * flame_volume(at, line, len, depth, flame_lean(wind, len), vec4f(0.0), TONGUE_CELL, e, time);
    light = vec4f(light.rgb + shown * sparks(at, line, len, depth, wind, e, time), light.a);
  }
  return light;
}

// The column of smoke over a fire line read as a column (`column`: without the patches finer than it is tall), the
// fire's flames `len` m long over a zone `depth` m deep, where it stands tall enough to show (`PLUME_PX`): premultiplied.
fn line_plume(at: vec2f, column: Line, len: f32, depth: f32, wind: vec2f, e: f32, time: f32) -> vec4f {
  let shows = ease(PLUME_PX.x * e, PLUME_PX.y * e, MAP_VIEW.y * SMOKE_Z.y * len);
  if (shows <= 0.0) { return vec4f(0.0); }
  return shows * smoke_volume(at, column, len, depth, wind, time);
}

// A burn of god mode at `at` read without the patches finer than `blur_m` m, and its fire line there: the field's change
// over a pixel; where a pixel is under `STENCIL_E` m and the burn is alight (`fine`), over a step of `STENCIL_STEP` of
// `blur_m` instead (the field is a float holding thousands of metres, and its change over a few centimetres is under what a
// float of that size keeps).
const STENCIL_E = 0.04; const STENCIL_STEP = 0.2;
struct BurnLine { b: BurnAt, line: Line }
fn burn_line(at: vec2f, blur_m: f32, e: f32, fine: bool) -> BurnLine {
  let s = max(e, blur_m);
  let b = burn_at(at, s);
  var g = vec2f(dpdx(b.inside), rows_down() * dpdy(b.inside)) / e;
  if (fine && e < STENCIL_E && b.live > 0.0) {
    let h = STENCIL_STEP * s;
    g = vec2f(burn_at(at + vec2f(h, 0.0), s).inside - b.inside, burn_at(at + vec2f(0.0, h), s).inside - b.inside) / h;
  }
  return BurnLine(b, line_of(b.inside, g));
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  view_ground(v.px);
  let at = pix_origin + pix_local;
  let e = view_mpp();
  let time = fire.air.x;
  let f = fire_at(at);
  // The fronts and the zones behind them are read without the patches finer than the flames, `FRONT_SMOOTH`. (The
  // changes over a pixel are taken here, where every pixel of a quad runs.)
  let longest = longest_burn();
  let burn = burn_line(at, FRONT_SMOOTH * longest, e, true);
  let b = burn.b;
  let b_line = burn.line;
  let r = burn_rank(at, max(e, FRONT_SMOOTH * f.length));
  let rank_line = line_of(burnt_level(f.rest, at) - r.x, -vec2f(dpdx(r.x), rows_down() * dpdy(r.x)) / e);
  // (The columns of smoke rise from the fires seen over their whole height.)
  let wide = COLUMN_SMOOTH * SMOKE_Z.y;
  let b_column_line = burn_line(at, wide * longest, e, false).line;
  let r_column = burn_rank(at, max(e, wide * f.length));
  let rank_column = line_of(burnt_level(f.rest, at) - r_column.x, -vec2f(dpdx(r_column.x), rows_down() * dpdy(r_column.x)) / e);
  // The fronts inside the burning share (`SWEEP`): how far behind the last front the point lies, as a share of the way
  // between two, and in metres.
  let sweep = (0.5 + 0.5 * ragged(at, max(e, FRONT_SMOOTH * f.length), SWEEP_M, SWEEP_OCTAVES, 17)) * SWEEP_LEVELS - time / SWEEP_S;
  let sweep_line = line_of(1.0 - fract(sweep), -vec2f(dpdx(sweep), rows_down() * dpdy(sweep)) / e);
  let dry = dry_at(at);
  var light = vec4f(0.0);
  var plume = vec4f(0.0);
  var specks = vec3f(0.0);
  if (f.flame > 0.0 || (abs(b.inside) < 1e8 && (b.live > 0.0 || b.age < SMOULDER_MONTHS))) {
    specks = embers_at(at, e, time);
  }
  // Ground-bound fire marks and flames cannot stand on liquid. Smoke aloft remains visible over it.
  let ground_hot = hot_at(at, e);
  var on_liquid = 1.0;
  if (abs(b.inside) < 1e8 || f.flame > 0.0 || ground_hot.x > 0.0) { on_liquid = select(1.0, 0.0, standing(ground_at(at, false)) > FILM_M); }
  if (abs(b.inside) < 1e8 && (b.live > 0.0 || b.age < SMOULDER_MONTHS)) {
    // A burn of god mode: flames over the band behind its front, flaring as it takes, its embers behind the band, which
    // glow all the month it burnt in, fading as its plants stop burning (fire_burn.wgsl `flame_depth`).
    let len = b.length * (1.0 + FLARE_GAIN * b.flare);
    let depth = max(flame_depth(len), b.band);
    let inside = burnt_by(b);
    let behind = ease(depth - b.soft, depth + b.soft, b.inside);
    let embers = EMBERS * inside * behind * mix(EMBER_FLOOR, 1.0, exp(-max(b.inside - depth, 0.0) / depth)) * pow(b.heat, 3.0) * specks;
    light += vec4f(embers, 0.0) * on_liquid;
    if (b.live > 0.0) {
      light += line_light(at, b_line, len, depth, f.wind, e, time) * on_liquid;
      plume += line_plume(at, b_column_line, len, depth, f.wind, e, time) * on_liquid;
    }
  }
  if (f.flame > 0.0) {
    // The core's fires: flames along the outer front of the burning share, where its patches burn (`FRONT_NOISE`),
    // and along the fronts inside it, which show where they are a few pixels deep; the embers smoulder behind them.
    let depth = flame_depth(f.length);
    let fr = meet_noise(at, max(e, FRONT_SMOOTH * f.length), BURN_PATCH_M, FRONT_NOISE);
    let front = smoothstep(-fr.y, fr.y, share_level(f.flame / max(f.rest, f.flame)) - fr.x);
    let resolved = ease(INNER_PX.x * e, INNER_PX.y * e, depth);
    let inner = line_light(at, sweep_line, f.length, depth, f.wind, e, time);
    let burnt = under_share(r, f.rest, at);
    let behind = 1.0 - fract(sweep);
    let embers = EMBERS * burnt * ease(depth, depth + e, sweep_line.m) * mix(EMBER_BASE, 1.0, exp(-behind / EMBER_FADE)) * specks;
    let share = ease(0.0, FLAME_FADE, f.flame) * on_liquid * dry;
    light += (line_light(at, rank_line, f.length, depth, f.wind, e, time) * front + inner * resolved + vec4f(embers, 0.0)) * share;
    plume += line_plume(at, rank_column, f.length, depth, f.wind, e, time) * front * share;
  }
  // Hot ground (fire_burn.wgsl `hot_at`): a dark cooling crust (`hot_crust`) over it, broken by glowing cracks (`hot_cracks`).
  let hot = ground_hot.x * on_liquid;
  if (hot > 0.0) {
    light += vec4f(HOT_GAIN * hot_cracks(at, e, time, hot) * mix(HOT_BARE_GLOW, 1.0, ground_hot.y), 0.0);
    let crust = HOT_CRUST * mix(HOT_BARE_CRUST, 1.0, ground_hot.y) * min(2.0 * hot, 1.0);
    plume += (1.0 - plume.a) * vec4f(CHAR * crust, crust);
  }
  if (abs(b.inside) < 1e8) {
    let veil = on_liquid * VEIL * max(burnt_by(b) - burnt_by(burn_at_ground(at, max(e, FRONT_SMOOTH * longest))), 0.0);
    plume += (1.0 - plume.a) * vec4f(CHAR * veil, veil);
  }
  // Thin wisps of smoke rise from the embers up close: `WISPS` of a veil as far as the embers glow, in billows
  // `WISP_M` across drifting with the wind and rising (smouldering gives a thin white smoke: from memory).
  let ember_glow = min(4.0 * dot(light.rgb, LUMA), 1.0);
  if (ember_glow > 0.0) {
    let billow = ease(0.0, 0.8, noise_l(lat_axes(WISP_M, -f.wind * time / WISP_M + vec2f(0.0, 0.4 * time)), EMBER_NOISE + 3).x);
    let wisp = WISPS * ember_glow * billow * shows_at(WISP_M, e);
    plume += (1.0 - plume.a) * vec4f(SMOKE_RGB * wisp, wisp);
  }
  // The glow of the burning squares, seen from afar.
  let glow = GLOW * GLOW_EARTH * ease(0.0, GLOW_SHARE, f.flame) * min(f.length / GLOW_M, 1.0) * ease(GLOW_E.x, GLOW_E.y, e);
  light += vec4f(glow * GLOW_RGB, 0.0);
  // The smoke over it all, far: its column's depth, drawn thicker (`SMOKE_EARTH`); its texture moves with the wind.
  let smoke_fade = ease(SMOKE_NEAR_E.x, SMOKE_NEAR_E.y, e);
  var a = 0.0;
  var under = vec4f(0.0);
  if (smoke_fade > 0.0) {
    let col = smoke_at(at);
    if (col.x != 0.0) {
      // Crossfade two short displacements. Long-lived smoke keeps moving downwind without
      // accumulating shear between neighbouring squares or rotating the world around its origin.
      let cycle = fract(time / SMOKE_DRIFT_S);
      let times = vec2f(cycle, fract(cycle + 0.5)) - 0.5;
      let offset = f.wind * SMOKE_DRIFT_S;
      let scale = vec2f(SMOKE_STREAK, 1.0) * SMOKE_TEXTURE_M;
      let first = (at - offset * times.x) / scale;
      let second = (at - offset * times.y) / scale;
      let blend = ease(0.0, 0.5, abs(times.x));
      let billow = mix(noise(first, 21).x, noise(second, 21).x, blend);
      let streaked = at / scale;
      let rough = 1.6 * ease(SMOKE_GAPS.x, SMOKE_GAPS.y, 0.55 + 0.6 * billow + 0.35 * noise(SMOKE_BILLOWS * streaked, 22).x + SMOKE_MOTTLE_SHARE * noise(SMOKE_BILLOWS * SMOKE_MOTTLE * streaked, 23).x);
      // (A thick column does not make the smoke a step at its texture's edge: its depth is held soft under `SMOKE_COLUMN_MOST`, g/m², so the texture's billows set how much shows.)
      let depth = SMOKE_COLUMN_MOST * (1.0 - exp(-col.x / SMOKE_COLUMN_MOST));
      let smoke = 1.0 - exp(-EXTINCTION * depth * SMOKE_EARTH * max(rough, 0.0));
      let tone = mix(mix(SMOKE_YOUNG_RGB, SMOKE_RGB, ease(0.0, SMOKE_YOUNG_M, col.y)), GLOW_RGB, SMOKE_LIT * exp(-col.y / SMOKE_LIT_M));
      // The smoke stands some hundreds of metres up: close to the ground the map draws what is under it, the smoke fading
      // out as a pixel takes from `SMOKE_NEAR_E.y` down to `SMOKE_NEAR_E.x` m. The plume of the flames is drawn over it, and under them.
      a = clamp(smoke, 0.0, SMOKE_EARTH_MOST) * smoke_fade;
      under = vec4f(tone * a, a);
    }
  }
  let combined = plume + (1.0 - plume.a) * under;
  let smoke_over = combined * (SMOKE_MAX / max(SMOKE_MAX, combined.a));
  // Light the flames give, dimmed by the smoke far over them, over the map and the smoke as far as it outshines them
  // (`FLAME_COVER` of its brightest channel: a flame hides what is behind it): the flames stand in front of the smoke
  // that rises from them.
  // (The trees in front of the flames' feet hide them, and the fire on the ground under a crown, not the smoke above.)
  let seen = 1.0 - trees_hide(trees_at(v.px), tongue_feet.y / max(tongue_feet.x, 1e-9));
  let lit = seen * light.rgb * (1.0 - 0.7 * a);
  let shine = min(FLAME_COVER * max(lit.r, max(lit.g, lit.b)), 1.0);
  return vec4f(lit + (1.0 - shine) * smoke_over.rgb, shine + (1.0 - shine) * smoke_over.a) * draw.alpha;
}
