// The members of the live map's takers that cross a cell's edge between two frames, and the kills of the month (web/src/herds.ts
// `windowOf`, web/src/kills.ts), drawn by their own instances of members.wgsl: which member walks and when, the point of the edge
// it walks by, and the moments of a kill's scene. Its slots and squares are those of lib/herd_marks.wgsl.

// The kills of the window (web/src/herds.ts `windowOf`): the walkers listed (x) and the kills (y), then the words of each kill: its
// square of the window, its prey's row in the table and its hunter's (`square | prey << 5 | hunter << 8`), the rank of the prey and of
// the hunter in the square, and 1 where the prey is young (a member of the slot's young group). The kills listed are those of the slot's hunters: a hunter of rank k in a square holds the kill at
// `Slot.kill.z` + k.
const KILLS_MOST = 256;
struct Kills { head: vec4u, items: array<vec4u, KILLS_MOST> }
@group(0) @binding(5) var<uniform> kills: Kills;

// A member that walks over a cell's edge in the gap starts this far into it (least, most, as a share of the gap) and walks
// for this long (least, most); the first and last `WALK_EASE` of its time it speeds up and slows down, between them it walks
// at one pace.
const WALK_FROM = vec2f(0.02, 0.52);
const WALK_FOR = vec2f(0.3, 0.46);
const WALK_EASE = 0.2;

// What the gap holds of member `rank`'s walk over a cell's edge: `kind` 0 none, 1 it walks in (one of the first that are
// born), 2 it walks out (one of the first to die); the shares of the gap its walk starts and ends at; the edge's code. The
// walk's own moments are its rank's draws.
struct Walk { kind: i32, start: f32, end: f32, edge: f32 }
fn walk_of(s: Slot, rank: i32, seed: vec2i) -> Walk {
  var w = Walk(0, 0.0, 0.0, 0.0);
  let was = i32(floor(s.counts.x));
  let is = i32(floor(s.counts.y));
  if (rank >= was && rank < was + i32(s.walk.x)) {
    w = Walk(1, 0.0, 0.0, s.walk.z);
  } else if (rank >= is && rank < min(is + i32(s.walk.y), was)) {
    w = Walk(2, 0.0, 0.0, s.walk.w);
  }
  w.start = mix(WALK_FROM.x, WALK_FROM.y, unit(seed, 16));
  w.end = w.start + mix(WALK_FOR.x, WALK_FOR.y, unit(seed, 17));
  return w;
}

// Whether the member whose walk is `w` is on its way at share `share` of the gap: it stands before and after.
fn walking_now(w: Walk, share: f32) -> bool { return w.kind != 0 && share > w.start && share < w.end; }

// A kill's scene, in shares of the gap, each time seeded by the prey's seed (`kill_times`): it starts this far into the gap (least,
// most) when the hunter walks in from where it stands near the prey; the hunter walks to the prey for this long; the prey runs
// for this long. The hunter then stays at the kill until the gap ends. The longest of them from the latest start is under the whole gap.
const KILL_START = vec2f(0.02, 0.18);
const KILL_APPROACH = vec2f(0.14, 0.22);
const KILL_RUN = vec2f(0.05, 0.08);
// The moments of a kill: the hunter starts to walk in, the prey starts to run, the prey is taken.
struct KillTimes { start: f32, run: f32, taken: f32 }
fn kill_times(seed: vec2i) -> KillTimes {
  var t: KillTimes;
  t.start = mix(KILL_START.x, KILL_START.y, unit(seed, 51));
  t.run = t.start + mix(KILL_APPROACH.x, KILL_APPROACH.y, unit(seed, 52));
  t.taken = t.run + mix(KILL_RUN.x, KILL_RUN.y, unit(seed, 53));
  return t;
}

// Whether member `rank` of slot `s` is a prey that is killed in the gap (the ranks that vanish after those that walk away, web/src/herds.ts),
// and the kill the hunter of rank `rank` holds (-1: it hunts none).
fn prey_killed(s: Slot, rank: i32) -> bool {
  let first = i32(floor(s.counts.y)) + i32(s.walk.y);
  return rank >= first && rank < first + i32(s.kill.x);
}
// Whether the prey that is killed at rank `rank` is young (the first `Slot.kill.w` of the killed are, web/src/kills.ts): it is drawn at a
// young member's length from the start, as the scene of its kill draws it.
fn prey_young(s: Slot, rank: i32) -> bool { return rank < i32(floor(s.counts.y)) + i32(s.walk.y) + i32(s.kill.w); }
fn hunter_kill(s: Slot, rank: i32) -> i32 { return select(-1, i32(s.kill.z) + rank, rank < i32(s.kill.y)); }


// How far along its way a walker is at share `u` of its walk (x, 0..1) and how fast it goes (y, 1 at its steady pace): it
// speeds up over the first `WALK_EASE` of its time, walks at one pace, and slows down over the last.
fn walk_along(u: f32) -> vec2f {
  let r = WALK_EASE;
  var x = 0.5 * r + (u - r);
  if (u < r) { x = 0.5 * u * u / r; }
  if (u > 1.0 - r) { x = (1.0 - r) - 0.5 * (1.0 - u) * (1.0 - u) / r; }
  return vec2f(x / (1.0 - r), min(min(u / r, (1.0 - u) / r), 1.0));
}

// The point of the cell's edge `code` (web/src/herds.ts `edgeCode`: the side, west, north, east or south, then four times
// its place in squares) that is nearest the point `at`, m from the corner of the site cell `c`, in the same frame.
fn edge_point(code: f32, at: vec2f, c: vec2i) -> vec2f {
  let side = i32(code) & 3;
  let place = i32(code) >> 2u;
  let column = side % 2 == 0;
  let off = f32(place * i32(herds.map.y) - select(c.y, c.x, column)) * (herds.map.x / herds.map.y);
  return select(vec2f(at.x, off), vec2f(off, at.y), column);
}
