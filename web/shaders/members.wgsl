// uses: draw.wgsl ridge_point.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl herd_poses.wgsl rows.wgsl keys.wgsl placed.wgsl bodies.wgsl live_time.wgsl detail_names.wgsl
// The living bodies over the live map (web/src/sprite-layer.ts): the members of the groups in view, the hunters and prey of the
// kills' scenes, people and huts (a hut is a body that does not move). The live layer draws them over the slow layer's picture at
// every frame (web/src/live-pass.ts), after the bodies that lie (lying.wgsl), each in a quad of its own placed by its vertex
// stage (lib/bodies.wgsl), at the place and in the pose its key gives it at the page's real time (web/src/sprite-keys.ts:
// p = p0 + v (t - t0), held between `t0` and `t1`), and drawn by its sprite and shadow (lib/herd_marks.wgsl `animal_seen`). A
// body stands among the trees as the cover would draw it among its marks: the picture's trees whose foot lies as far south as its
// own or farther hide it by their cover (lib/trees_read.wgsl), the shadows it casts merge with the deepest the plants cast there,
// and it covers the ground as the cover does. Colours are the screen's shares, 0..1, premultiplied.

// The sway of a body that stays in its place and has no frames for it (not a walk or a run, nor a grazer whose head-down frames play its round: `graze_cell`): its
// head end dips and rises a little, as a standing body's breath, a lying body's, and the head of a body that eats with one head-down frame (a taker at its kill). A key
// that does not walk holds a draw of its body (0..1) where the gait's phase would be, which tells bodies' sways and rounds apart. Per pose (`SWAY_*_DIP`, `SWAY_*_CYCLES`,
// lib/layout.wgsl): how far the head end dips at most, as a share of the body's length, and the cycles it makes in one wrap of the live clock (`REAL_WRAP_S`, a whole
// number, so the sway runs on across the wrap).
// The share of its length the dip is made of at its second turn (the wave: a sharp dip, then a slower rise), and where that turn starts, radians.
const SWAY_SECOND = vec2f(0.15, 1.0);

// How many rounds of its grazing the body of key `k` has made now: the clock's and its own start (a draw of the body).
fn graze_round(k: Key) -> f32 { return GRAZE_CYCLES * view_now() / REAL_WRAP_S + k.draw; }

// How far the head end of the body of key `k` is dipped now, as a share of its length (0 where it walks or runs, or plays frames).
fn sway_dip(k: Key) -> f32 {
  var sway = vec2f(0.0);
  if (k.pose == POSE_HEAD_DOWN && pose_frames(k.ent, POSE_HEAD_DOWN) <= 1) { sway = vec2f(SWAY_GRAZE_DIP, SWAY_GRAZE_CYCLES); }
  if (k.pose == POSE_STAND) { sway = vec2f(SWAY_STAND_DIP, SWAY_STAND_CYCLES); }
  if (k.pose == POSE_LIE) { sway = vec2f(SWAY_LIE_DIP, SWAY_LIE_CYCLES); }
  let a = WANDER_TAU * (sway.y * view_now() / REAL_WRAP_S + k.draw);
  return sway.x * (0.5 + 0.35 * sin(a) + SWAY_SECOND.x * sin(2.0 * a + SWAY_SECOND.y));
}

// What the vertex stage found of a body, the same over its quad: where its foot is (m from the screen's corner: x, y; its
// length, z), the body's cell (the animal, the cell, 1 where mirrored), and the light on it (the ground's, then how much of it shows).
struct Walking {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) foot: vec3f,
  @location(2) @interpolate(flat) cell: vec3f,
  @location(3) @interpolate(flat) light: vec4f,
  // The way it faces (unit vector east, south) and how far its head end is dipped now, m (`sway_dip`).
  @location(4) @interpolate(flat) sway: vec3f,
}

// The body no quad is drawn for: outside the clip.
fn walking_none() -> Walking {
  var v: Walking;
  v.pos = NOWHERE;
  return v;
}

// The body of row `n` of the row table, where its key puts it, in the pose its key gives it; none where it lies dead.
fn member_vs(i: u32, n: u32) -> Walking {
  let k = key_at(n);
  let single = body_single(k);
  if (single <= 0.0 || k.cause > 0) { return walking_none(); }
  let st = key_stand(k);
  let ground = ground_under(st.foot);
  let cell = key_cell(k.ent, k.pose, st.steps, graze_round(k), st.heading);
  if (!cell_loaded(k.ent, cell.k)) { return walking_none(); }
  let fill = animal_fill(k.ent, cell.k, cell.mirror, k.len);
  let dip = sway_dip(k) * k.len;
  // Allow room for the projected silhouette over a bank. Only its foot
  // follows the terrain. The shadow is evaluated in ground metres.
  let padding = dip + select(0.0, k.len, draw.src.x > 0.0);
  let q = body_quad(i, st.foot, Fill(fill.lo - vec2f(0.0, padding), fill.hi + vec2f(0.0, padding)), ground, dry_of(ground) * k.alpha * single * herds.look.y);
  var v: Walking;
  v.pos = q.pos;
  v.px = q.px;
  v.foot = vec3f(st.foot, k.len);
  v.cell = vec3f(f32(k.ent), f32(cell.k), select(0.0, 1.0, cell.mirror));
  v.light = q.light;
  v.sway = vec3f(st.heading, dip);
  return v;
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking { return member_vs(i, n); }

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = v.px * view_mpp();
  let ground = p - v.foot.xy;
  var q = ground;
  if (draw.src.x > 0.0) {
    let per = live_view.scale.x / live_view.scale.y;
    q.y = (ridge_row(p * per) - ridge_row(v.foot.xy * per)) / per;
  }
  // (The head end dips: the sprite is read from the body's place pitched about its rump, a shear down the screen that grows toward the head.)
  q.y -= v.sway.z * clamp(dot(q, v.sway.xy) / v.foot.z + 0.5, 0.0, 1.0);
  let seen = animal_seen(q, ground, v.foot.z, view_mpp(), i32(v.cell.x), Cell(i32(v.cell.y), v.cell.z > 0.5));
  return body_over(seen, v.foot.y, v.light, p, v.px);
}
