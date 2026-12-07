// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl herd_poses.wgsl herd_walks.wgsl
// The animals over the live map (web/src/creatures.ts): the live layer's things drawn over the slow layer's picture at every
// frame (web/src/live-pass.ts), each in a quad of its own placed by its vertex stage, at the place and in the pose its motion key
// gives it at the page's real time (web/src/walk-keys.ts: p = p0 + v (t - t0), held between `t0` and `t1`), and drawn by its sprite,
// shade and shadow (`animal_seen`, `hit_over`). An animal stands among the trees as the cover would draw it among its marks: the
// picture's trees whose foot lies as far south as its own or farther hide it by their cover (lib/trees_read.wgsl), the shadows it
// casts merge with the deepest the plants cast there, and it covers the ground as the cover does. Colours are the screen's
// shares, 0..1, premultiplied.
// The instances, in turn:
//  - the bodies the key texture holds, a row each (one drawn by a kill's scene is left to it);
//  - the scenes of the kills (web/src/kills.ts): two instances for each kill, its prey's and its hunter's, each from its row of the
//    key texture over the gap's moments (`kill_times`): the prey is drawn here from the start of the gap to the moment it is taken,
//    the hunter for the whole gap (it stands near its prey from the start of the gap, so nothing jumps inside it).

// The keys a row of the key texture holds, and the texels a key takes (web/src/walk-keys.ts `KEYS_ACROSS`, walk-types.ts `KEY_TEXELS`).
const KEYS_ACROSS = 64;
const KEY_TEXELS = 3;
@group(0) @binding(39) var keys: texture_2d<f32>;

// A motion key (web/src/walk-types.ts `MotionKey`): the body is at p0 (m from the map's corner) at `t0`, goes at `v` (m/s) until
// `t1` and stands there; its heading (radians, 0 east, π/2 south), its gait's phase at `t0` (strides), the metres of a stride, its
// animal, its length, how much it shows, its pose (`Pose`) and whether a kill's scene draws it.
struct Key { p0: vec2f, v: vec2f, t0: f32, t1: f32, heading: f32, phase0: f32, stride: f32, len: f32, alpha: f32, ent: i32, pose: i32, scene: bool }
// The code of a key's animal, pose and scene flag (web/src/walk-keys.ts): `animal * 16 + scene * 8 + pose`.
const ANIMAL_CODE = 16;
const SCENE_CODE = 8;
fn key_at(row: u32) -> Key {
  let x = i32(row % u32(KEYS_ACROSS)) * KEY_TEXELS;
  let y = i32(row / u32(KEYS_ACROSS));
  let a = textureLoad(keys, vec2i(x, y), 0);
  let b = textureLoad(keys, vec2i(x + 1, y), 0);
  let c = textureLoad(keys, vec2i(x + 2, y), 0);
  let code = i32(c.w + 0.5);
  return Key(a.xy, a.zw, b.x, b.y, b.z, b.w, c.x, c.y, c.z, code / ANIMAL_CODE, code % SCENE_CODE, ((code / SCENE_CODE) & 1) == 1);
}

// Where a key puts its body now (herds.time.y, s from the keys' epoch): its foot, m down the draw, its heading (unit vector east,
// south) and the strides it has taken.
struct Stand { foot: vec2f, heading: vec2f, steps: f32 }
fn key_stand(k: Key) -> Stand {
  let s = clamp(herds.time.y, k.t0, k.t1) - k.t0;
  let at = k.p0 + k.v * s;
  return Stand(at - vec2f(herds.whole.xy) * (herds.map.x / herds.map.y) - herds.corner.xy, vec2f(cos(k.heading), sin(k.heading)), k.phase0 + length(k.v) * s / max(k.stride, 1e-6));
}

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

// The ground under the place `foot` (m down the draw).
fn ground_under(foot: vec2f) -> Tiled { return tile_at(world_of(foot)); }

// The animal `ent` at `foot` drawn `len` long, in cell `cell`, `shown` of it.
fn animal_quad(i: u32, foot: vec2f, ent: i32, len: f32, cell: Cell, shown: f32) -> Walking {
  return walking_quad(i, foot, len, vec3f(f32(ent), f32(cell.k), select(0.0, 1.0, cell.mirror)), ground_under(foot), shown);
}

