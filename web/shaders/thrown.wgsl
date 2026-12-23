// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl herd_poses.wgsl body_marks.wgsl rows.wgsl live_time.wgsl keys.wgsl leaves.wgsl body_tree.wgsl placed.wgsl thrown.wgsl detail_names.wgsl
// The thrown trees of the live map (web/src/sprite-trees.ts), drawn over the other bodies: each tree's card, its shadow and
// its root plate (lib/body_tree.wgsl) in a quad of its own, placed by its vertex stage from the key of its row
// (lib/keys.wgsl). The instances are the trees' rows (lib/thrown.wgsl). Colours are the screen's shares, premultiplied.

struct ThrownVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // Its foot (m from the screen's corner), its length and its sprite.
  @location(1) @interpolate(flat) foot: vec4f,
  // The light on it (the ground's, then how much of it shows).
  @location(2) @interpolate(flat) light: vec4f,
  // Its map: the card's matrix, then the shift of the card and of its shadow.
  @location(3) @interpolate(flat) card: vec4f,
  @location(4) @interpolate(flat) shift: vec4f,
  // The card's height and width, m, how far it has tipped down, and its draw.
  @location(5) @interpolate(flat) size: vec4f,
  // The height over the ground, its roll, the seconds to its landing, and its look.
  @location(6) @interpolate(flat) air: vec4f,
  @location(7) @interpolate(flat) decay: f32,
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> ThrownVertex {
  var v: ThrownVertex;
  v.pos = NOWHERE;
  let k = key_at(tree_row(n));
  if (!tree_shows(k)) { return v; }
  let t = thrown_of(k);
  let e = view_mpp();
  let box = tree_box(t.map, e) / e;
  let at = t.st.foot / e;
  let q = placed(i, at + box.xy, at + box.zw);
  v.pos = q.pos;
  v.px = q.px;
  v.foot = vec4f(t.st.foot, k.len, f32(k.ent));
  v.light = t.light;
  v.card = vec4f(t.map.m[0], t.map.m[1]);
  v.shift = vec4f(t.map.t, t.map.gt);
  v.size = vec4f(t.map.hs, t.map.ws, t.map.tip, k.draw);
  v.air = vec4f(t.st.air.z, t.st.air.roll, t.st.air.left, k.look);
  v.decay = k.decay;
  return v;
}

@fragment fn fs(v: ThrownVertex) -> @location(0) vec4f {
  let e = view_mpp();
  let p = v.px * e;
  let map = TreeMap(mat2x2f(v.card.xy, v.card.zw), v.shift.xy, v.shift.zw, v.size.x, v.size.y, v.size.z, i32(v.foot.w));
  let seen = tree_seen(p - v.foot.xy, map, v.foot.z, e, Air(v.air.x, v.air.y, v.air.z), v.air.w, v.size.w, v.decay);
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  return hit_over(AnimalHit(v.foot.y, seen.rgb, seen.a * v.light.w, seen.shade * v.light.w, v.light.rgb), p, v.px);
}
