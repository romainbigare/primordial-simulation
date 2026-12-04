// Seeded places over time, for things that move about a home (animals now; people, boats and drifting seeds later). A
// place is a pure function of the thing's seed and of a time handed in, never of how the page got there, so a pause, a
// play and a picture of the same time agree. Two clocks, never mixed: the world's time in years (a slow drift about
// home, that carries the thing from one monthly frame to the next) and the page's real time in seconds (a walk and its
// steps, so a slow world still shows things moving).

const WANDER_TAU = 6.2831853;

// The years a slow drift about home takes to go once round, least and most (each axis its own period).
const DRIFT_YEARS = vec2f(1.0, 2.5);
// A drift about home at world time `years`, each axis -1..1: a slow loop of two periods that never repeat in step.
fn wander_drift(seed: vec2i, years: f32) -> vec2f {
  let period = vec2f(mix(DRIFT_YEARS.x, DRIFT_YEARS.y, unit(seed, 31)), mix(DRIFT_YEARS.x, DRIFT_YEARS.y, unit(seed, 32)));
  let phase = vec2f(unit(seed, 33), unit(seed, 34));
  return vec2f(sin(WANDER_TAU * fract(years / period.x + phase.x)), sin(WANDER_TAU * fract(years / period.y + phase.y)));
}

// The seconds a walk takes to go once round its loop, least and most, and the seconds between its rests, least and
// most; and how deep a rest is (the share of its pace the walk drops by: 1 stands still).
const WALK_S = vec2f(14.0, 30.0);
const REST_S = vec2f(9.0, 21.0);
const REST_DEPTH = 0.95;
// A walk in the semi-axes `reach` m about home: where it is (m from home), the unit vector it heads along, how much it
// moves now (0 standing at a rest, 1 walking), and the strides it has taken (cycles, never wrapped) of `stride` m. A
// loop about home, an ellipse turned at random, run at a pace that rises and falls (the rests), so it heads where it
// goes, and its steps are its distance run over their length: standing still it takes none.
struct WanderWalk { at: vec2f, heading: vec2f, pace: f32, steps: f32 }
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
  let run = WANDER_TAU * 0.5 * (semi.x + semi.y) * kept / period;
  return WanderWalk(at, along / max(length(along), 1e-6), smoothstep(0.1, 0.5, pace), run / max(stride, 1e-6));
}
