// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_way.wgsl herd_marks.wgsl herd_walks.wgsl
// The animals over the live map (web/src/creatures.ts): the live layer's things drawn over the slow layer's picture at every
// frame (web/src/live-pass.ts), each in a quad of its own placed by its vertex stage, at the place and in the pose the page's
// clocks give it (lib/herd_marks.wgsl), and drawn by its sprite, shade and shadow (`animal_seen`, `hit_over`). An animal
// stands among the trees as the cover would draw it among its marks: the picture's trees whose foot lies as far south as its
// own or farther hide it by their cover (lib/trees_read.wgsl), the shadows it casts merge with the deepest the plants cast
// there, and it covers the ground as the cover does. Colours are the screen's shares, 0..1, premultiplied.
// The instances, in turn:
//  - the members of the herds the draw lists (web/src/creatures.ts, `Roams`), herd after herd from the north, each where its
//    herd's way and its own walk put it (`member_stands`);
//  - the members that walk over a cell's edge in the gap between two frames of the world (web/src/herds.ts `windowOf`): at the
//    ends of its walk a walker stands where the members' instances draw it (`member_alive`, `walking_now`: it is drawn by one or
//    the other, never both), so nothing jumps where one hands it to the other;
//  - the scenes of the kills (web/src/kills.ts): two instances for each kill, its prey's and its hunter's, each from its place
//    in the herd (`placed_of`) over the gap's moments (`kill_times`), handed back in the same way: the prey is drawn here from the
//    moment it runs to the moment it is taken, the hunter for the whole gap (it stands near its prey from the start of the gap,
//    so nothing jumps inside it).

// The walkers the list holds at most (web/src/herds.ts `WALKERS_MOST`), a word each, and the bits of a word that tell its
// square of the window, its slot and whether it came or went (`windowOf`).
const WALKERS_MOST = 4096;
const WALKER_SQUARE_BITS = 5;
const WALKER_SLOT_BITS = 3;
struct Walkers { words: array<vec4u, 1024> }
@group(0) @binding(4) var<uniform> walkers: Walkers;
// A walker over an edge, and an animal of a kill's scene, shows its walk's frames from this share of its steady pace.
const STRIDING_FROM = 0.35;

// What the vertex stage found of an animal, the same over its quad: where its foot is (m down the draw: x, y; its length, z),
// the animal's cell (the animal, the cell, 1 where mirrored), and the light on it (the ground's, then how much of it shows).
struct Walking {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) foot: vec3f,
  @location(2) @interpolate(flat) cell: vec3f,
  @location(3) @interpolate(flat) light: vec4f,
}

// The animal no quad is drawn for: outside the clip.
fn walking_none() -> Walking {
  var v: Walking;
  v.pos = vec4f(0.0, 0.0, 2.0, 1.0);
  return v;
}

// The quad of an animal, from its foot's place (m down the draw: x, y), its length, its cell (the animal, the cell, 1 where
// mirrored), the ground it stands on and how much of it shows: the square its sprite and shadow reach, from its foot's pixel.
fn walking_quad(i: u32, foot: vec2f, len: f32, cell: vec3f, ground: Tiled, shown: f32) -> Walking {
  let wet = dry_of(ground) * shown * herds.map.w;
  let reach = SHADOW_REACH * len / herds.corner.z;
  let at = draw.rect.xy + foot / herds.corner.z;
  let px = clamp(at + (vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0) * reach, draw.rect.xy, draw.rect.xy + draw.rect.zw);
  var v: Walking;
  v.pos = vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0);
  v.px = px;
  v.foot = vec3f(foot, len);
  v.cell = cell;
  v.light = vec4f(light_on(ground.slope), wet);
  return v;
}

// The ground at `foot`, m down the draw.
fn ground_under(foot: vec2f) -> Tiled { return tile_at(vec2f(herds.whole.xy) * (herds.map.x / herds.map.y) + herds.corner.xy + foot); }

