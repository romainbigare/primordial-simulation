// The way a herd goes over its home range (web/src/herd-places.ts `wayAt` repeats it for the marks over the map): a pure
// function of the herd's draws, its range, its body and two clocks, so a pause, a play and a picture agree.
//  - On the world's time (years), the middle of the ground it uses shifts about its home with the seasons and over years
//    (`way_middle`): a fed herd uses one part of its range in one season and another in the next.
//  - On the page's real time, at real speeds, it lives a day as an animal does: an hour busy, an hour at rest, so it works
//    half the day (the core's `busy`, 0.5). Each busy hour it first walks to new ground at its walking speed (the core's,
//    √(Froude 0.25 g L)), then grazes on, creeping, over the rest of the hour; at rest it stands. Over a day its ways add to
//    the day range of a mammal of its mass (`day_range`), within its home range of radius 10^`ROAM` m.
// The way is a smooth meander through the range (`WAY_FREQ`, `WAY_AMP`: three waves to each axis that never repeat in
// step) walked at the pace the hour gives, so the herd goes on where it went and turns as it goes. A herd keeps to its
// square: a way that would leave it turns back at its edge.

// The share of its range's radius the middle of the ground a herd uses shifts by over the seasons and years, and the share
// it ranges about that middle in its days (together, its whole range).
const WAY_SHIFT = 0.4;
const WAY_SPAN = 0.6;
// The years the shift goes round in: once a year (the seasons) and once in several (the years differ), the first weighing
// `SHIFT_SEASON` of it.
const SHIFT_YEARS = vec2f(1.0, 4.3);
const SHIFT_SEASON = 0.6;
// A busy bout and a rest, s (an hour each: ungulates graze in bouts of one to a few hours, from memory), and the share of a
// day's way it covers walking to new ground at its walking speed (the rest it grazes along, creeping).
const BOUT_S = 3600.0;
const CYCLE_S = 7200.0;
const CYCLES_A_DAY = 12.0;
const TRAVEL_SHARE = 0.4;
// The waves of the meander, in each axis: their frequencies over the way's measure and their amplitudes (they sum to 1, so
// the meander stays in a disc of radius 1), and the mean speed of a point on it over the measure (√Σ a² ω²).
const WAY_FREQ = vec3f(1.0, 1.618034, 2.618034);
const WAY_AMP = vec3f(0.5, 0.3, 0.2);
const WAY_RATE = 0.8716;

// A herd's way at a moment: where it is, m from its square's north-west corner; how fast it goes there on the real clock,
// m/s (east, south); the way it faces (along the way, even at rest); how far it has gone along its way, m (what its
// strides count); and what it does: walks to new ground (`travel`), grazes (`graze`) or rests (`rest`), one of them 1.
struct Way { at: vec2f, vel: vec2f, facing: vec2f, along: f32, travel: f32, graze: f32, rest: f32 }

// The meander at measure `u` (each axis −1..1) and its rate over the measure, for the herd's draws `seed`.
fn meander(seed: vec2i, u: f32) -> array<vec2f, 2> {
  let a = WAY_FREQ * u;
  let p0 = a.x + WANDER_TAU * vec2f(unit(seed, 81), unit(seed, 82));
  let p1 = a.y + WANDER_TAU * vec2f(unit(seed, 83), unit(seed, 84));
  let p2 = a.z + WANDER_TAU * vec2f(unit(seed, 85), unit(seed, 86));
  let p = WAY_AMP.x * sin(p0) + WAY_AMP.y * sin(p1) + WAY_AMP.z * sin(p2);
  let d = WAY_AMP.x * WAY_FREQ.x * cos(p0) + WAY_AMP.y * WAY_FREQ.y * cos(p1) + WAY_AMP.z * WAY_FREQ.z * cos(p2);
  return array<vec2f, 2>(p, d);
}

// The middle of the ground herd `seed` uses at the world's time `years`, m from its home, for a range of radius `range` m:
// a wave of the seasons and a slower one of the years, each of a period of its own draw about `SHIFT_YEARS`.
fn way_middle(seed: vec2i, years: f32, range: f32) -> vec2f {
  let periods = SHIFT_YEARS * vec2f(mix(0.9, 1.1, unit(seed, 90)), mix(0.9, 1.1, unit(seed, 91)));
  let season = sin(WANDER_TAU * (fract(years / periods.x) + vec2f(unit(seed, 92), unit(seed, 93))));
  let slow = sin(WANDER_TAU * (fract(years / periods.y) + vec2f(unit(seed, 94), unit(seed, 95))));
  return WAY_SHIFT * range * (SHIFT_SEASON * season + (1.0 - SHIFT_SEASON) * slow);
}

// `x` m kept within 0..`side` by turning back at each edge, and the sign that turns a speed with it.
fn fold_in(x: f32, side: f32) -> vec2f {
  let m = x - 2.0 * side * floor(x / (2.0 * side));
  return select(vec2f(2.0 * side - m, -1.0), vec2f(m, 1.0), m <= side);
}

// The way of herd `seed` whose home is `home` m from its square's corner, in a square `side` m wide, of range radius
// `range` m, walking speed `speed` m/s and day range `day_m` m, at the world's time `years` and at `seconds` s into day
// `day` of the page's real clock (seconds may run below 0 or past a day: the clock is counted whole).
fn way_at(seed: vec2i, home: vec2f, side: f32, range: f32, speed: f32, day_m: f32, years: f32, day: f32, seconds: f32) -> Way {
  var w: Way;
  let span = WAY_SPAN * range;
  // The measure of the way a busy bout covers, and the time it walks to new ground at its speed (at most half the bout).
  let bout_m = day_m / CYCLES_A_DAY;
  let du = bout_m / max(span * WAY_RATE, 1e-6);
  let walk_s = min(TRAVEL_SHARE * bout_m / max(speed, 1e-6), 0.5 * BOUT_S);
  // The cycle of a busy bout and a rest the moment falls in (the herd's own hour of the clock) and the time into it.
  let t = seconds + CYCLE_S * unit(seed, 96);
  let k = floor(t / CYCLE_S);
  let r = t - k * CYCLE_S;
  var q = 1.0;
  var rate = 0.0;
  if (r < walk_s) {
    q = TRAVEL_SHARE * r / walk_s;
    rate = TRAVEL_SHARE / walk_s;
    w.travel = 1.0;
  } else if (r < BOUT_S) {
    q = TRAVEL_SHARE + (1.0 - TRAVEL_SHARE) * (r - walk_s) / (BOUT_S - walk_s);
    rate = (1.0 - TRAVEL_SHARE) / (BOUT_S - walk_s);
    w.graze = 1.0;
  } else {
    w.rest = 1.0;
  }
  let u = (day * CYCLES_A_DAY + k + q) * du;
  let m = meander(seed, u);
  let free = home + way_middle(seed, years, range) + span * m[0];
  let fx = fold_in(free.x, side);
  let fy = fold_in(free.y, side);
  let turn = vec2f(fx.y, fy.y);
  w.at = vec2f(fx.x, fy.x);
  w.vel = turn * span * m[1] * rate * du;
  w.facing = normalize(turn * m[1] + vec2f(1e-6, 0.0));
  w.along = u * span * WAY_RATE;
  return w;
}
