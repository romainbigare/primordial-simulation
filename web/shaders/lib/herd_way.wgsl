// The way a herd goes over its home range (web/src/herd-way.ts `wayAt` repeats it for the marks over the map): a pure
// function of the herd's draws, its range, its body, the ground of its square (lib/herd_ground.wgsl) and two clocks, so a
// pause, a play and a picture agree.
//  - On the world's time (years), the middle of the ground it uses shifts about its home with the seasons and over years
//    (`way_middle`): a fed herd uses one part of its range in one season and another in the next.
//  - On the page's real time, at real speeds, it lives a day as an animal does: an hour busy, an hour at rest, so it works
//    half the day (the core's `busy`, 0.5). Each busy hour (a bout) it walks to a stop at its walking speed (the core's,
//    √(Froude 0.25 g L)), grazes on from there, creeping, to where it rests, and rests there. Over a day its ways add to the
//    day range of a mammal of its mass (`day_range`), within its home range of radius 10^`ROAM` m.
// Where it stops and rests follows a smooth meander through its range (`WAY_FREQ`, `WAY_AMP`: three waves to each axis
// that never repeat in step), so it goes on where it went; about each point of the meander it takes the best of a few
// places by the ground (`stop_near`): lush, flat, dry, its way there dry. Where its way would cross liquid it goes round
// it (`detour`). Once a day it walks to the shore of its square nearest the ground it uses and stays there through the
// bout and its rest (`water_of`). A herd keeps to its square: the meander turns back at its edge.

// The share of its range's radius the middle of the ground a herd uses shifts by over the seasons and years, and the share
// it ranges about that middle in its days (together, its whole range).
const WAY_SHIFT = 0.4;
const WAY_SPAN = 0.6;
// The years the shift goes round in: once a year (the seasons) and once in several (the years differ), the first weighing
// `SHIFT_SEASON` of it.
const SHIFT_YEARS = vec2f(1.0, 4.3);
const SHIFT_SEASON = 0.6;
// A busy bout and a rest, s (an hour each: ungulates graze in bouts of one to a few hours, from memory), and the share of
// a bout's way along the meander it walks to its stop (the rest it grazes along, creeping).
const BOUT_S = 3600.0;
const CYCLE_S = 7200.0;
const CYCLES_A_DAY = 12.0;
const TRAVEL_SHARE = 0.4;
// The waves of the meander, in each axis: their frequencies over the way's measure and their amplitudes (they sum to 1, so
// the meander stays in a disc of radius 1), and the mean speed of a point on it over the measure (√Σ a² ω²).
const WAY_FREQ = vec3f(1.0, 1.618034, 2.618034);
const WAY_AMP = vec3f(0.5, 0.3, 0.2);
const WAY_RATE = 0.8716;
// The places a herd weighs for a stop, the first the meander's own point, the others within this share of a bout's way of
// it; and how far aside of a way that crosses liquid it tries to go round, in halves of the way's length.
const STOP_TRIES = 4;
const STOP_REACH = 0.5;
const DETOUR = vec3f(0.6, 1.2, 2.4);
// A herd drinks at a shore that lies within this many of its range's radii of the middle of the ground it uses.
const WATER_RANGES = 1.5;
// The seconds a herd draws in to walk (`Way.gather`), and spreads again once it stops.
const GATHER_S = 20.0;
const SPREAD_S = 45.0;
// The step between the draws of one bout and the next (an odd number: each bout's draws are a stream of their own).
const BOUT_STRIDE = 92821;

// What a herd's way is made of: its draws, its home (m from its square's corner), its square of the window (-1: none) and
// the square's side, m, its range's radius, m, its walking speed, m/s, its day range, m, and the share of its food it
// browses (0 grazes .. 1 browses).
struct Roam { seed: vec2i, home: vec2f, sw: i32, side: f32, range: f32, speed: f32, day_m: f32, browse: f32 }

// A herd's way at a moment: where it is, m from its square's corner; how fast it goes there on the real clock, m/s (east,
// south); the way it faces (along the way, even at rest; to the liquid at a shore); how far it has gone this bout, m (what
// its strides count); what it does: walks (`travel`), grazes (`graze`) or rests (`rest`), one of them 1; how far it is
// drawn in to walk (`gather`, 0 spread .. 1) and lined along a shore (`line`), and how fast each changes, a second; and the
// unit vector to the liquid at that shore.
struct Way { at: vec2f, vel: vec2f, facing: vec2f, along: f32, travel: f32, graze: f32, rest: f32, gather: f32, gather_v: f32, line: f32, line_v: f32, shore: vec2f }

