// The live rows' keys and where a key puts its body now, read by the programs of the bodies of the live map (members.wgsl,
// lying.wgsl, thrown.wgsl, tree_leaves.wgsl).

// The live row table: `KEY_TEXELS` texels a key (lib/rows.wgsl).
@group(0) @binding(39) var keys: texture_2d<f32>;

// A key (web/src/sprite-keys.ts `packKey`): the body is at `at` m from the corner of map square `sq` at `t0`, goes at `v` (m/s) until `t1`
// and stands there; its heading (radians, 0 east, π/2 south), a draw of its own (0..1; a walking body's gait phase at `t0`, strides), the metres of
// a stride (a dead body's turn, radians a second), its length, how much it shows, its animal (a tree's sprite where its look is a tree), its cause of death (0: it lives), its pose (`Pose`),
// how far its decay has gone (0..1) and the time it appeared (wrapped s); its flight: the height of its foot over the ground at `t0` (m), the speed it rises at then (m/s),
// the rate its picture rolls at (radians a second) and its look (0: an animal; else a tree, `leaf_of`).
struct Key { sq: vec2f, at: vec2f, v: vec2f, t0: f32, t1: f32, heading: f32, draw: f32, stride: f32, len: f32, alpha: f32, ent: i32, cause: i32, pose: i32, decay: f32, since: f32, z0: f32, vz: f32, roll: f32, look: f32 }
fn key_at(row: u32) -> Key {
  let a = row_texel(keys, row, 0, KEY_TEXELS);
  let b = row_texel(keys, row, 1, KEY_TEXELS);
  let c = row_texel(keys, row, 2, KEY_TEXELS);
  let d = row_texel(keys, row, 3, KEY_TEXELS);
  let f = row_texel(keys, row, 4, KEY_TEXELS);
  let code = i32(d.y + 0.5);
  return Key(a.xy, a.zw, b.xy, b.z, b.w, c.x, c.y, c.z, c.w, d.x, code / ANIMAL_CODE, (code % ANIMAL_CODE) / CAUSE_CODE, code % CAUSE_CODE, d.z, d.w, f.x, f.y, f.z, f.w);
}

// A body in the air: its height over the ground, m, how far its picture is rolled about its middle (radians, 0 when it lands) and the seconds to its landing.
struct Air { z: f32, roll: f32, left: f32 }

// Where a key puts its body now: its foot on the ground, m from the screen's corner (the place is a map square and the metres into it, so a place far from the corner of the
// map keeps its fine detail), its heading (unit vector east, south), the strides it has taken, the seconds into its key, and, a body in flight, the air it is in: its
// height, m (`z0 + vz s - GRAVITY s²/2` till its key ends, where it lies), how far its picture is rolled (radians, 0 where its key ends) and the seconds to its end; and its speed
// east, south and up now (m/s).
struct Stand { foot: vec2f, heading: vec2f, steps: f32, s: f32, air: Air, way: vec3f }
fn key_stand(k: Key) -> Stand {
  let end = max(live_ago(k.t1, k.t0), 0.0);
  let s = clamp(live_ago(view_now(), k.t0), 0.0, end);
  let foot = view_metres(k.sq, k.at + k.v * s);
  let turn = select(0.0, k.stride * s, k.cause > 0);
  // (A key with no flight is a body that lies: it has no seconds to its landing.)
  let flies = k.z0 > 0.0 || k.vz > 0.0;
  let air = Air(max(k.z0 + k.vz * s - 0.5 * GRAVITY * s * s, 0.0), -k.roll * (end - s), select(0.0, end - s, flies));
  return Stand(foot, vec2f(cos(k.heading + turn), sin(k.heading + turn)), k.draw + length(k.v) * s / max(k.stride, 1e-6), s, air, vec3f(k.v, select(0.0, k.vz - GRAVITY * s, air.z > 0.0)));
}

// The ground under the place `foot` (m from the screen's corner).
fn ground_under(foot: vec2f) -> Tiled { return tile_at(world_of(foot)); }
