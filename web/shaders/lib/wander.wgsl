// Seeded walks about a place, for things that move about a home (an animal about its place in its herd now; people later).
// A place is a pure function of the thing's seed and of the page's real time handed in, never of how the page got there,
// so a pause, a play and a picture of the same time agree.

const WANDER_TAU = 6.2831853;

// The seconds a walk takes to go once round its loop, least and most, and the seconds between its rests, least and
// most; and how deep a rest is (the share of its pace the walk drops by: 1 stands still).
const WALK_S = vec2f(14.0, 30.0);
const REST_S = vec2f(9.0, 21.0);
const REST_DEPTH = 0.95;
// A walk in the semi-axes `reach` m about home: where it is (m from home), the unit vector it heads along, how much it
// moves now (0 standing at a rest, 1 walking), and the strides it has taken (cycles, never wrapped) of `stride` m. A
// loop about home, an ellipse turned at random, run at a pace that rises and falls (the rests), so it heads where it
// goes, and its steps are its distance run over their length: standing still it takes none; and how fast it goes, m/s.
struct WanderWalk { at: vec2f, heading: vec2f, pace: f32, steps: f32, speed: f32 }
fn wander_walk(seed: vec2i, seconds: f32, reach: f32, stride: f32) -> WanderWalk {
  let period = mix(WALK_S.x, WALK_S.y, unit(seed, 41));
  let rest = mix(REST_S.x, REST_S.y, unit(seed, 45));
  let semi = reach * vec2f(mix(0.6, 1.0, unit(seed, 42)), mix(0.25, 0.6, unit(seed, 43)));
  let turn = WANDER_TAU * unit(seed, 44);
  // The pace is 1 + REST_DEPTH cos(w): 0.05 at a rest, nearly 2 between; the time it keeps is its integral.
  let w = WANDER_TAU * fract(seconds / rest + unit(seed, 46));
  let pace = 1.0 + REST_DEPTH * cos(w);
  let kept = seconds + REST_DEPTH * sin(w) * rest / WANDER_TAU;
  let theta = WANDER_TAU * fract(kept / period + unit(seed, 47));
  let rot = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn));
  let at = rot * vec2f(semi.x * cos(theta), semi.y * sin(theta));
  let along = rot * vec2f(-semi.x * sin(theta), semi.y * cos(theta));
  // (The loop's length is about that of a circle of the mean semi-axis.)
  let loop_m = WANDER_TAU * 0.5 * (semi.x + semi.y);
  return WanderWalk(at, along / max(length(along), 1e-6), smoothstep(0.1, 0.5, pace), loop_m * kept / period / max(stride, 1e-6), loop_m * pace / period);
}
