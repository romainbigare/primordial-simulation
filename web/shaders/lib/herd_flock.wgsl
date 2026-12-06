// Where the members of a herd stand about its way (lib/herd_way.wgsl) and how they go (`Gait`, the signal the pose drawn
// follows, lib/herd_poses.wgsl). A herd is loose and alive: each member keeps a place of its own in it for some minutes
// and then walks to another nearby (`member_place`); as the herd walks it draws in to a column a few abreast, the first
// member in front and each after it the later on the way, some straggling far behind, and spreads again once it stops; at
// a shore it lines up along the water, facing it; and each member's heading swings a little about where it goes. No
// member leaves its herd: each place is within a few lengths of the herd's own.

// The ground a walking animal covers in one cycle of its walk's frames, in body lengths (a walk's stride is about as long
// as the animal; Alexander 1976), and how far a member walks about its place, in body lengths.
const STRIDE = 0.9;
const MEMBER_REACH = 0.8;
// The way a member faces is where it goes, drawn to the way its herd faces by this speed, body lengths a second: so at a
// rest it keeps facing along its herd's way (or to the water), and nothing spins as a slow walk turns.
const FACING_PULL = 0.05;
// The lengths from one member to the next as a herd walks, body lengths, and how much that differs between members
// (this share of it at most, more).
const FOLLOW_LENGTHS = 1.3;
const FOLLOW_VARY = 0.6;
// The share of a herd's members that straggle in a bout, and how many body lengths farther back they walk.
const STRAGGLE_SHARE = 0.12;
const STRAGGLE_LENGTHS = vec2f(4.0, 14.0);
// The share of its place in the herd a member keeps as its herd walks: the herd draws in to a column a few abreast.
const COLUMN_KEEP = 0.3;
// At a shore the herd lines up along the water: a member's place across the way to the liquid is stretched by the first,
// along it squeezed by the second and turned to the land side, and the line stands this many body lengths back from the
// waterline a drinking head finds (most of its reach, lib/herd_poses.wgsl `DRINK_AHEAD`: the front of the line drinks and
// stands in shallow liquid, web/src/herd-ground.ts `BANK_MOST`).
const SHORE_LINE = vec2f(1.6, 0.15);
const SHORE_BACK = 0.6;
// A member keeps a place in its herd for this many busy seconds (least, most: it stays at a rest), then walks to a new
// one within this share of the herd's spread of its own, at this share of its walking speed.
const SHUFFLE_S = vec2f(150.0, 420.0);
const SHUFFLE_REACH = 1.0;
const SHUFFLE_PACE = 0.5;
// A member's heading swings this many radians either way about where it goes, over a period of its own, s (least, most).
const HEADING_SWAY = 0.2;
const SWAY_S = vec2f(20.0, 50.0);

// What a member does and how it goes, the signal the pose drawn follows (`member_cell`): how fast it goes over the ground,
// m/s, and that over its kind's walking speed (`pace`, 1 at its walk); the strides it has taken (cycles); the unit vector it
// faces (east, south); and what its herd does, one of them 1: walks to new ground (`travel`), grazes (`graze`) or rests
// (`rest`). At its shore a herd stands facing the water, so a member at a rest drinks where liquid lies ahead (`rest_pose`).
struct Gait { speed: f32, pace: f32, steps: f32, heading: vec2f, travel: f32, graze: f32, rest: f32 }

// The way herd `seed` at `place` goes (lib/herd_way.wgsl `Roam`), from its home and its slot's numbers; its speed 0 where
// it has no dry home or stands outside the window.
fn roam_at(place: HerdPlace, seed: vec2i) -> Roam {
  let c = site_of(place);
  let home = herd_home(c, seed);
  let ways = roam_of(place.sq, place.slot);
  let sp = herds.map.x / herds.map.y;
  let at = vec2f(c - place.sq * i32(herds.map.y)) * sp + home.xy;
  return Roam(seed, at, window_square(place.sq), herds.map.x, ways.x, select(0.0, ways.y, home.z > 0.0), ways.z, max(ways.w, 0.0));
}

// The prey herd a hunter of draws `seed` at `place` follows on day `day`: of the herds of the table's row `row` in its square,
// one by its own draw (none: a way of speed 0).
fn prey_roam(place: HerdPlace, seed: vec2i, row: i32, day: i32) -> Roam {
  let s = slot_of(place.sq, row);
  let herds_n = i32(ceil(floor(max(s.counts.x, s.counts.y)) / max(s.sizes.z, 1.0)));
  var none: Roam;
  if (herds_n < 1) { return none; }
  let rank = min(i32(unit(bout_seed(seed, day), 98) * f32(herds_n)), herds_n - 1);
  return roam_at(HerdPlace(place.sq, row, rank), vec2i(i32(lowbias(place.sq, 60 + row) & 0x7fffffffu), rank));
}

