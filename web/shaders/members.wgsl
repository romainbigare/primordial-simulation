// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl herd_poses.wgsl body_marks.wgsl rows.wgsl live_time.wgsl
// The bodies over the live map (web/src/sprite-layer.ts): the live layer's things drawn over the slow layer's picture at every
// frame (web/src/live-pass.ts), each in a quad of its own placed by its vertex stage, at the place and in the pose its key gives
// it at the page's real time (web/src/sprite-keys.ts: p = p0 + v (t - t0), held between `t0` and `t1`), and drawn by its sprite,
// shade and shadow (`animal_seen`, `hit_over`). The bodies are the living (the groups' members and the kills' scenes) and the dead
// that edits killed (a key with a cause of death: lib/body_marks.wgsl), one path for all. A body stands among the trees as the cover
// would draw it among its marks: the picture's trees whose foot lies as far south as its own or farther hide it by their cover
// (lib/trees_read.wgsl), the shadows it casts merge with the deepest the plants cast there, and it covers the ground as the cover
// does. Colours are the screen's shares, 0..1, premultiplied.
// The instances are the rows of the live row table (web/src/live-rows.ts), one body each.

// The live row table: `KEY_TEXELS` texels a key (lib/rows.wgsl).
@group(0) @binding(39) var keys: texture_2d<f32>;

// A key (web/src/sprite-keys.ts `packKey`): the body is at `at` m from the corner of map square `sq` at `t0`, goes at `v` (m/s) until `t1`
// and stands there; its heading (radians, 0 east, π/2 south), a draw of its own (0..1; a walking body's gait phase at `t0`, strides), the metres of
// a stride (a dead body's turn, radians a second), its length, how much it shows, its animal, its cause of death (0: it lives), its pose (`Pose`),
// how far its decay has gone (0..1) and the time it appeared (wrapped s).
struct Key { sq: vec2f, at: vec2f, v: vec2f, t0: f32, t1: f32, heading: f32, draw: f32, stride: f32, len: f32, alpha: f32, ent: i32, cause: i32, pose: i32, decay: f32, since: f32 }
fn key_at(row: u32) -> Key {
  let a = row_texel(keys, row, 0, KEY_TEXELS);
  let b = row_texel(keys, row, 1, KEY_TEXELS);
  let c = row_texel(keys, row, 2, KEY_TEXELS);
  let d = row_texel(keys, row, 3, KEY_TEXELS);
  let code = i32(d.y + 0.5);
  return Key(a.xy, a.zw, b.xy, b.z, b.w, c.x, c.y, c.z, c.w, d.x, code / ANIMAL_CODE, (code % ANIMAL_CODE) / CAUSE_CODE, code % CAUSE_CODE, d.z, d.w);
}

// Where a key puts its body now: its foot, m down the draw (the squares are counted in whole sites, so a place far from the corner of the
// map keeps its fine detail), its heading (unit vector east, south), the strides it has taken and the seconds into its key.
struct Stand { foot: vec2f, heading: vec2f, steps: f32, s: f32 }
fn key_stand(k: Key) -> Stand {
  let s = clamp(live_ago(herds.time.x, k.t0), 0.0, max(live_ago(k.t1, k.t0), 0.0));
  let site = herds.map.x / herds.map.y;
  let foot = (k.sq * herds.map.y - vec2f(herds.whole.xy)) * site + (k.at + k.v * s - herds.corner.xy);
  let turn = select(0.0, k.stride * s, k.cause > 0);
  return Stand(foot, vec2f(cos(k.heading + turn), sin(k.heading + turn)), k.draw + length(k.v) * s / max(k.stride, 1e-6), s);
}

// The sway of a body that stays in its place and has no frames for it (not a walk or a run, nor a grazer whose head-down frames play its round: `graze_cell`): its
// head end dips and rises a little, as a standing body's breath, a lying body's, and the head of a body that eats with one head-down frame (a taker at its kill). A key
// that does not walk holds a draw of its body (0..1) where the gait's phase would be, which tells bodies' sways and rounds apart. Per pose (`SWAY_*_DIP`, `SWAY_*_CYCLES`,
// lib/layout.wgsl): how far the head end dips at most, as a share of the body's length, and the cycles it makes in one wrap of the live clock (`REAL_WRAP_S`, a whole
// number, so the sway runs on across the wrap).
// The share of its length the dip is made of at its second turn (the wave: a sharp dip, then a slower rise), and where that turn starts, radians.
const SWAY_SECOND = vec2f(0.15, 1.0);

// How many rounds of its grazing the body of key `k` has made now: the clock's and its own start (a draw of the body).
fn graze_round(k: Key) -> f32 { return GRAZE_CYCLES * herds.time.x / REAL_WRAP_S + k.draw; }

// How far the head end of the body of key `k` is dipped now, as a share of its length (0 where it walks or runs, or plays frames).
fn sway_dip(k: Key) -> f32 {
  var sway = vec2f(0.0);
  if (k.pose == POSE_HEAD_DOWN && pose_frames(k.ent, POSE_HEAD_DOWN) <= 1) { sway = vec2f(SWAY_GRAZE_DIP, SWAY_GRAZE_CYCLES); }
  if (k.pose == POSE_STAND) { sway = vec2f(SWAY_STAND_DIP, SWAY_STAND_CYCLES); }
  if (k.pose == POSE_LIE) { sway = vec2f(SWAY_LIE_DIP, SWAY_LIE_CYCLES); }
  let a = WANDER_TAU * (sway.y * herds.time.x / REAL_WRAP_S + k.draw);
  return sway.x * (0.5 + 0.35 * sin(a) + SWAY_SECOND.x * sin(2.0 * a + SWAY_SECOND.y));
}

