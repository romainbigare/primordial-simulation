// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl
// The animals that walk over a cell's edge in the gap between two frames of the world (web/src/creatures.ts, web/src/herds.ts
// `windowOf`), over the live map, each in a quad of its own: where the per-pixel draw (animals.wgsl) looks at the herds a pixel
// is near, a walker leaves its herd's site cell, so it is placed by its vertex stage and drawn by the same sprite, shade and
// shadow (lib/herd_marks.wgsl `animal_seen`, `hits_over`), hidden by the same trees. A walker is a member of the table's slot,
// found by its word of the list: at the ends of its walk it stands where the per-pixel draw draws it (`member_alive`,
// `walking_now`: it is drawn by one or the other, never both), so nothing jumps where one hands it to the other. The same
// pass draws the scenes of the kills (web/src/kills.ts): after the walkers, two instances for each kill, its prey's and its
// hunter's, each from its place in the herd (`placed_of`) over the gap's moments (`kill_times`), and handed back to the
// per-pixel draw in the same way: the prey is drawn here from the moment it runs to the moment it is taken, the hunter from
// the moment it leaves its place to the moment it is home.

// The walkers the list holds at most (web/src/herds.ts `WALKERS_MOST`), a word each, and the bits of a word that tell its
// square of the window, its slot and whether it came or went (`windowOf`).
const WALKERS_MOST = 4096;
const WALKER_SQUARE_BITS = 5;
const WALKER_SLOT_BITS = 3;
struct Walkers { words: array<vec4u, 1024> }
@group(0) @binding(4) var<uniform> walkers: Walkers;

// What the vertex stage found of a walker, the same over its quad: where its foot is (m down the draw: x, y; its length, z),
// the animal's cell (the animal, the cell, 1 where mirrored), and the light on it (the ground's, then how much of it shows).
struct Walking {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) foot: vec3f,
  @location(2) @interpolate(flat) cell: vec3f,
  @location(3) @interpolate(flat) light: vec4f,
}

// The walker no quad is drawn for: outside the clip.
fn walking_none() -> Walking {
  var v: Walking;
  v.pos = vec4f(0.0, 0.0, 2.0, 1.0);
  return v;
}

