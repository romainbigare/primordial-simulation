// The leaves that a thrown tree sheds (tree_leaves.wgsl) and the turf a flick tears up (blow_leaves.wgsl) are drawn alike: bunches of a few leaves, each its true size in metres (a bunch under
// a pixel is a speckle, drawn a pixel wide and faint by the share of the pixel it covers), carried a short way by the air and falling, thinning over `LEAF_TRAIL_S`. Each bunch is one quad.

// How wide a bunch is (m: a few leaves), how long a leaf keeps the speed of what shed it in the air (s: the stopping time of a light leaf), how fast it falls (m/s), the wind's drift (m/s),
// how long a stream lasts (s), the stream of the draws of the leaves' noise, and the leaves' own brown at the end of their life (linear).
const LEAF_SIZE = 0.1;
const LEAF_DRAG_S = 0.25;
const LEAF_FALL = 0.8;
const LEAF_WIND = 0.9;
const LEAF_TRAIL_S = 3.5;
const LEAF_STREAM = 131;
const LEAF_DRY = vec3f(0.255, 0.118, 0.045);
// A bunch's outline reaches this many of its sizes from its middle at most (`leaf_bunch`: the noise breaks its edge by 0.3).
const LEAF_EDGE = 1.43;

fn leaf_noise(p: vec2f, draw_of: f32, k: i32) -> f32 { return noise(p + vec2f(draw_of * 53.0, draw_of * 29.0), LEAF_STREAM + k).x; }

// How much of a stream is left `age` s after a leaf was shed: whole at first, thinning from a third of `LEAF_TRAIL_S` on.
fn leaf_thin(age: f32) -> f32 { return 1.0 - ease(0.35, 1.0, age / LEAF_TRAIL_S); }

// The distance a leaf has gone along its shedder's speed `fell` s into the air, less what it would have gone in the same time at that speed (m per m/s): it stops in `LEAF_DRAG_S`.
fn leaf_lag(fell: f32, age: f32) -> f32 { return LEAF_DRAG_S * (1.0 - exp(-fell / LEAF_DRAG_S)) - age; }

// How far from its middle a bunch of the draws `h` shows, m, at `e` m a pixel.
fn leaf_reach(h: vec4f, e: f32) -> f32 { return LEAF_EDGE * max(LEAF_SIZE * (0.5 + 0.9 * h.w), e); }

// A bunch of leaves of colour `leaf` (linear) at `v` m from its middle (the pixel `at` m, for a bunch under a pixel: it lights the pixels of its patch at random, by the share of the pixel it covers, so many of them
// make a sparse speckle of distinct pixels, never a wash), `e` m a pixel, its four draws `h` (a turn, a width, a tint, a size) and `fade` the share of it left (its stream's thinning), the browning `decay` (0 to 1)
// and the draw `draw_of` of the noise: premultiplied cover and colour, nothing where the pixel is off the bunch.
fn leaf_bunch(at: vec2f, v: vec2f, h: vec4f, e: f32, fade: f32, draw_of: f32, decay: f32, leaf: vec3f) -> vec4f {
  let true_size = LEAF_SIZE * (0.5 + 0.9 * h.w);
  let size = max(true_size, e);
  if (dot(v, v) > 4.0 * size * size) { return vec4f(0.0); }
  let spin = 6.2832 * h.x;
  let u = vec2f(v.x * cos(spin) + v.y * sin(spin), -v.x * sin(spin) + v.y * cos(spin)) / vec2f(size, size * (0.45 + 0.4 * h.y));
  let share = fade * (true_size * true_size) / (size * size);
  let lit = select(step(unit(vec2i(floor(at / e)), LEAF_STREAM + 22), share), fade, true_size >= e);
  let cover = (1.0 - smoothstep(0.7, 1.0, length(u) * (1.0 + 0.3 * leaf_noise(2.0 * u + h.z * 30.0, draw_of, 20)))) * lit;
  if (cover <= 0.0) { return vec4f(0.0); }
  let rgb = mix(leaf * mix(vec3f(1.0), vec3f(1.5, 1.25, 0.55), 0.6 * h.z * h.z) * (0.45 + 1.0 * h.y) * (0.8 + 0.4 * leaf_noise(5.0 * u, draw_of, 21)), LEAF_DRY * (0.7 + 0.6 * h.z), ease(0.0, 0.8, decay) * 0.8);
  return vec4f(rgb * cover, cover);
}
