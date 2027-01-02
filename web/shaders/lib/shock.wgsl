// The blast's shock over land (meteor_shock.wgsl), seen from above: the air's front runs out from the strike faster than
// it can be followed and lifts the dust and the loose litter of the ground into a ragged band behind it; the band is thin
// and clumped where the ground is smooth and thick where it breaks, lit tan on its sunward side and darker on the other.
// There is no outline: its edge wanders with the lumps of the ground, and it thins to nothing with the distance. For a
// moment the front's own condensation shows as a faint thin mist at its edge (Wilson cloud).

// The front runs out to this many crater radii by e^-(t / `SHOCK_SLOW_S`) (its speed dying away); its edge wanders by this
// share of its radius over about `LOBES` bumps round it; the band behind it is this many radii thick at first, and widens
// as it ages by this share of its radius.
const SHOCK_SLOW_S = 1.8; const LOBE_SHARE = 0.16; const LOBES = 2.6;
const BAND_THICK = 0.4; const BAND_WIDEN = 0.12;
// The most the two noises of the edge's wander add to (each within -1..1, the second half as strong), and the most the
// clumps and a ridge's face thicken the band; the band under `BAND_LEAST` is not drawn.
const LOBE_MOST = 1.5; const BAND_CLUMPS = 1.4; const BAND_LEAST = 0.002;
// The band is seen for this long, s, easing out; its dust settles over `SETTLE_S`; it is this opaque at most.
const SETTLE_S = 3.4; const BAND_OPAQUE = 0.5;
// The mist at the front: this thin, this faint, gone in `MIST_S` s.
const MIST_THIN = 0.03; const MIST_FAINT = 0.1; const MIST_S = 0.45;
// The dust's reflectance, linear: pale, loose ground.
const BAND_RGB = vec3f(0.5, 0.42, 0.33);

// The land the band runs over: how steeply it rises away from the strike (1: a face of a ridge square on to the front, -1: its
// lee) and the share of it under standing liquid (meteor_shock.wgsl `terrain_of`). The air's front piles the dust up on a ridge's
// face (`RIDGE_DUST` more there, `RIDGE_LEE` less in its lee), and over liquid there is no dust to lift: the band keeps
// `WET_KEEP` of itself.
struct Terrain { ridge: f32, wet: f32 }
const RIDGE_DUST = 0.8; const RIDGE_LEE = 0.5; const WET_KEEP = 0.2;

// The radii (crater radii) between which the shock shows `age` s after the strike: out to the front's farthest lobe and
// its mist, in to where the band behind its nearest lobe has thinned under `BAND_LEAST` or under a step of the screen.
fn shock_ring(age: f32) -> vec2f {
  let front = 1.0 + SHOCK_REACH * (1.0 - exp(-age / SHOCK_SLOW_S));
  let near = front * (1.0 - LOBE_SHARE * LOBE_MOST);
  let far = front * (1.0 + LOBE_SHARE * LOBE_MOST);
  let most = BAND_CLUMPS * (1.0 + RIDGE_DUST);
  let fade = (1.0 - ease(0.0, SHOCK_SEEN_S, age)) * exp(-age / SETTLE_S);
  let tail = log(max(most * min(1.0 / BAND_LEAST, 2.0 * BAND_OPAQUE * 510.0 * fade), 1.0));
  let band = max(0.9, near - tail * BAND_THICK * (1.0 + BAND_WIDEN * near));
  return vec2f(max(min(band, near - 3.0 * MIST_THIN), 0.0), min(far + 3.0 * MIST_THIN, 1.15 * SHOCK_REACH));
}

// What the shock gives at `rel` (m from the strike) of a crater `rc` m wide, `age` s after it, at `e` m a pixel: the band as
// a cover (premultiplied) and the mist as light.
fn shock(rel: vec2f, rc: f32, age: f32, seed: i32, e: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let seen = 1.0 - ease(0.0, SHOCK_SEEN_S, age);
  if (seen <= 0.0) { return out; }
  let d = length(rel) / rc;
  let turn = normalize(rel + vec2f(1e-4, 0.0));
  // The edge wanders: a few big lobes and finer ones, seamless round the circle.
  let lobe = noise(turn * LOBES + vec2f(f32(seed % 16) * 3.7, 1.3), NOISE_K + 60).x + 0.5 * noise(turn * 3.0 * LOBES + vec2f(8.1, f32(seed % 16)), NOISE_K + 61).x;
  let front = (1.0 + SHOCK_REACH * (1.0 - exp(-age / SHOCK_SLOW_S))) * (1.0 + LOBE_SHARE * lobe);
  let behind = front - d;
  let thick = BAND_THICK * (1.0 + BAND_WIDEN * front);
  let shape = ease(0.0, 0.25 * thick, behind) * exp(-max(behind, 0.0) / thick) * (1.0 - ease(0.8 * SHOCK_REACH, 1.15 * SHOCK_REACH, d)) * ease(0.9, 1.5, d);
  let x = (d - front) / MIST_THIN;
  let mist = exp(-x * x) * exp(-age / MIST_S);
  if (shape <= 0.0 && mist <= 0.0) { return out; }
  // The ground's lumpiness: clumps of dust on the scale of a part of the crater, and streaks along the rays.
  let lump = fbm(rel / (0.5 * rc), NOISE_K + 62 + seed % 16, octaves_of(0.5 * rc, e));
  if (shape > 0.0) {
    let ray = noise(vec2f(atan2(turn.y, turn.x) * 7.0, d * 0.9), NOISE_K + 63 + seed % 8).x;
    let clump = clamp(0.6 + 0.8 * lump.x + 0.35 * ray, 0.0, BAND_CLUMPS);
    let land = terrain_of(rel, rc, e);
    let band = shape * clump * mix(1.0 - RIDGE_LEE * -land.ridge, 1.0 + RIDGE_DUST * land.ridge, step(0.0, land.ridge)) * mix(1.0, WET_KEEP, land.wet);
    if (band > BAND_LEAST) {
      let a = (1.0 - exp(-2.0 * band)) * BAND_OPAQUE * seen * exp(-age / SETTLE_S);
      let n = normalize(vec3f(-0.25 * lump.yz, 1.0));
      out.cover = vec4f(air_light(BAND_RGB, n) * a, a);
    }
  }
  out.light = vec3f(0.85, 0.88, 0.9) * MIST_FAINT * exp(-x * x) * exp(-age / MIST_S) * clamp(0.5 + 0.9 * lump.x, 0.0, 1.0);
  return out;
}
