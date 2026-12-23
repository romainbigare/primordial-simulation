// What the Meteor shower's programs share (meteor_*.wgsl draw the bodies falling, the flashes, the glow, the shock and the
// splashes at the screen's pixels; cloud.wgsl the clouds the landings raise, in the soft picture): the uniforms of the shower, the noise they are made of
// and a landing's own measures.

struct Shower {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), the metres a pixel takes, the time, s.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin; how many bodies fall and how many landed.
  corner: vec4f,
  // The wind, m/s east and south; the height of the view, m; the effects quality, 0..1.
  wind: vec4f,
  // Of each body falling: where its head is drawn, m from the origin, its radius, m, and the share of its fall done;
  // where the top of its trail is drawn, m from the origin, its whole fall, s, and its own number; where the shadows of
  // its head and of the top of its trail fall on the ground, m from the origin.
  head: array<vec4f, 8>,
  tail: array<vec4f, 8>,
  shadow: array<vec4f, 8>,
  // Of each landing: where, m from the origin, its crater's radius, m, and its age, s; whether in liquid (1) or not
  // (0), how strong what it left still is (0..1), and its own number.
  hit: array<vec4f, 8>,
  state: array<vec4f, 8>,
  // The ground window over the view (web/src/map.ts `groundWindow`): its west, north, width and height, m (width 0: none).
  fine: vec4f,
}
@group(0) @binding(2) var<uniform> shower: Shower;

const NOISE_K = 1301;
// The light of the sun and of the sky on a cloud lit flat (`LIGHT`, as the map lights flat ground), linear.
const SUN_RGB = vec3f(1.0, 0.96, 0.9); const SKY_RGB = vec3f(0.55, 0.62, 0.75); const SKY_SHARE = 0.35;

// Octaves of gradient noise at `q` (cells), each twice finer and half as strong, turned from the last, `oct` of them:
// its value (-1..1 about) and its slope (per cell of `q`). No warp and no threshold: billows soft at every size.
const TURN = mat2x2f(1.6, -1.2, 1.2, 1.6);
fn fbm(q: vec2f, k: i32, oct: i32) -> vec3f {
  var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
  var s = vec3f(0.0);
  var a = 0.55;
  for (var i = 0; i < rolled(oct); i++) {
    let n = noise(m * q + vec2f(3.1, 1.7) * f32(i), k + i);
    s += vec3f(a * n.x, a * (transpose(m) * n.yz));
    m = TURN * m;
    a *= 0.5;
  }
  return s;
}

// The octaves that show of noise whose cells are `size` m, seen at `e` m a pixel (the finest no less than 3 pixels), at
// most `OCTAVES_MOST`.
const OCTAVES_MOST = 6;
fn octaves_of(size: f32, e: f32) -> i32 { return clamp(i32(log2(max(size / (3.0 * e), 1.0))) + 1, 1, OCTAVES_MOST); }

// Over `under`, premultiplied: `over` (premultiplied) on top.
fn over(top: vec4f, under: vec4f) -> vec4f { return top + (1.0 - top.a) * under; }

// The cloud lasts this long, s, thinning out from `CLOUD_FADE` of it; a view no taller than `NEAR_RADII` crater radii sees it
// thin faster (the camera is in it), down to `NEAR_COVER` of its cover, and holds the light to `NEAR_LIGHT` of what it is from
// afar (the eye's exposure).
const CLOUD_FADE = 0.35; const NEAR_COVER = 0.3; const NEAR_LIGHT = 0.12;

// Landing `k` as the view sees it: its crater's radius, m, its age, s, whether it struck liquid, its own number; how near the eye
// stands (0..1: a view only a few crater radii tall is in the cloud), the eye's exposure, how much of what it left shows
// (`thin`), and the clock its cloud runs by (the near view runs it faster).
struct Landing { rc: f32, age: f32, wet: bool, seed: i32, near: f32, exposure: f32, thin: f32, clock: f32 }
fn landing_of(k: i32) -> Landing {
  let c = shower.hit[k];
  let s = shower.state[k];
  let near = clamp(shower.wind.z / (NEAR_RADII * c.z), 0.0, 1.0);
  return Landing(c.z, c.w, s.x > 0.5, i32(s.z), near, mix(NEAR_LIGHT, 1.0, near * near), mix(NEAR_COVER, 1.0, near) * s.y, c.w * mix(CLOUD_NEAR_RATE, 1.0, near));
}