// A moment on a herd's clock: its bout (counted from the real clock's first day, 12 a day) and the seconds into its cycle.
struct Bout { n: i32, r: f32 }

// The draws of bout `n` of a herd of draws `seed`.
fn bout_seed(seed: vec2i, n: i32) -> vec2i { return vec2i(seed.x ^ (n * BOUT_STRIDE), seed.y); }

// The bout of herd `seed` at `seconds` into day `day` of the real clock (its own hour of the clock).
fn bout_at(seed: vec2i, day: f32, seconds: f32) -> Bout {
  let t = seconds + CYCLE_S * unit(seed, 96);
  let k = floor(t / CYCLE_S);
  return Bout(i32(day) * i32(CYCLES_A_DAY) + i32(k), t - k * CYCLE_S);
}

// The meander at measure `u` (each axis −1..1), for the herd's draws `seed`.
fn meander(seed: vec2i, u: f32) -> vec2f {
  let a = WAY_FREQ * u;
  let p0 = a.x + WANDER_TAU * vec2f(unit(seed, 81), unit(seed, 82));
  let p1 = a.y + WANDER_TAU * vec2f(unit(seed, 83), unit(seed, 84));
  let p2 = a.z + WANDER_TAU * vec2f(unit(seed, 85), unit(seed, 86));
  return WAY_AMP.x * sin(p0) + WAY_AMP.y * sin(p1) + WAY_AMP.z * sin(p2);
}

// The middle of the ground herd `seed` uses at the world's time `years`, m from its home, for a range of radius `range` m:
// a wave of the seasons and a slower one of the years, each of a period of its own draw about `SHIFT_YEARS`.
fn way_middle(seed: vec2i, years: f32, range: f32) -> vec2f {
  let periods = SHIFT_YEARS * vec2f(mix(0.9, 1.1, unit(seed, 90)), mix(0.9, 1.1, unit(seed, 91)));
  let season = sin(WANDER_TAU * (fract(years / periods.x) + vec2f(unit(seed, 92), unit(seed, 93))));
  let slow = sin(WANDER_TAU * (fract(years / periods.y) + vec2f(unit(seed, 94), unit(seed, 95))));
  return WAY_SHIFT * range * (SHIFT_SEASON * season + (1.0 - SHIFT_SEASON) * slow);
}

// `x` m kept within 0..`side` by turning back at each edge.
fn fold_in(x: f32, side: f32) -> f32 {
  let m = x - 2.0 * side * floor(x / (2.0 * side));
  return select(2.0 * side - m, m, m <= side);
}

// The point of herd `r`'s meander `q` of the way into bout `n` (0 its start, 1 its end), at the world's time `years`.
fn meander_at(r: Roam, years: f32, n: i32, q: f32) -> vec2f {
  let du = r.day_m / CYCLES_A_DAY / max(WAY_SPAN * r.range * WAY_RATE, 1e-6);
  let free = r.home + way_middle(r.seed, years, r.range) + WAY_SPAN * r.range * meander(r.seed, (f32(n) + q) * du);
  return vec2f(fold_in(free.x, r.side), fold_in(free.y, r.side));
}

// Where herd `r` stops about `anchor` in bout `n` (`rest`: where it rests, else where it stops walking, reached from `start`):
// the best of `STOP_TRIES` places by the ground, never under liquid.
fn stop_near(r: Roam, n: i32, rest: bool, anchor: vec2f, start: vec2f) -> vec2f {
  let reach = STOP_REACH * r.day_m / CYCLES_A_DAY;
  let steep = select(mix(SCORE_STEEP.x, SCORE_STEEP.y, r.browse), SCORE_STEEP.z, rest);
  let s = bout_seed(r.seed, n);
  let k = select(110, 120, rest);
  var best = anchor;
  var top = -1e9;
  for (var i = 0; i < STOP_TRIES; i++) {
    let d = select(reach * sqrt(unit(s, k + 2 * i)), 0.0, i == 0);
    let a = WANDER_TAU * unit(s, k + 2 * i + 1);
    let c = clamp(anchor + d * vec2f(cos(a), sin(a)), vec2f(0.0), vec2f(r.side));
    var score = ground_score(ground_cell(r.sw, c, r.side), steep) - SCORE_DRIFT * d / max(reach, 1e-6);
    if (!rest && path_wet(r.sw, start, c, r.side) > 0) { score -= SCORE_WET_WAY; }
    if (score > top) { top = score; best = c; }
  }
  // Where all lie under liquid (its way crosses a pond), the first dry point on the way back to its home (dry ground).
  for (var i = 1; i <= PATH_CHECKS && ground_wet(ground_cell(r.sw, best, r.side)); i++) { best = mix(best, r.home, f32(i) / f32(PATH_CHECKS)); }
  return best;
}

