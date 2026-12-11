// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl herd_poses.wgsl
// The animals over the live map (web/src/creatures.ts): the live layer's things drawn over the slow layer's picture at every
// frame (web/src/live-pass.ts), each in a quad of its own placed by its vertex stage, at the place and in the pose its motion key
// gives it at the page's real time (web/src/walk/walk-keys.ts: p = p0 + v (t - t0), held between `t0` and `t1`), and drawn by its sprite,
// shade and shadow (`animal_seen`, `hit_over`). An animal stands among the trees as the cover would draw it among its marks: the
// picture's trees whose foot lies as far south as its own or farther hide it by their cover (lib/trees_read.wgsl), the shadows it
// casts merge with the deepest the plants cast there, and it covers the ground as the cover does. Colours are the screen's
// shares, 0..1, premultiplied.
// The instances are the bodies the key texture holds, a row each: the members of the groups in view, and the prey of the kills'
// scenes (web/src/walk/walk-chases.ts), whose keys the scene gives them.

// The keys a row of the key texture holds (`KEYS_ACROSS`), and the texels a key takes (`KEY_TEXELS`): lib/layout.wgsl.
@group(0) @binding(39) var keys: texture_2d<f32>;

// A motion key (web/src/walk/walk-types.ts `MotionKey`): the body is at p0 (m from the map's corner) at `t0`, goes at `v` (m/s) until
// `t1` and stands there; its heading (radians, 0 east, π/2 south), its gait's phase at `t0` (strides), the metres of a stride, its
// animal, its length, how much it shows and its pose (`Pose`).
struct Key { p0: vec2f, v: vec2f, t0: f32, t1: f32, heading: f32, phase0: f32, stride: f32, len: f32, alpha: f32, ent: i32, pose: i32 }
// The code of a key's animal and pose (`ANIMAL_CODE`, walk-keys.ts `packKey`): `animal * ANIMAL_CODE + pose`.
fn key_at(row: u32) -> Key {
  let x = i32(row % u32(KEYS_ACROSS)) * KEY_TEXELS;
  let y = i32(row / u32(KEYS_ACROSS));
  let a = textureLoad(keys, vec2i(x, y), 0);
  let b = textureLoad(keys, vec2i(x + 1, y), 0);
  let c = textureLoad(keys, vec2i(x + 2, y), 0);
  let code = i32(c.w + 0.5);
  return Key(a.xy, a.zw, b.x, b.y, b.z, b.w, c.x, c.y, c.z, code / ANIMAL_CODE, code % ANIMAL_CODE);
}

// Where a key puts its body now (herds.time.y, s from the keys' epoch): its foot, m down the draw, its heading (unit vector east,
// south) and the strides it has taken.
struct Stand { foot: vec2f, heading: vec2f, steps: f32 }
fn key_stand(k: Key) -> Stand {
  let s = clamp(herds.time.y, k.t0, k.t1) - k.t0;
  let at = k.p0 + k.v * s;
  return Stand(at - vec2f(herds.whole.xy) * (herds.map.x / herds.map.y) - herds.corner.xy, vec2f(cos(k.heading), sin(k.heading)), k.phase0 + length(k.v) * s / max(k.stride, 1e-6));
}

// The sway of a body that stays in its place and has no frames for it (not a walk or a run, nor a grazer whose head-down frames play its round: `graze_cell`): its
// head end dips and rises a little, as a standing body's breath, a lying body's, and the head of a body that eats with one head-down frame (a taker at its kill). A key
// that does not walk holds a draw of its body (0..1) where the gait's phase would be, which tells bodies' sways and rounds apart. Per pose (`SWAY_*_DIP`, `SWAY_*_CYCLES`,
// lib/layout.wgsl): how far the head end dips at most, as a share of the body's length, and the cycles it makes in one epoch of the keys' times (`KEYS_EPOCH_S`, a whole
// number, so the sway runs on from one epoch to the next).
// The share of its length the dip is made of at its second turn (the wave: a sharp dip, then a slower rise), and where that turn starts, radians.
const SWAY_SECOND = vec2f(0.15, 1.0);

// How many rounds of its grazing the body of key `k` has made now: the clock's, from the keys' epoch, and its own start (a draw of the body).
fn graze_round(k: Key) -> f32 { return GRAZE_CYCLES * herds.time.y / KEYS_EPOCH_S + k.phase0; }

// How far the head end of the body of key `k` is dipped now, as a share of its length (0 where it walks or runs, or plays frames).
fn sway_dip(k: Key) -> f32 {
  var sway = vec2f(0.0);
  if (k.pose == POSE_HEAD_DOWN && pose_frames(k.ent, POSE_HEAD_DOWN) <= 1) { sway = vec2f(SWAY_GRAZE_DIP, SWAY_GRAZE_CYCLES); }
  if (k.pose == POSE_STAND) { sway = vec2f(SWAY_STAND_DIP, SWAY_STAND_CYCLES); }
  if (k.pose == POSE_LIE) { sway = vec2f(SWAY_LIE_DIP, SWAY_LIE_CYCLES); }
  let a = WANDER_TAU * (sway.y * herds.time.y / KEYS_EPOCH_S + k.phase0);
  return sway.x * (0.5 + 0.35 * sin(a) + SWAY_SECOND.x * sin(2.0 * a + SWAY_SECOND.y));
}

