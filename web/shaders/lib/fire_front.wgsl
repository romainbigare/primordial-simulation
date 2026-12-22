// What the fire's programs read alike (fire_ground.wgsl, fire_flames.wgsl, fire_smoke.wgsl): the fire line of a burn
// of god mode (fire_burn.wgsl `burn_at`), of the outer front of the burning share and of the fronts inside it, and the
// embers' light. Colours are the screen's shares, 0..1.

// Smoke scatters light about evenly over colours: grey to white.
const SMOKE_RGB = vec3f(0.62, 0.62, 0.64);
// The fire's glow colour.
const GLOW_RGB = vec3f(1.0, 0.36, 0.06);
// The far glow of hot ground and embers shows in patches `HOT_PATCH_M` across (`HOT_PATCH_NOISE`), keeping
// `HOT_PATCH_FLOOR` of itself between them.
const HOT_PATCH_M = 40.0; const HOT_PATCH_NOISE = 440; const HOT_PATCH_FLOOR = 0.08;
// Flames show as flames from `FLAME_PX.x` pixels tall
// (the map's angled view draws them `MAP_VIEW.y` as tall as they are), fully from `FLAME_PX.y`; the front they stand
// on is read without the patches finer than `FRONT_SMOOTH` of their length: a flame's foot spans those.
const FLAME_PX = vec2f(4.0, 10.0); const FRONT_SMOOTH = 0.5;
// A burn of god mode flares as it takes: its flames are `FLARE_GAIN` times as long at first (fire.wgsl `BurnAt.flare`).
const FLARE_GAIN = 1.5;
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

// The fire line of the core's fires' outer front at `at`: the edge of the burnt share among its patches (fire_burn.wgsl
// `burn_rank`), read without the patches finer than `blur_m` m, and the patches' rank there (`e` m a pixel).
struct RankLine { r: vec2f, line: Line }
fn rank_line(at: vec2f, f: FireAt, blur_m: f32, e: f32) -> RankLine {
  let r = burn_rank(at, max(e, blur_m));
  return RankLine(r, line_of(burnt_level(f.rest, at) - r.x, -vec2f(dpdx(r.x), rows_down() * dpdy(r.x)) / e));
}
// The fronts inside the burning share at `at` and time `time` s (`SWEEP`): their whole-number field and the fire line of
// the last one the point lies behind.
struct Sweep { at: f32, line: Line }
fn sweep_at(at: vec2f, f: FireAt, time: f32, e: f32) -> Sweep {
  let sweep = (0.5 + 0.5 * ragged(at, max(e, FRONT_SMOOTH * f.length), SWEEP_M, SWEEP_OCTAVES, 17)) * SWEEP_LEVELS - time / SWEEP_S;
  return Sweep(sweep, line_of(1.0 - fract(sweep), -vec2f(dpdx(sweep), rows_down() * dpdy(sweep)) / e));
}
// The share of the outer front at `at` that burns this month (`FRONT_NOISE`).
fn front_share(at: vec2f, f: FireAt, e: f32) -> f32 {
  let fr = meet_noise(at, max(e, FRONT_SMOOTH * f.length), BURN_PATCH_M, FRONT_NOISE);
  return smoothstep(-fr.y, fr.y, share_level(f.flame / max(f.rest, f.flame)) - fr.x);
}
// Whether a burn of god mode `b` lies at the point and is alight: its front moves or its embers glow.
fn burn_alight(b: BurnAt) -> bool { return abs(b.inside) < 1e8 && (b.live > 0.0 || b.age < SMOULDER_MONTHS); }
// Ground-bound fire cannot stand on liquid: 0 where liquid stands deeper than `FILM_M` (land_state.wgsl `standing`).
