// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl body_marks.wgsl rows.wgsl keys.wgsl placed.wgsl bodies.wgsl live_time.wgsl detail_names.wgsl
// The lying bodies over the live map (web/src/sprite-layer.ts): the dead that edits killed (a key with a cause of death), each
// drawn by its sprite, shade and shadow as the cause and its decay leave it (lib/body_marks.wgsl `dead_seen`; a thrown body is in
// the air). They lie on the ground, so the live layer draws them before the living (members.wgsl). Each is a row of the live row
// table placed by its vertex stage (lib/bodies.wgsl) and hidden by the trees in front of it as the living are
// (lib/trees_read.wgsl). The program is drawn only where such a body is listed. Colours are the screen's shares, premultiplied.

// What the vertex stage found of a body, the same over its quad: where its foot is (m from the screen's corner: x, y; its
// length, z), its animal, the way it lies (unit vector east, south), the light on it (the ground's, then how much of it shows).
struct Walking {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) foot: vec3f,
  @location(2) @interpolate(flat) ent: f32,
  @location(3) @interpolate(flat) light: vec4f,
  @location(4) @interpolate(flat) heading: vec2f,
  // Its look (lib/body_marks.wgsl): its decay, the seconds since it appeared, its draw and its cause; and what it lies in (`Lying`).
  @location(5) @interpolate(flat) look: vec4f,
  @location(6) @interpolate(flat) lying: vec4f,
  // A body in the air (`Air`: its height, its roll, the seconds to its landing).
  @location(7) @interpolate(flat) air: vec3f,
}

// The body no quad is drawn for: outside the clip.
fn walking_none() -> Walking {
  var v: Walking;
  v.pos = NOWHERE;
  return v;
}

// The body of row `n` of the row table, where its key puts it; none where it lives. Its heading is the way it lies, turning as
// its drift turns it.
fn member_vs(i: u32, n: u32) -> Walking {
  let k = key_at(n);
  let single = body_single(k);
  if (single <= 0.0 || k.cause <= 0) { return walking_none(); }
  let st = key_stand(k);
  let ground = ground_under(st.foot);
  let angle = atan2(st.heading.x, -st.heading.y);
  let age = live_ago(view_now(), k.since);
  let lying = lying_at(world_of(st.foot), ground, k.cause, k.len, k.ent, k.draw);
  let fill = dead_fill_air(k.ent, k.len, angle, k.cause, st.air);
  let q = body_quad(i, st.foot, fill, ground, k.alpha * single * herds.look.y * dead_shows(k.decay, age));
  var v: Walking;
  v.pos = q.pos;
  v.px = q.px;
  v.foot = vec3f(st.foot, k.len);
  v.ent = f32(k.ent);
  v.light = q.light;
  v.heading = st.heading;
  v.look = vec4f(k.decay, age, k.draw, f32(k.cause));
  v.lying = vec4f(lying.depth, lying.afloat, lying.sunk, lying.bob);
  v.air = vec3f(st.air.z, st.air.roll, st.air.left);
  return v;
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking { return member_vs(i, n); }

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = v.px * view_mpp();
  let seen = dead_seen(p - v.foot.xy, v.foot.z, view_mpp(), i32(v.ent), atan2(v.heading.x, -v.heading.y), i32(v.look.w + 0.5), Lying(v.lying.x, v.lying.y, v.lying.z, v.lying.w), v.look.x, v.look.y, v.look.z, Air(v.air.x, v.air.y, v.air.z));
  return body_over(seen, v.foot.y, v.light, p, v.px);
}