// The body of row `n` of the key texture, where its key puts it, in the pose its key gives it.
fn member_vs(i: u32, n: u32) -> Walking {
  let k = key_at(n);
  let single = on_its_own(k.len, herds.corner.w);
  if (k.scene || k.alpha <= 0.0 || single <= 0.0 || k.ent < 0 || k.ent >= ANIMALS_N || herds.time.w < 0.5) { return walking_none(); }
  let st = key_stand(k);
  return animal_quad(i, st.foot, k.ent, k.len, pose_cell(k.ent, k.pose, st.steps, st.heading), k.alpha * single);
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking {
  if (n < kills.head.y) { return member_vs(i, n); }
  return kill_scene(i, n - kills.head.y);
}

// A body of a scene as the key texture holds it: where it stands now (m down the draw), in what cell, and how much of it shows;
// `ok` where it stands at all.
struct Placed { ok: bool, ent: i32, len: f32, live: vec2f, cell: Cell, single: f32 }
fn placed_of(row: u32) -> Placed {
  var p: Placed;
  p.ok = false;
  let k = key_at(row);
  p.single = on_its_own(k.len, herds.corner.w);
  if (p.single <= 0.0 || k.ent < 0 || k.ent >= ANIMALS_N || herds.time.w < 0.5) { return p; }
  let st = key_stand(k);
  p.ent = k.ent;
  p.len = k.len;
  p.live = st.foot;
  p.cell = pose_cell(k.ent, k.pose, st.steps, st.heading);
  p.ok = true;
  return p;
}

// The cell of a body of a scene on its way at `pace` (its walk's frames from `SCENE_WALKS_FROM` on, heading `heading`; one with no
// walk baked stands, turned the way it goes), else `rest`.
const SCENE_WALKS_FROM = 0.35;
fn scene_cell(ent: i32, pace: f32, steps: f32, heading: vec2f, rest: Cell) -> Cell {
  if (pace < SCENE_WALKS_FROM) { return rest; }
  return pose_cell(ent, POSE_WALK, steps, heading);
}

// A scene's animal at `foot` (m down the draw), in cell `cell`.
fn scene_quad(i: u32, foot: vec2f, p: Placed, cell: Cell) -> Walking { return animal_quad(i, foot, p.ent, p.len, cell, p.single); }

// The scene of the kill whose two animals are instances `2 k` (its prey) and `2 k + 1` (its hunter). Both stand as their keys have
// them until the scene's moments (`kill_times`); then, along the way the prey runs (a direction of its own draw):
//  - the hunter walks in from `KILL_START_LENGTHS` of its lengths behind the prey (on the side the prey runs from) to `KILL_CLOSE` of its lengths behind it;
//  - the prey runs `KILL_RUN_LENGTHS` of its lengths away, the hunter at its heels, and is taken (it is drawn no more);
//  - the hunter stands where the prey fell, eating (the pose its animal puts its head down in, else standing), until the gap ends.
// The prey stands as its key has it until it runs; the hunter stands `KILL_START_LENGTHS` behind it from the start of the gap.
// What begins and ends each way is eased as a walker's is (`walk_along`). At the next frame the normal fade takes the hunter to its place.
const KILL_RUN_LENGTHS = 5.0;
// How far behind the prey the hunter starts its walk in, in its own lengths.
const KILL_START_LENGTHS = 6.0;
const KILL_CLOSE = 3.0;
const KILL_CONTACT = 0.6;
// The strides of a body that goes `d` m, of its length `len`: a stride is `STRIDE` of a length (web/src/walk-group.ts `STRIDE_LENGTHS`).
const STRIDE = 0.9;
fn kill_scene(i: u32, n: u32) -> Walking {
  let k = n / 2u;
  if (k >= kills.head.x) { return walking_none(); }
  let rec = kills.items[k];
  let prey = placed_of(rec.x);
  let hunter = placed_of(rec.y);
  if (!prey.ok || !hunter.ok) { return walking_none(); }
  let seed = vec2i(i32(rec.z), 17);
  let t = kill_times(seed);
  let u = herds.time.x;
  let angle = WANDER_TAU * unit(seed, 56);
  let away = vec2f(cos(angle), sin(angle));
  let flight = prey.live + away * KILL_RUN_LENGTHS * prey.len;
  let lh = hunter.len;
  if (n % 2u == 0u) {
    // The prey stands as its key has it until it runs, then runs from where it stands.
    if (u >= t.taken) { return walking_none(); }
    if (u <= t.run) { return scene_quad(i, prey.live, prey, prey.cell); }
    let along = walk_along((u - t.run) / (t.taken - t.run));
    let steps = unit(seed, 18) + along.x * length(flight - prey.live) / (STRIDE * prey.len);
    return scene_quad(i, mix(prey.live, flight, along.x), prey, scene_cell(prey.ent, along.y, steps, away, prey.cell));
  }
  var foot: vec2f;
  var pace = 1.0;
  var steps = unit(seed, 19);
  var heading = away;
  var cell = hunter.cell;
  let begin = prey.live - away * KILL_START_LENGTHS * lh;
  if (u <= t.start) {
    // It stands where it will start its walk in.
    foot = begin;
  } else if (u < t.run) {
    // It walks in from `KILL_START_LENGTHS` of its lengths behind the prey (the way from its group's place is not drawn), to the prey's heels.
    let close = prey.live - away * KILL_CLOSE * lh;
    let along = walk_along((u - t.start) / (t.run - t.start));
    foot = mix(begin, close, along.x);
    heading = normalize(close - begin + vec2f(1e-6));
    steps += along.x * length(close - begin) / (STRIDE * lh);
    pace = along.y;
    cell = scene_cell(hunter.ent, pace, steps, heading, hunter.cell);
  } else if (u < t.taken) {
    // It runs the prey down: at its heels, closer as it tires.
    let along = walk_along((u - t.run) / (t.taken - t.run));
    foot = mix(prey.live, flight, along.x) - away * mix(KILL_CLOSE, KILL_CONTACT, along.x) * lh;
    steps += along.x * KILL_RUN_LENGTHS * prey.len / (STRIDE * lh);
    cell = scene_cell(hunter.ent, max(along.y, 0.6), steps, heading, hunter.cell);
  } else {
    // It stays where the prey fell, eating.
    foot = flight - away * KILL_CONTACT * lh;
    cell = pose_cell(hunter.ent, POSE_HEAD_DOWN, 0.0, away);
  }
  return scene_quad(i, foot, hunter, cell);
}

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  let seen = animal_seen(p - v.foot.xy, v.foot.z, herds.corner.w, i32(v.cell.x), Cell(i32(v.cell.y), v.cell.z > 0.5));
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  return hit_over(AnimalHit(v.foot.y, seen.rgb, seen.a * v.light.w, seen.shade * v.light.w, v.light.rgb), p, v.px);
}
