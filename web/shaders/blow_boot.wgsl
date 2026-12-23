// uses: draw.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl placed.wgsl air_blow.wgsl air_trees.wgsl boot_cast.wgsl
// The boot of Stomp (web/src/air-blow.ts, lib/air_blow.wgsl): the sprite baked from a 3D model (web/textures/bake/boot.py)
// as it comes down, presses and lifts away, one quad a boot, over all the rest (its shadows: blow_boot_shadow.wgsl).

// The boot's atlas, straight alpha, in the screen's shares.
@group(0) @binding(3) var boot_tex: texture_2d<f32>;
@group(0) @binding(4) var boot_sampler: sampler;

// In soles' lengths, how far above the boot's sole the leg's picture runs on.
const LEG_TOP_SOLES = 6.0;

// The pose of the boot nearest its heading `turn`.
fn pose_of(turn: f32) -> i32 {
  let yaw = degrees(turn) + 90.0;
  var best = 0;
  var gap = 1e9;
  for (var k = 0; k < rolled(i32(blow.more.z)); k++) {
    let d = abs(fract((yaw - blow.pose[k].x) / 360.0 + 0.5) - 0.5) * 360.0;
    if (d < gap) { gap = d; best = k; }
  }
  return best;
}

// The boot's own picture at the pixel `rel` m from its sole's middle (south, east) when its sole is `z` m up: its colour in the
// screen's shares and its cover, from the pose `best`.
fn boot_sprite(rel: vec2f, len: f32, best: i32, z: f32) -> vec4f {
  let p = blow.pose[best];
  let box = blow.pose_box[best];
  let metres = blow.atlas.z * len / blow.atlas.w;
  let sx = p.y + rel.x / metres;
  var sy = p.z + (rel.y + MAP_VIEW_K * z) / metres;
  if (sx < 0.0 || sx >= box.z || sy >= box.w) { return vec4f(0.0); }
  if (sy < 0.0) { if (p.w < 0.5) { return vec4f(0.0); } sy = 0.5; }
  let uv = (box.xy + vec2f(sx, sy)) / blow.atlas.xy;
  let c = textureSampleLevel(boot_tex, boot_sampler, uv, 0.0);
  return vec4f(c.rgb * c.a, c.a);
}

struct BootVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // The boot drawn, its pose, and its height over the ground, m.
  @location(1) @interpolate(flat) which: vec3f,
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> BootVertex {
  var v: BootVertex;
  v.pos = NOWHERE;
  let k = i32(n);
  let b = blow.boot[k];
  let t = blow.boot_time[k];
  if (t.x > t.z) { return v; }
  let z = boot_z(t.x, t.y, b.z);
  let best = pose_of(b.w);
  let p = blow.pose[best];
  let metres = blow.atlas.z * b.z / blow.atlas.w;
  let size = blow.pose_box[best].zw;
  let lift = MAP_VIEW_K * z;
  let top = select(-p.z * metres - lift, -LEG_TOP_SOLES * b.z, p.w > 0.5);
  let q = placed_m(i, b.xy + vec2f(-p.y * metres, top), b.xy + vec2f((size.x - p.y) * metres, (size.y - p.z) * metres - lift));
  return BootVertex(q.pos, q.px, vec3f(f32(k), f32(best), z));
}

@fragment fn fs(v: BootVertex) -> @location(0) vec4f {
  let p = blow_at(v.px);
  let b = blow.boot[i32(v.which.x)];
  let z = v.which.z;
  let rel = p - b.xy;
  trees_here = trees_at(v.px);
  return boot_sprite(rel, b.z, i32(v.which.y), z) * behind_trees(max(0.5 * b.z - rel.y, 0.0), z);
}