// A member's place in its herd now (m from the herd's middle), how fast it moves there (m/s) and how far it has walked
// between places (m).
struct HeldPlace { at: vec2f, vel: vec2f, walked: f32 }
// The place member `m` of herd `h` takes in its `e`th hold.
fn place_in(h: Herd, m: Member, e: i32) -> vec2f {
  let s = bout_seed(m.seed, e);
  return m.own + (vec2f(unit(s, 53), unit(s, 54)) - 0.5) * 2.0 * SHUFFLE_REACH * h.spread;
}
// Member `m`'s place at `busy` seconds of its herd's busy clock, walking `speed` m/s: it holds each place for a time of its
// own draw and walks to the next at the hold's end.
fn member_place(h: Herd, m: Member, busy: f32, speed: f32) -> HeldPlace {
  let hold = mix(SHUFFLE_S.x, SHUFFLE_S.y, unit(m.seed, 51));
  let clock = busy / hold + unit(m.seed, 52);
  let e = i32(floor(clock));
  let a = place_in(h, m, e);
  let b = place_in(h, m, e + 1);
  let move_s = max(min(distance(a, b) / max(SHUFFLE_PACE * speed, 1e-3), 0.5 * hold), 1e-3);
  let x = clamp((fract(clock) * hold - hold + move_s) / move_s, 0.0, 1.0);
  let t = x * x * (3.0 - 2.0 * x);
  return HeldPlace(mix(a, b, t), (b - a) * 6.0 * x * (1.0 - x) / move_s, (f32(e) + t) * distance(a, b));
}

// Place `p` of a herd lined up along a shore whose liquid lies along `shore`, all on the land side of the line; and `q`
// (a rate of `p`) as the same turn moves it.
fn shore_line(p: vec2f, q: vec2f, shore: vec2f) -> vec2f {
  let across = vec2f(-shore.y, shore.x);
  return across * dot(q, across) * SHORE_LINE.x - shore * sign(dot(p, shore)) * dot(q, shore) * SHORE_LINE.y;
}

// Where member `m` (the `j`th) of herd `h` at `place` stands now, m down the draw: with its walk about its place (`foot`) and
// without it (`base`), and how it goes (`gait`); `ok` where it stands at all (its herd has a dry home).
struct Stand { ok: bool, foot: vec2f, base: vec2f, gait: Gait }
fn member_stands(place: HerdPlace, h: Herd, m: Member, j: i32) -> Stand {
  var st: Stand;
  let r = roam_at(place, h.seed);
  st.ok = r.speed > 0.0;
  if (!st.ok) { return st; }
  // It goes its herd's way the later the farther back in the herd it is, and later still where it straggles this bout.
  let now = bout_at(h.seed, roams.clock.x, roams.clock.y);
  let late = bout_seed(m.seed, now.n);
  let straggle = select(0.0, mix(STRAGGLE_LENGTHS.x, STRAGGLE_LENGTHS.y, unit(late, 56)), unit(late, 55) < STRAGGLE_SHARE);
  let behind = (FOLLOW_LENGTHS * f32(j) * (1.0 + FOLLOW_VARY * unit(m.seed, 50)) + straggle) * h.adult / r.speed;
  let seconds = roams.clock.y - behind;
  var way: Way;
  let feed = roam_of(place.sq, place.slot).w;
  if (feed < 0.0) {
    let n = bout_at(h.seed, roams.clock.x, seconds).n;
    let days = vec2i(floor(vec2f(f32(n - 1), f32(n)) / CYCLES_A_DAY));
    let row = i32(-feed) - 1;
    way = hunter_way(r, prey_roam(place, h.seed, row, days.x), prey_roam(place, h.seed, row, days.y), herds.time.y, roams.clock.x, seconds);
  } else {
    way = way_at(r, herds.time.y, roams.clock.x, seconds);
  }
  // Its own place in the herd, drawn in as the herd walks and lined up at a shore, the line back from the water.
  let own = member_place(h, m, f32(now.n) * BOUT_S + min(now.r, BOUT_S), r.speed);
  let keep = 1.0 - (1.0 - COLUMN_KEEP) * way.gather;
  let p = own.at * keep;
  let v = own.vel * keep - own.at * (1.0 - COLUMN_KEEP) * way.gather_v;
  let back = way.shore * SHORE_BACK * m.len;
  let lined = shore_line(p, p, way.shore);
  let placed = mix(p, lined, way.line) - back * way.line;
  let moving = mix(v, shore_line(p, v, way.shore), way.line) + (lined - p - back) * way.line_v;
  // A walker walks about its place while its herd grazes and rests, not as it walks nor at the water.
  let wander = wander_walk(m.seed, herds.time.z, MEMBER_REACH * m.len, STRIDE * m.len);
  let loose = select(0.0, (1.0 - way.gather) * (1.0 - way.line), m.walker);
  let sites = i32(herds.map.y);
  st.base = vec2f(place.sq * sites - herds.whole.xy) * (herds.map.x / herds.map.y) - herds.corner.xy + way.at + placed;
  st.foot = st.base + wander.at * loose;
  let vel = way.vel + moving + wander.heading * wander.speed * loose;
  let speed = length(vel);
  let steps = (way.along + own.walked) / (STRIDE * m.len) + wander.steps * loose;
  let sway = HEADING_SWAY * sin(WANDER_TAU * (roams.clock.y / mix(SWAY_S.x, SWAY_S.y, unit(m.seed, 57)) + unit(m.seed, 58)));
  let ahead = normalize(vel + FACING_PULL * m.len * way.facing);
  let heading = vec2f(cos(sway) * ahead.x - sin(sway) * ahead.y, sin(sway) * ahead.x + cos(sway) * ahead.y);
  st.gait = Gait(speed, speed / r.speed, steps, heading, way.travel, way.graze, way.rest);
  return st;
}