// What the vertex stage found of a body, the same over its quad: where its foot is (m down the draw: x, y; its length, z),
// the body's cell (the animal, the cell, 1 where mirrored), and the light on it (the ground's, then how much of it shows).
struct Walking {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) foot: vec3f,
  @location(2) @interpolate(flat) cell: vec3f,
  @location(3) @interpolate(flat) light: vec4f,
  // The way it faces (unit vector east, south) and how far its head end is dipped now, m (`sway_dip`).
  @location(4) @interpolate(flat) sway: vec3f,
  // A dead body's look (lib/body_marks.wgsl): its decay, the seconds since it appeared, its draw and its cause (0: it lives), and what it lies in (`Lying`).
  @location(5) @interpolate(flat) look: vec4f,
  @location(6) @interpolate(flat) lying: vec4f,
}

// The body no quad is drawn for: outside the clip.
fn walking_none() -> Walking {
  var v: Walking;
  v.pos = vec4f(0.0, 0.0, 2.0, 1.0);
  return v;
}

// The quad of a body, from its foot's place (m down the draw: x, y), the box it fills, its cell (the animal, the cell, 1 where
// mirrored), the ground it stands on and how much of it shows (`wet`): the rectangle its sprite and shadow fill, from its foot's
// pixel, and a pixel more on each side (the sprite's edge and the shadow's blur read a pixel past the box).
fn walking_quad(i: u32, foot: vec2f, len: f32, fill: Fill, cell: vec3f, ground: Tiled, wet: f32) -> Walking {
  let at = draw.rect.xy + foot / herds.corner.z;
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let px = clamp(at + mix(fill.lo / herds.corner.z - 1.0, fill.hi / herds.corner.z + 1.0, corner), draw.rect.xy, draw.rect.xy + draw.rect.zw);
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

// The body of a key that lives, in the pose its key gives it.
fn living_vs(i: u32, k: Key, st: Stand, ground: Tiled, single: f32) -> Walking {
  let cell = key_cell(k.ent, k.pose, st.steps, graze_round(k), st.heading);
  if (!cell_loaded(k.ent, cell.k)) { return walking_none(); }
  let fill = animal_fill(k.ent, cell.k, cell.mirror, k.len);
  let dip = sway_dip(k) * k.len;
  var v = walking_quad(i, st.foot, k.len, Fill(fill.lo - vec2f(0.0, dip), fill.hi + vec2f(0.0, dip)), vec3f(f32(k.ent), f32(cell.k), select(0.0, 1.0, cell.mirror)), ground, dry_of(ground) * k.alpha * single * herds.map.w);
  v.sway = vec3f(st.heading, dip);
  return v;
}

// The body of a key that lies dead (lib/body_marks.wgsl): its heading is the way it lies, turning as its drift turns it.
fn dead_vs(i: u32, k: Key, st: Stand, ground: Tiled, single: f32) -> Walking {
  let angle = atan2(st.heading.x, -st.heading.y);
  let age = live_ago(herds.time.x, k.since);
  let lying = lying_at(world_of(st.foot), ground, k.cause, k.len, k.ent, k.draw);
  var v = walking_quad(i, st.foot, k.len, dead_fill(k.ent, k.len, angle), vec3f(f32(k.ent), 0.0, 0.0), ground, k.alpha * single * herds.map.w * dead_shows(k.decay, age));
  v.sway = vec3f(st.heading, 0.0);
  v.look = vec4f(k.decay, age, k.draw, f32(k.cause));
  v.lying = vec4f(lying.depth, lying.afloat, lying.sunk, lying.bob);
  return v;
}

// The body of row `n` of the row table, where its key puts it.
fn member_vs(i: u32, n: u32) -> Walking {
  let k = key_at(n);
  let single = on_its_own(k.len, herds.corner.w);
  if (k.alpha <= 0.0 || single <= 0.0 || k.ent < 0 || k.ent >= ANIMALS_N || herds.time.y < 0.5) { return walking_none(); }
  let st = key_stand(k);
  let ground = ground_under(st.foot);
  if (k.cause > 0) { return dead_vs(i, k, st, ground, single); }
  return living_vs(i, k, st, ground, single);
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking { return member_vs(i, n); }

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  var q = p - v.foot.xy;
  var seen: AnimalSeen;
  if (v.look.w > 0.5) {
    seen = dead_seen(q, v.foot.z, herds.corner.w, i32(v.cell.x), atan2(v.sway.x, -v.sway.y), i32(v.look.w + 0.5), Lying(v.lying.x, v.lying.y, v.lying.z, v.lying.w), v.look.x, v.look.y, v.look.z);
  } else {
    // (The head end dips: the sprite is read from the body's place pitched about its rump, a shear down the screen that grows toward the head.)
    q.y -= v.sway.z * clamp(dot(q, v.sway.xy) / v.foot.z + 0.5, 0.0, 1.0);
    seen = animal_seen(q, v.foot.z, herds.corner.w, i32(v.cell.x), Cell(i32(v.cell.y), v.cell.z > 0.5));
  }
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  return hit_over(AnimalHit(v.foot.y, seen.rgb, seen.a * v.light.w, seen.shade * v.light.w, v.light.rgb), p, v.px);
}
