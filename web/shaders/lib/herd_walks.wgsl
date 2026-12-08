// The kills of the month, drawn by their own instances of members.wgsl (web/src/kills.ts): the moments of a kill's scene, and how
// far along its way a body is at a share of a walk. A kill's two animals are bodies of the walk (web/src/walk-keys.ts), whose rows
// of the key texture the kill's words name.

// The kills of the draw (web/src/herds.ts `KILLS_MOST`): their number (x), then the words of each: the key rows of its prey (x) and
// of its hunter (y), 1 where the prey is young (z), and the draws of its scene (w).
const KILLS_MOST = 256;
struct Kills { head: vec4u, items: array<vec4u, KILLS_MOST> }
@group(0) @binding(5) var<uniform> kills: Kills;

// A body that is eased in and out of a move speeds up over the first `WALK_EASE` of its time and slows down over the last; between
// them it goes at one pace.
const WALK_EASE = 0.2;

// A kill's scene, in shares of the gap, each time seeded by the prey's draws (`kill_times`): it starts this far into the gap (least,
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

// How far along its way a body is at share `u` of its move (x, 0..1) and how fast it goes (y, 1 at its steady pace): it
// speeds up over the first `WALK_EASE` of its time, goes at one pace, and slows down over the last.
fn walk_along(u: f32) -> vec2f {
  let r = WALK_EASE;
  var x = 0.5 * r + (u - r);
  if (u < r) { x = 0.5 * u * u / r; }
  if (u > 1.0 - r) { x = (1.0 - r) - 0.5 * (1.0 - u) * (1.0 - u) / r; }
  return vec2f(x / (1.0 - r), min(min(u / r, (1.0 - u) / r), 1.0));
}