// The animal of cell `cell` at `foot` drawn `len` long, `shown` of it.
fn animal_quad(i: u32, foot: vec2f, m: Member, cell: Cell, shown: f32) -> Walking {
  return walking_quad(i, foot, m.len, vec3f(f32(m.ent), f32(cell.k), select(0.0, 1.0, cell.mirror)), ground_under(foot), shown);
}

// The herd listed that instance `n` of the members falls in: the last whose first instance is not past it.
fn herd_listed(n: u32) -> u32 {
  var lo = 0u;
  var hi = roams.head.x;
  while (hi - lo > 1u) {
    let mid = (lo + hi) / 2u;
    if (roams.starts[mid / 4u][mid % 4u] <= n) { lo = mid; } else { hi = mid; }
  }
  return lo;
}

// Member instance `n` of the herds listed, where its herd's way and its own walk put it, in the pose its gait gives it.
fn member_vs(i: u32, n: u32) -> Walking {
  let k = herd_listed(n);
  let word = roams.refs[k / 4u][k % 4u];
  let square = i32(word & 31u);
  let place = HerdPlace(herds.window.xy + vec2i(square % WINDOW, square / WINDOW), i32((word >> 5u) & 7u), i32(word >> 8u));
  let h = herd_of(place);
  let j = i32(n - roams.starts[k / 4u][k % 4u]);
  let single = on_its_own(h.adult, herds.corner.w);
  if (j >= h.count || single <= 0.0 || herds.time.w < 0.5) { return walking_none(); }
  let rank = h.first + j;
  let walk = walk_of(h.s, rank, vec2i(h.sm, rank));
  // (A member on its way over an edge, and a hunter in the scene of a kill, are drawn by their own instances.)
  if (walking_now(walk, herds.time.x)) { return walking_none(); }
  let hunt = hunter_kill(h.s, rank);
  if (hunt >= 0 && hunt < i32(kills.head.y)) { return walking_none(); }
  var alive = member_alive(h.s.counts.x, h.s.counts.y, rank, herds.time.x, vec2i(h.sm, rank), walk);
  let killed = prey_killed(h.s, rank);
  if (killed) { alive = select(0.0, 1.0, herds.time.x <= kill_times(vec2i(h.sm, rank)).run); }
  if (alive <= 0.0) { return walking_none(); }
  let m = member_of(h, j, alive, killed && prey_young(h.s, rank));
  if (m.ent < 0) { return walking_none(); }
  let st = member_stands(place, h, m, j);
  if (!st.ok) { return walking_none(); }
  return animal_quad(i, st.foot, m, member_cell(m, st.gait), alive * single);
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking {
  if (n < roams.head.y) { return member_vs(i, n); }
  let w = n - roams.head.y;
  if (w >= kills.head.x) { return kill_scene(i, w - kills.head.x); }
  let word = walkers.words[w / 4u][w % 4u];
  let square = i32(word & ((1u << u32(WALKER_SQUARE_BITS)) - 1u));
  let slot = i32((word >> u32(WALKER_SQUARE_BITS)) & ((1u << u32(WALKER_SLOT_BITS)) - 1u));
  let went = ((word >> u32(WALKER_SQUARE_BITS + WALKER_SLOT_BITS)) & 1u) == 1u;
  let k = i32(word >> u32(WALKER_SQUARE_BITS + WALKER_SLOT_BITS + 1));
  let sq = herds.window.xy + vec2i(square % WINDOW, square / WINDOW);
  let s = slot_of(sq, slot);
  let rank = i32(floor(select(s.counts.x, s.counts.y, went))) + k;
  let place = HerdPlace(sq, slot, rank / max(i32(s.sizes.z), 1));
  let h = herd_of(place);
  let single = on_its_own(h.adult, herds.corner.w);
  if (h.count < 1 || single <= 0.0 || herds.time.w < 0.5) { return walking_none(); }
  let walk = walk_of(h.s, rank, vec2i(h.sm, rank));
  if (!walking_now(walk, herds.time.x)) { return walking_none(); }
  let m = member_of(h, rank - h.first, 1.0, false);
  if (m.ent < 0) { return walking_none(); }
  let st = member_stands(place, h, m, rank - h.first);
  if (!st.ok) { return walking_none(); }
  // Where it stands, as its herd's way and its own walk put it, or the nearest point of the edge it walks by; and on its way
  // between the two, how far along it is (eased at the ends of its walk).
  let edge = edge_point(walk.edge, st.foot + herds.corner.xy, herds.whole.xy) - herds.corner.xy;
  let along = walk_along((herds.time.x - walk.start) / (walk.end - walk.start));
  let foot = mix(select(edge, st.foot, went), select(st.foot, edge, went), along.x);
  // The way it heads and its steps: while it speeds up and slows down at the ends it goes as its herd's way goes.
  var gait = st.gait;
  if (along.y >= STRIDING_FROM) {
    gait.heading = normalize(select(st.foot - edge, edge - st.foot, went) + vec2f(1e-6));
    gait.steps = unit(m.seed, 18) + along.x * length(st.foot - edge) / (STRIDE * m.len);
    gait.speed = WALK_SHOWN * m.len;
  }
  return animal_quad(i, foot, m, member_cell(m, gait), single);
}

// A member of a herd as a scene finds it: the member, how it goes, where its place in the herd is (`base`) and where it stands
// now with its walk about it (`live`), both m down the draw, and how much of it shows; `ok` where it stands at all (its herd
// has a dry home and its animal is baked).
struct Placed { ok: bool, m: Member, gait: Gait, base: vec2f, live: vec2f, single: f32 }
fn placed_of(sq: vec2i, slot: i32, rank: i32, young: bool) -> Placed {
  var p: Placed;
  p.ok = false;
  let place = HerdPlace(sq, slot, rank / max(i32(slot_of(sq, slot).sizes.z), 1));
  let h = herd_of(place);
  p.single = on_its_own(h.adult, herds.corner.w);
  if (h.count < 1 || p.single <= 0.0 || herds.time.w < 0.5) { return p; }
  p.m = member_of(h, rank - h.first, 1.0, young);
  if (p.m.ent < 0) { return p; }
  let st = member_stands(place, h, p.m, rank - h.first);
  p.gait = st.gait;
  p.base = st.base;
  p.live = st.foot;
  p.ok = st.ok;
  return p;
}

// The cell of a member of a scene on its way at `pace` (its walk's frames from `STRIDING_FROM` on, heading `heading`; one with
// no walk baked stands, turned the way it goes), else `rest`.
fn scene_cell(m: Member, pace: f32, steps: f32, heading: vec2f, rest: Cell) -> Cell {
  if (pace < STRIDING_FROM) { return rest; }
  var pose = 0;
  if (m.walker) { pose = select(1, 2, animal_graze(m.ent)) + i32(floor(fract(steps) * f32(animal_walk(m.ent)))) % animal_walk(m.ent); }
  return cell_of(m.ent, pose, heading);
}

// A scene's animal at `foot` (m down the draw), in cell `cell`.
fn scene_quad(i: u32, foot: vec2f, p: Placed, cell: Cell) -> Walking { return animal_quad(i, foot, p.m, cell, p.single); }

// The scene of the kill whose two animals are instances `2 k` (its prey) and `2 k + 1` (its hunter). Both stand as the per-pixel draw
// has them until the scene's moments (`kill_times`); then, along the way the prey runs (a direction of its own draw):
//  - the hunter walks in from `KILL_START_LENGTHS` of its lengths behind the prey (on the side the prey runs from) to `KILL_CLOSE` of its lengths behind it;
//  - the prey runs `KILL_RUN_LENGTHS` of its lengths away, the hunter at its heels, and is taken (it is drawn no more);
//  - the hunter stands where the prey fell, eating (the grazing pose where its animal has one, else standing), until the gap ends.
// The prey stands as the per-pixel draw has it until it runs; the hunter stands `KILL_START_LENGTHS` behind it from the start of the
// gap. What begins and ends each way is eased as a walker's is (`walk_along`). At the next frame the normal fade takes the hunter to its place.
const KILL_RUN_LENGTHS = 5.0;
// How far behind the prey the hunter starts its walk in, in its own lengths.
const KILL_START_LENGTHS = 6.0;
const KILL_CLOSE = 3.0;
const KILL_CONTACT = 0.6;
fn kill_scene(i: u32, n: u32) -> Walking {
  let k = i32(n / 2u);
  if (k >= i32(kills.head.y)) { return walking_none(); }
  let rec = kills.items[k];
  let square = i32(rec.x & 31u);
  let sq = herds.window.xy + vec2i(square % WINDOW, square / WINDOW);
  let prey = placed_of(sq, i32((rec.x >> 5u) & 7u), i32(rec.y), rec.w == 1u);
  let hunter = placed_of(sq, i32((rec.x >> 8u) & 7u), i32(rec.z), false);
  if (!prey.ok || !hunter.ok) { return walking_none(); }
  let t = kill_times(prey.m.seed);
  let u = herds.time.x;
  let angle = WANDER_TAU * unit(prey.m.seed, 56);
  let away = vec2f(cos(angle), sin(angle));
  let flight = prey.base + away * KILL_RUN_LENGTHS * prey.m.len;
  let lh = hunter.m.len;
  if (n % 2u == 0u) {
    // The prey runs, from where it stands.
    if (u <= t.run || u >= t.taken) { return walking_none(); }
    let along = walk_along((u - t.run) / (t.taken - t.run));
    let steps = unit(prey.m.seed, 18) + along.x * length(flight - prey.live) / (STRIDE * prey.m.len);
    let cell = scene_cell(prey.m, along.y, steps, away, member_cell(prey.m, prey.gait));
    return scene_quad(i, mix(prey.live, flight, along.x), prey, cell);
  }
  let rest = member_cell(hunter.m, hunter.gait);
  var foot: vec2f;
  var pace = 1.0;
  var steps = unit(hunter.m.seed, 18);
  var heading = away;
  var cell = rest;
  let begin = prey.live - away * KILL_START_LENGTHS * lh;
  if (u <= t.start) {
    // It stands where it will start its walk in.
    foot = begin;
  } else if (u < t.run) {
    // It walks in from `KILL_START_LENGTHS` of its lengths behind the prey (the way from its herd's place is not drawn), to the prey's heels.
    let close = prey.live - away * KILL_CLOSE * lh;
    let along = walk_along((u - t.start) / (t.run - t.start));
    foot = mix(begin, close, along.x);
    heading = normalize(close - begin + vec2f(1e-6));
    steps += along.x * length(close - begin) / (STRIDE * lh);
    pace = along.y;
    cell = scene_cell(hunter.m, pace, steps, heading, rest);
  } else if (u < t.taken) {
    // It runs the prey down: at its heels, closer as it tires.
    let along = walk_along((u - t.run) / (t.taken - t.run));
    foot = mix(prey.live, flight, along.x) - away * mix(KILL_CLOSE, KILL_CONTACT, along.x) * lh;
    steps += along.x * KILL_RUN_LENGTHS * prey.m.len / (STRIDE * lh);
    cell = scene_cell(hunter.m, max(along.y, 0.6), steps, heading, rest);
  } else {
    // It stays where the prey fell, eating.
    foot = flight - away * KILL_CONTACT * lh;
    cell = cell_of(hunter.m.ent, select(0, 1, animal_graze(hunter.m.ent)), away);
  }
  return scene_quad(i, foot, hunter, cell);
}

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  let seen = animal_seen(p - v.foot.xy, v.foot.z, herds.corner.w, i32(v.cell.x), Cell(i32(v.cell.y), v.cell.z > 0.5));
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  return hit_over(AnimalHit(v.foot.y, seen.rgb, seen.a * v.light.w, seen.shade * v.light.w, v.light.rgb), p, v.px);
}
