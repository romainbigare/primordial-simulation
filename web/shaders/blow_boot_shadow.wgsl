// uses: draw.wgsl live_view.wgsl placed.wgsl air_blow.wgsl boot_cast.wgsl
// The shadows of the boots of Stomp and of what a blow not yet struck shows (web/src/air-blow.ts, lib/air_blow.wgsl), into the
// picture of the shadows (red, 0..1; blow_shadow.wgsl lays it): each one quad, the aim's first.

struct BootShadow {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // The boot (-1: the aim) and its height over the ground, m.
  @location(1) @interpolate(flat) which: vec2f,
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> BootShadow {
  var v: BootShadow;
  v.pos = NOWHERE;
  let k = i32(n) - select(0, 1, blow.more.y > 0.5);
  if (k < 0) {
    let q = placed_m(i, aim_box().xy, aim_box().zw);
    return BootShadow(q.pos, q.px, vec2f(-1.0, 0.0));
  }
  let b = blow.boot[k];
  let t = blow.boot_time[k];
  if (t.x > t.z) { return v; }
  let z = boot_z(t.x, t.y, b.z);
  let box = boot_shadow_box(b.z, b.w, z, false);
  let q = placed_m(i, b.xy + box.xy, b.xy + box.zw);
  return BootShadow(q.pos, q.px, vec2f(f32(k), z));
}

@fragment fn fs(v: BootShadow) -> @location(0) vec4f {
  let p = blow_at(v.px);
  let k = i32(v.which.x);
  if (k < 0) { return vec4f(aim_shadow(p)); }
  let b = blow.boot[k];
  let z = v.which.y;
  let rel = p - b.xy;
  // The dark of the sole against the ground while it is near it.
  let near = 1.0 - ease(0.0, 0.15 * b.z, z);
  let contact = 0.55 * near * shade_of(sole_sd(frame_of(rel, b.w), b.z) - 0.04 * b.z, 0.05 * b.z);
  return vec4f(max(boot_shadow(rel, b.z, b.w, z, false), contact));
}
