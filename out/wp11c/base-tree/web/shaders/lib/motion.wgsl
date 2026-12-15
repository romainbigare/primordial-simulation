// The motion of water seen from above. A body of standing liquid and a channel's running water each have a surface
// that changes with the page's real time (between.wgsl): the map draws it at the time it is drawn at, and writes what
// the surface needs to move (the share of the pixel that is moving water and a few numbers, as bytes, `Motion`) into
// two more targets, over which the plant cover is drawn (it lowers what shows of the water, `motion_told`); the light pass of web/src/map.ts (still.wgsl) reads them and moves the surface of the picture drawn,
// at every beat, without drawing the map again. Both call the functions here with the same numbers (each quantised to
// its byte first), so the picture drawn and the picture moved agree at the time it was drawn at.

const TAU = 6.2831853;

// What a layer's water tells (`motion_out`): `a` holds the share of the pixel that is moving water, 0..`WEIGHT_MOST` as
// 0..1, the kind of motion (`MOTION_*`) and two numbers; `b` three more. Nothing: zeros.
const MOTION_STANDING = 0.5; const MOTION_RUNNING = 1.0; const WEIGHT_MOST = 2.0;
struct Motion { a: vec4f, b: vec4f }
var<private> motion_out: Motion = Motion(vec4f(0.0), vec4f(0.0));
// What the pixel as a whole tells the light pass, in the form the two targets keep it (`motion_told`).
var<private> motion_final: Motion = Motion(vec4f(0.0), vec4f(0.0));
// A number 0..1 as the byte it is kept in.
fn quant(x: f32) -> f32 { return round(clamp(x, 0.0, 1.0) * 255.0) / 255.0; }

// What a pixel tells the light pass, as the two targets keep it: `a` is (the share of the pixel that is moving water
// over `WEIGHT_MOST`, `t`, the first two numbers of the surface), `b` is (its other three numbers, the kind of motion
// over `MOTION_*`). `t` is the share of the water's own light that still shows in the picture: 1 as the map draws it. The
// plant cover drawn over the picture blends the first target by its own alpha `A` (premultiplied, cover.wgsl), so there
// `t` becomes `(1 - A) t` and the other channels of `a` scale by `1 - A` with `A` added to the last: `motion_read` takes
// the cover's share back out. No water in the pixel: zeros.
fn motion_told(m: Motion, share: f32) -> Motion {
  if (share <= 0.0) { return Motion(vec4f(0.0), vec4f(0.0)); }
  return Motion(vec4f(share, 1.0, m.a.z, m.a.w), vec4f(m.b.xyz, m.a.y));
}

// What the light pass reads of a pixel's two texels: the share of the pixel that is moving water (`w`, 0..`WEIGHT_MOST`),
// the share of the water's light that shows (`t`), the kind and the five numbers of the surface (`code`, `rest`). Where
// the cover hides the water (`t` under `COVERED_T`) or none moves, `w` is 0.
const COVERED_T = 0.04;
struct Told { w: f32, t: f32, kind: f32, code: vec3f, rest: vec2f }
fn motion_read(a: vec4f, b: vec4f) -> Told {
  let t = a.y;
  if (a.x <= 0.0 || t < COVERED_T) { return Told(0.0, 0.0, 0.0, vec3f(0.0), vec2f(0.0)); }
  // (Where nothing covers the water `t` is 1 and `a.w` is the number itself.)
  let second = select(clamp(1.0 - (1.0 - a.w) / t, 0.0, 1.0), a.w, t >= 1.0);
  return Told(a.x / t * WEIGHT_MOST, t, b.w, vec3f(a.z / t, second, b.x), b.yz);
}

// The wind over the water at the point `at` (m from the map's corner), m/s east and south: land.wgsl reads the world's
// own wind (web/src/land-wind.ts `set`), a program with none a steady wind along `WIND_WAY` (no_motion.wgsl).
// The wind of the world's squares, east and south, m/s, in a texture of the latest frame over the frame before, blended
// by `share` (between.wgsl); `square` is the point in squares from the map's corner.
@group(0) @binding(31) var wind_tex: texture_2d<f32>;
@group(0) @binding(32) var wind_sampler: sampler;
fn wind_in(square: vec2f, share: f32) -> vec2f {
  let size = vec2f(textureDimensions(wind_tex));
  let rows = 0.5 * size.y;
  let p = clamp(square, vec2f(0.5), vec2f(size.x - 0.5, rows - 0.5));
  let latest = textureSampleLevel(wind_tex, wind_sampler, p / size, 0.0).xy;
  let before = textureSampleLevel(wind_tex, wind_sampler, (p + vec2f(0.0, rows)) / size, 0.0).xy;
  return mix(before, latest, share);
}
// The way the wind blows over the water (a unit vector, east and south); under `WIND_CALM_M_S` it has no way of its own
// and the waves keep `WIND_WAY` (water.wgsl).
const WIND_CALM_M_S = 0.3;
fn wind_way(wind: vec2f) -> vec2f {
  let speed = length(wind);
  return select(WIND_WAY, wind / max(speed, 1e-6), speed > WIND_CALM_M_S);
}

// ---- Standing liquid: the style's waves, travelling.
// Its surface is the style's own (water.wgsl `ripples_drift`, `gusts`, `swell`): its ripples, the wind's gusts and the
// sea's swell, as the style draws them still, each drifting along the wind of the place. What the light pass needs of it
// is below, each number as its byte.
// How much of the style's ripples it keeps (snow and mud calm it: 1 is not calmed), how much of the gusts' sheen (mud),
// how much of the swell's (the sea, as far from the shore as its shelf), the mean square slope of the waves too small to
// show, and its depth, m.
struct Standing { ripples: f32, gust: f32, swell: f32, hidden: f32, depth: f32 }
const DEPTH_MOST_M = 64.0;
// What of it the bytes keep: the first three in `a`, the others in `b`.
struct StandingCode { a: vec3f, b: vec2f }
fn standing_coded(m: Standing) -> StandingCode {
  return StandingCode(vec3f(quant(m.ripples), quant(m.gust), quant(m.swell)), vec2f(quant(sqrt(m.hidden / SEA_MSS)), quant(sqrt(m.depth / DEPTH_MOST_M))));
}
fn standing_of(a: vec3f, b: vec2f) -> Standing {
  return Standing(a.x, a.y, a.z, b.x * b.x * SEA_MSS, b.y * b.y * DEPTH_MOST_M);
}

// What the surface adds to the light: its slope east and south, the mean square slope of the waves too small to show,
// and the share of the sky's light it sends back more.
struct Seas { g: vec2f, hidden: f32, sheen: f32 }

// The surface of standing liquid `m` at the point `at` of the draw (`pix_origin`, `pix_local`), seen at `e` m a pixel, at
// real time `t` s, over wind `wind` (m/s, east and south).
fn standing_waves(m: Standing, wind: vec2f, at: vec2f, e: f32, t: f32) -> Seas {
  let way = wind_way(wind);
  let rough = gusts(e, t, way);
  let steep = max(1.0 + GUST_RIPPLE * rough, 0.0);
  return Seas(m.ripples * steep * ripples_drift(e, t, way, m.depth), m.hidden, GUST_SHEEN * rough * m.gust + SWELL_SHEEN * m.swell * swell(at, e, t));
}
// The light the surface `s` adds (linear, the map's view): what `surface_seen` mirrors of the sky and the sun, and the
// sky's light more where it sends back more.
fn standing_light(s: Seas) -> vec3f { return surface_seen(s.g, MAP_VIEW, s.hidden) + s.sheen * SKY; }