// The quad of a walker or of a scene's animal, from its foot's place (m down the draw: x, y), its length, its cell (the animal, the
// cell, 1 where mirrored), the ground it stands on and how much of it shows: the square its sprite and shadow reach, from its
// foot's pixel.
fn walking_quad(i: u32, foot: vec2f, len: f32, cell: vec3f, ground: Tiled, single: f32) -> Walking {
  let wet = dry_of(ground) * single * herds.map.w;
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

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking {
  if (n >= kills.head.x) { return kill_scene(i, n - kills.head.x); }
  let word = walkers.words[n / 4u][n % 4u];
  let square = i32(word & ((1u << u32(WALKER_SQUARE_BITS)) - 1u));
  let slot = i32((word >> u32(WALKER_SQUARE_BITS)) & ((1u << u32(WALKER_SLOT_BITS)) - 1u));
  let went = ((word >> u32(WALKER_SQUARE_BITS + WALKER_SLOT_BITS)) & 1u) == 1u;
  let k = i32(word >> u32(WALKER_SQUARE_BITS + WALKER_SLOT_BITS + 1));
  let sq = herds.window.xy + vec2i(square % WINDOW, square / WINDOW);
  let s = slot_of(sq, slot);
  let rank = i32(floor(select(s.counts.x, s.counts.y, went))) + k;
  let place = HerdPlace(sq, slot, rank / max(i32(s.sizes.z), 1));
  let h = herd_of(place);
  let e = herds.corner.w;
  let single = on_its_own(h.adult, e);
  if (h.count < 1 || single <= 0.0 || herds.time.w < 0.5) { return walking_none(); }
  let walk = walk_of(h.s, rank, vec2i(h.sm, rank));
  if (!walking_now(walk, herds.time.x)) { return walking_none(); }
  let c = site_of(place);
  let home = herd_home(c, h.seed);
  let m = member_of(h, rank - h.first, 1.0, false);
  if (home.z <= 0.0 || m.ent < 0) { return walking_none(); }
  let sp = herds.map.x / herds.map.y;
  // Where it stands, m from its site cell's corner: where its herd's drift and its own walk put it, or the nearest point
  // of the edge it walks by; and on its way between the two, how far along it is (eased at the ends of its walk).
  let wander = member_walk(m);
  let own = home.xy + wander_drift(h.seed, herds.time.y) * SITE_DRIFT * sp + m.own;
  let stands = own + select(vec2f(0.0), wander.at, m.walker);
  let edge = edge_point(walk.edge, own, c);
  let along = walk_along((herds.time.x - walk.start) / (walk.end - walk.start));
  let where_ = mix(select(edge, stands, went), select(stands, edge, went), along.x);
  // The way it heads and its steps: while it speeds up and slows down at the ends it goes as the walk of its place goes.
  let heading = normalize(select(stands - edge, edge - stands, went) + vec2f(1e-6));
  let steps = unit(m.seed, 18) + along.x * length(stands - edge) / (STRIDE * m.len);
  var gait = gait_of(wander);
  if (along.y >= WALKS_FROM) { gait = Gait(along.y, steps, heading); }
  let cell = member_cell(m, gait);
  let ground = tile_at(vec2f(c) * sp + where_);
  let foot = vec2f(c - herds.whole.xy) * sp - herds.corner.xy + where_;
  return walking_quad(i, foot, m.len, vec3f(f32(m.ent), f32(cell.k), select(0.0, 1.0, cell.mirror)), ground, single);
}

// A member of a herd as a scene finds it: the member, its walk, where its place in the herd is (`base`) and where it stands now with its
// walk about it (`live`), both m down the draw, and how much of it shows; `ok` where it stands at all (its herd has a dry home and its
// animal is baked).
struct Placed { ok: bool, m: Member, wander: WanderWalk, base: vec2f, live: vec2f, single: f32 }
fn placed_of(sq: vec2i, slot: i32, rank: i32, young: bool) -> Placed {
  var p: Placed;
  p.ok = false;
  let place = HerdPlace(sq, slot, rank / max(i32(slot_of(sq, slot).sizes.z), 1));
  let h = herd_of(place);
  p.single = on_its_own(h.adult, herds.corner.w);
  if (h.count < 1 || p.single <= 0.0 || herds.time.w < 0.5) { return p; }
  let c = site_of(place);
  let home = herd_home(c, h.seed);
  p.m = member_of(h, rank - h.first, 1.0, young);
  if (home.z <= 0.0 || p.m.ent < 0) { return p; }
  let sp = herds.map.x / herds.map.y;
  p.wander = member_walk(p.m);
  p.base = vec2f(c - herds.whole.xy) * sp - herds.corner.xy + home.xy + wander_drift(h.seed, herds.time.y) * SITE_DRIFT * sp + p.m.own;
  p.live = p.base + select(vec2f(0.0), p.wander.at, p.m.walker);
  p.ok = true;
  return p;
}

// The cell of a member of a scene on its way at `pace` (its walk's frames from `WALKS_FROM` on, heading `heading`; one with no walk
// baked stands, turned the way it goes), else `rest`.
fn scene_cell(m: Member, pace: f32, steps: f32, heading: vec2f, rest: Cell) -> Cell {
  if (pace < WALKS_FROM) { return rest; }
  var pose = 0;
  if (m.walker) { pose = select(1, 2, animal_graze(m.ent)) + i32(floor(fract(steps) * f32(animal_walk(m.ent)))) % animal_walk(m.ent); }
  return cell_of(m.ent, pose, heading);
}

// A scene's animal at `foot` (m down the draw), in cell `cell`.
fn scene_quad(i: u32, foot: vec2f, p: Placed, cell: Cell) -> Walking {
  let ground = tile_at(vec2f(herds.whole.xy) * (herds.map.x / herds.map.y) + herds.corner.xy + foot);
  return walking_quad(i, foot, p.m.len, vec3f(f32(p.m.ent), f32(cell.k), select(0.0, 1.0, cell.mirror)), ground, p.single);
}

// The scene of the kill whose two animals are instances `2 k` (its prey) and `2 k + 1` (its hunter). Both stand as the per-pixel draw
// has them until the scene's moments (`kill_times`); then, along the way the prey runs (a direction of its own draw):
//  - the hunter walks in from `KILL_START_LENGTHS` of its lengths behind the prey (on the side the prey runs from) to `KILL_CLOSE` of its lengths behind it;
//  - the prey runs `KILL_RUN_LENGTHS` of its lengths away, the hunter at its heels, and is taken (it is drawn no more);
//  - the hunter stands where it fell, eating (the grazing pose where its animal has one, else standing), then walks back to its place.
// What begins and ends each way is eased as a walker's is (`walk_along`), and each starts from the place the per-pixel draw has the
// animal at, so nothing jumps.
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
    let cell = scene_cell(prey.m, along.y, steps, away, member_cell(prey.m, gait_of(prey.wander)));
    return scene_quad(i, mix(prey.live, flight, along.x), prey, cell);
  }
  if (u <= t.start || u >= t.home) { return walking_none(); }
  let rest = member_cell(hunter.m, gait_of(hunter.wander));
  var foot: vec2f;
  var pace = 1.0;
  var steps = unit(hunter.m.seed, 18);
  var heading = away;
  var cell = rest;
  if (u < t.run) {
    // It walks in from `KILL_START_LENGTHS` of its lengths behind the prey (the way from its herd's place is not drawn), to the prey's heels.
    let begin = prey.live - away * KILL_START_LENGTHS * lh;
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
  } else if (u < t.eaten) {
    // It stands where the prey fell, eating.
    foot = flight - away * KILL_CONTACT * lh;
    cell = cell_of(hunter.m.ent, select(0, 1, animal_graze(hunter.m.ent)), away);
  } else {
    // It goes back to its place.
    let fell = flight - away * KILL_CONTACT * lh;
    let along = walk_along((u - t.eaten) / (t.home - t.eaten));
    foot = mix(fell, hunter.live, along.x);
    heading = normalize(hunter.live - fell + vec2f(1e-6));
    steps += along.x * length(hunter.live - fell) / (STRIDE * lh);
    cell = scene_cell(hunter.m, along.y, steps, heading, rest);
  }
  return scene_quad(i, foot, hunter, cell);
}

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  let seen = animal_seen(p - v.foot.xy, v.foot.z, herds.corner.w, i32(v.cell.x), Cell(i32(v.cell.y), v.cell.z > 0.5));
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  hits_n = 1;
  hits[0] = AnimalHit(v.foot.y, seen.rgb, seen.a * v.light.w, seen.shade * v.light.w, v.light.rgb);
  return hits_over(p, v.px);
}
