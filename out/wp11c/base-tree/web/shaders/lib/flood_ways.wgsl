// The ways a flood's current runs over its sheet, and how much of the liquid at a point is the flood's silt: read by the
// standing sheet (lib/flood_map.wgsl) and by the moving flood over the map's own liquid (moving_flood.wgsl).
// The current runs one way over a stretch of the sheet and another over the next (`flood_ways`: eddies and the lie of
// the land turn it from place to place), so no single grain runs over the whole sheet.

// The size, m, of the stretches over which the current keeps one way; how sharply one way takes over from the next (the
// share of a way grows as this power of its noise).
const WAY_M = 240.0; const WAY_SHARP = 3.0;
// The three ways the current runs (unit vectors, east and south, a third of a turn apart), and the least share of a way
// that is drawn.
const FLOOD_WAY_A = vec2f(0.6, 0.8); const FLOOD_WAY_B = vec2f(-0.9928, 0.1196); const FLOOD_WAY_C = vec2f(0.3928, -0.9195); const WAY_LEAST = 0.03;
// How much longer than across a cloud of silt is along the current.
const SILT_LONG = 2.2;
// The same for the tongues of the silt at sea, for each of the eddies' sizes: the finer, the longer, so the plume is
// torn into filaments along the coast's current.
const SILT_TONGUE_LONG = vec4f(2.2, 3.0, 5.0, 6.0);

// The share of each way the current runs at `at` m: three shares that add to one, each grown from a slow noise.
fn flood_ways(at: vec2f) -> vec3f {
  let n = vec3f(noise(at / WAY_M, NOISE_K + 100).x, noise(at / WAY_M + 4.3, NOISE_K + 101).x, noise(at / WAY_M + 9.1, NOISE_K + 102).x);
  let w = exp(WAY_SHARP * n);
  return w / (w.x + w.y + w.z);
}

// Noise of stream k, 3 m across or finer exact at any zoom (draw.wgsl `lat`), over cells `size` m along the way `way` and
// `size.y` across it, the place moved by `warp` m.
fn along_noise(way: vec2f, size: vec2f, warp: vec2f, k: i32) -> f32 {
  let across = vec2f(-way.y, way.x);
  let m = mat2x2f(vec2f(way.x / size.x, across.x / size.y), vec2f(way.y / size.x, across.y / size.y));
  return noise_l(lat(m, vec2f(dot(warp, way) / size.x, dot(warp, across) / size.y) + vec2f(0.37, 0.71)), k).x;
}
// The same drawn out along each way of the current by its share there (`ways`).
fn drawn_noise(ways: vec3f, size: vec2f, warp: vec2f, k: i32) -> f32 {
  var v = 0.0;
  if (ways.x > WAY_LEAST) { v += ways.x * along_noise(FLOOD_WAY_A, size, warp, k); }
  if (ways.y > WAY_LEAST) { v += ways.y * along_noise(FLOOD_WAY_B, size, warp, k + 1); }
  if (ways.z > WAY_LEAST) { v += ways.z * along_noise(FLOOD_WAY_C, size, warp, k + 2); }
  return v;
}

// How much of liquid `depth` m deep is a flood's own sheet, `flood` m deep: all of it where the sheet stands as deep.
fn sheet_mud(flood: f32, depth: f32) -> f32 { return select(0.0, ease(0.0, 1.0, flood / depth), flood > 0.0); }

// How much of the liquid at a point is a flood's silt-laden water and how much the clear water it runs into: where the
// flood stands deeper than the clear water (`flood` over `depth`, m) it is all the flood's, and out from there the
// silt thins as the reach of the flood's samples falls (`reach`, 0..1: flood_at), its front frayed by eddies, tongues drawn
// out along the current's ways and finer swirls, so no line parts brown water from clear. The eddies' sizes, m, and
// their weights (each size of the swirls shows as far as a pixel at `e` m resolves it), and the reach between which the
// silt goes from thin to as thick as the flood's.
const SILT_EDDY_M = vec4f(600.0, 150.0, 38.0, 12.0); const SILT_EDDY = vec4f(0.16, 0.08, 0.07, 0.05); const SILT_FRONT = vec2f(0.08, 0.34);
fn silt_share(at: vec2f, reach: f32, flood: f32, depth: f32, e: f32) -> f32 {
  let sheet = sheet_mud(flood, depth);
  if (reach <= 0.0) { return sheet; }
  let ways = flood_ways(at);
  var eddies = 0.0;
  for (var k = 0; k < rolled(4); k++) {
    let size = SILT_EDDY_M[k];
    eddies += SILT_EDDY[k] * shows_at(size, e) * drawn_noise(ways, vec2f(SILT_TONGUE_LONG[k] * size, size), vec2f(0.0), 230 + 3 * k);
  }
  return max(sheet, ease(SILT_FRONT.x, SILT_FRONT.y, reach + eddies));
}