// The shore herd `r` drinks at in bout `n`, if it drinks then: once a day, in a bout of its own draw, at the shore place of
// its square nearest the middle of the ground it uses, within `WATER_RANGES` of its range (xy; zw the unit vector to the
// liquid; none: 0).
fn water_of(r: Roam, years: f32, n: i32) -> vec4f {
  let day = i32(floor(f32(n) / CYCLES_A_DAY));
  if (n - day * i32(CYCLES_A_DAY) != i32(floor(unit(bout_seed(r.seed, day), 97) * CYCLES_A_DAY))) { return vec4f(0.0); }
  let middle = r.home + way_middle(r.seed, years, r.range);
  var best = vec4f(0.0);
  var near = WATER_RANGES * r.range;
  for (var i = 0; i < SHORES; i++) {
    let s = shore_of(r.sw, i);
    if (dot(s.zw, s.zw) > 0.0 && distance(s.xy, middle) < near) { near = distance(s.xy, middle); best = s; }
  }
  return best;
}

// The points a herd's bout `n` is chosen about: where it rested after the bout before, where it stops walking and where it
// rests (on the meander, or about its prey for a hunter).
struct Anchors { rest_before: vec2f, stop: vec2f, rest: vec2f }
fn meander_anchors(r: Roam, years: f32, n: i32) -> Anchors {
  return Anchors(meander_at(r, years, n - 1, 1.0), meander_at(r, years, n, TRAVEL_SHARE), meander_at(r, years, n, 1.0));
}

// Where herd `r` rests after bout `n`, about `anchor`: at its shore after a bout it drinks in.
fn rest_of(r: Roam, years: f32, n: i32, anchor: vec2f) -> vec2f {
  let w = water_of(r, years, n);
  if (dot(w.zw, w.zw) > 0.0) { return w.xy; }
  return stop_near(r, n, true, anchor, anchor);
}

// The middle of a way round the liquid between `a` and `b`: of the straight way and a few aside of it (each two legs by a
// point aside), the one with the fewest points in liquid, the first of those (the herd wades only where none is dry).
fn detour(r: Roam, a: vec2f, b: vec2f) -> vec2f {
  var best = 0.5 * (a + b);
  var least = path_wet(r.sw, a, b, r.side);
  let aside = vec2f(b.y - a.y, a.x - b.x) * 0.5;
  for (var i = 0; i < 6 && least > 0; i++) {
    let w = clamp(0.5 * (a + b) + aside * DETOUR[i / 2] * select(1.0, -1.0, i % 2 == 1), vec2f(0.0), vec2f(r.side));
    let wet = path_wet(r.sw, a, w, r.side) + path_wet(r.sw, w, b, r.side) + select(0, PATH_CHECKS, ground_wet(ground_cell(r.sw, w, r.side)));
    if (wet < least) { least = wet; best = w; }
  }
  return best;
}

// The point `d` m along the way from `a` through `m` to `b`, and the unit vector it goes along there.
fn along_legs(a: vec2f, m: vec2f, b: vec2f, d: f32) -> array<vec2f, 2> {
  let first = distance(a, m);
  if (d < first) { return array<vec2f, 2>(a + (m - a) * d / first, (m - a) / first); }
  let leg = normalize(b - m + vec2f(1e-6, 0.0));
  return array<vec2f, 2>(m + leg * (d - first), leg);
}