// What the vertex stage found of an animal, the same over its quad: where its foot is (m down the draw: x, y; its length, z),
// the animal's cell (the animal, the cell, 1 where mirrored), and the light on it (the ground's, then how much of it shows).
struct Walking {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) foot: vec3f,
  @location(2) @interpolate(flat) cell: vec3f,
  @location(3) @interpolate(flat) light: vec4f,
  // The way it faces (unit vector east, south) and how far its head end is dipped now, m (`sway_dip`).
  @location(4) @interpolate(flat) sway: vec3f,
}

// The animal no quad is drawn for: outside the clip.
fn walking_none() -> Walking {
  var v: Walking;
  v.pos = vec4f(0.0, 0.0, 2.0, 1.0);
  return v;
}

// What an animal's sprite and its shadow fill, m from its foot: the corner west and north, and the corner east and south.
struct Fill { lo: vec2f, hi: vec2f }

// The box animal `ent`'s cell `k` (mirrored where `mirror`), drawn `len` m long, fills (herd_marks.wgsl `animal_seen_in`): its sprite's own box (`cell_box`: the
// texels its cover fills, not its whole frame), standing on its foot, and the shadow it casts along the sun (cast.wgsl `cast_uv`: from its foot to the cast's
// end south, as far east, and half the cast's width across the light each way; and `SHADOW_NEAR` of its length back along the light from the foot).
fn animal_fill(ent: i32, k: i32, mirror: bool, len: f32) -> Fill {
  let scale = len / animal_len(ent);
  let side = animal_side(ent) * scale;
  let foot = animal_foot(ent);
  let box = cell_box(ent, k);
  let across = (vec2f(box.lo.x, box.lo.x + box.size.x) / box.frame - 0.5) * side;
  let sprite_x = select(across, -across.yx, mirror);
  let sprite_y = (vec2f(box.lo.y, box.lo.y + box.size.y) / box.frame - foot) * side;
  let c = cast_of(ANIMAL_STAND * animal_cell_high(ent, k) * scale, side, 0.0, SHADOW_REACH * len);
  let half = 0.5 * c.w / ACROSS_LIGHT;
  let back = SHADOW_NEAR * c.long;
  return Fill(min(vec2f(sprite_x.x, sprite_y.x), vec2f(-half - back, -back)), max(vec2f(sprite_x.y, sprite_y.y), vec2f(c.long + half, c.long)));
}

// The quad of an animal, from its foot's place (m down the draw: x, y), the box it fills, its cell (the animal, the cell, 1 where
// mirrored), the ground it stands on and how much of it shows: the rectangle its sprite and shadow fill, from its foot's pixel, and a
// pixel more on each side (the sprite's edge and the shadow's blur read a pixel past the box).
fn walking_quad(i: u32, foot: vec2f, len: f32, fill: Fill, cell: vec3f, ground: Tiled, shown: f32) -> Walking {
  let wet = dry_of(ground) * shown * herds.map.w;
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

// The animal `ent` at `foot` drawn `len` long, in cell `cell`, `shown` of it.
fn animal_quad(i: u32, foot: vec2f, ent: i32, len: f32, cell: Cell, shown: f32) -> Walking {
  return walking_quad(i, foot, len, animal_fill(ent, cell.k, cell.mirror, len), vec3f(f32(ent), f32(cell.k), select(0.0, 1.0, cell.mirror)), ground_under(foot), shown);
}

// The body of row `n` of the key texture, where its key puts it, in the pose its key gives it.
fn member_vs(i: u32, n: u32) -> Walking {
  let k = key_at(n);
  let single = on_its_own(k.len, herds.corner.w);
  if (k.alpha <= 0.0 || single <= 0.0 || k.ent < 0 || k.ent >= ANIMALS_N || herds.time.w < 0.5) { return walking_none(); }
  let st = key_stand(k);
  let cell = key_cell(k.ent, k.pose, st.steps, graze_round(k), st.heading);
  if (!cell_loaded(k.ent, cell.k)) { return walking_none(); }
  let fill = animal_fill(k.ent, cell.k, cell.mirror, k.len);
  let dip = sway_dip(k) * k.len;
  var v = walking_quad(i, st.foot, k.len, Fill(fill.lo - vec2f(0.0, dip), fill.hi + vec2f(0.0, dip)), vec3f(f32(k.ent), f32(cell.k), select(0.0, 1.0, cell.mirror)), ground_under(st.foot), k.alpha * single);
  v.sway = vec3f(st.heading, dip);
  return v;
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking { return member_vs(i, n); }

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  // (The head end dips: the sprite is read from the body's place pitched about its rump, a shear down the screen that grows toward the head.)
  var q = p - v.foot.xy;
  q.y -= v.sway.z * clamp(dot(q, v.sway.xy) / v.foot.z + 0.5, 0.0, 1.0);
  let seen = animal_seen(q, v.foot.z, herds.corner.w, i32(v.cell.x), Cell(i32(v.cell.y), v.cell.z > 0.5));
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  return hit_over(AnimalHit(v.foot.y, seen.rgb, seen.a * v.light.w, seen.shade * v.light.w, v.light.rgb), p, v.px);
}