// The way of herd `r` at moment `b` of its clock, about the anchors `a`, at the world's time `years`: it walks from where it
// rested to its stop, then grazes on to where it rests, each round any liquid (to a shore, round it to a cell's width short
// of the water, then on to the waterline), and rests.
fn way_in(r: Roam, years: f32, b: Bout, a: Anchors) -> Way {
  var w: Way;
  let start = rest_of(r, years, b.n - 1, a.rest_before);
  let water = water_of(r, years, b.n);
  let before = water_of(r, years, b.n - 1);
  let drinks = dot(water.zw, water.zw) > 0.0;
  let drank = dot(before.zw, before.zw) > 0.0;
  var stop = water.xy;
  var rest = water.xy;
  if (!drinks) {
    stop = stop_near(r, b.n, false, a.stop, start);
    rest = stop_near(r, b.n, true, a.rest, a.rest);
  }
  let mid = detour(r, start, select(stop, stop - water.zw * r.side / f32(GRID), drinks));
  let walk_m = distance(start, mid) + distance(mid, stop);
  let walk_s = min(walk_m / max(r.speed, 1e-3), 0.5 * BOUT_S);
  if (b.r < walk_s) {
    let d = walk_m * b.r / walk_s;
    let on = along_legs(start, mid, stop, d);
    w.at = on[0];
    w.vel = on[1] * walk_m / walk_s;
    w.facing = on[1];
    w.along = d;
    w.travel = 1.0;
    w.gather = ease(0.0, GATHER_S, b.r);
    w.gather_v = 6.0 * w.gather * (1.0 - w.gather) / GATHER_S;
    if (drank) {
      w.line = 1.0 - ease(0.0, GATHER_S, b.r);
      w.line_v = -6.0 * w.line * (1.0 - w.line) / GATHER_S;
      w.shore = before.zw;
    }
    return w;
  }
  let turn = detour(r, stop, rest);
  let creep_m = distance(stop, turn) + distance(turn, rest);
  let came = along_legs(start, mid, stop, walk_m)[1];
  let f = min((b.r - walk_s) / (BOUT_S - walk_s), 1.0);
  let on = along_legs(stop, turn, rest, creep_m * f);
  w.at = on[0];
  w.facing = select(came, on[1], creep_m > 1e-3);
  w.along = walk_m + creep_m * f;
  if (b.r < BOUT_S) {
    w.vel = on[1] * creep_m / (BOUT_S - walk_s);
    w.graze = 1.0;
    let spread = ease(walk_s, walk_s + SPREAD_S, b.r);
    w.gather = 1.0 - spread;
    w.gather_v = -6.0 * spread * (1.0 - spread) / SPREAD_S;
    if (drinks) { w.line = spread; w.line_v = -w.gather_v; }
  } else {
    w.rest = 1.0;
    w.line = select(0.0, 1.0, drinks);
  }
  if (drinks) { w.shore = water.zw; w.facing = water.zw; }
  return w;
}

// The way of herd `r` at `seconds` into day `day` of the page's real clock (seconds may run below 0 or past a day: the
// clock is counted whole), at the world's time `years`.
fn way_at(r: Roam, years: f32, day: f32, seconds: f32) -> Way {
  let b = bout_at(r.seed, day, seconds);
  return way_in(r, years, b, meander_anchors(r, years, b.n));
}

// Where hunter `r` looks for its stop in bout `n`: within its reach of the place its prey herd `prey` stood as the bout
// began (by its own draw).
fn prey_near(r: Roam, prey: Roam, years: f32, day: f32, n: i32) -> vec2f {
  let reach = STOP_REACH * r.day_m / CYCLES_A_DAY;
  let start = f32(n - i32(day) * i32(CYCLES_A_DAY)) * CYCLE_S - CYCLE_S * unit(r.seed, 96);
  let a = WANDER_TAU * unit(bout_seed(r.seed, n), 99);
  return clamp(way_at(prey, years, day, start).at + reach * vec2f(cos(a), sin(a)), vec2f(0.0), vec2f(r.side));
}

// The way of hunter `r` that follows the prey herd `before` in the bout before the moment and `now` in its bout (a prey of no
// speed is none: the hunter goes its own way then), at `seconds` into day `day` of the real clock: its stops are chosen about
// where its prey stood as each bout began (`prey_near`), so it keeps to its prey's range as the prey goes about it.
fn hunter_way(r: Roam, before: Roam, now: Roam, years: f32, day: f32, seconds: f32) -> Way {
  let b = bout_at(r.seed, day, seconds);
  var a = meander_anchors(r, years, b.n);
  if (before.speed > 0.0) { a.rest_before = prey_near(r, before, years, day, b.n - 1); }
  if (now.speed > 0.0) {
    a.stop = prey_near(r, now, years, day, b.n);
    a.rest = a.stop;
  }
  return way_in(r, years, b, a);
}
