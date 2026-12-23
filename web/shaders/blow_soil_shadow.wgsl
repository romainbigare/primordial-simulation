// uses: draw.wgsl live_view.wgsl placed.wgsl air_blow.wgsl air_clay.wgsl lumps.wgsl
// The shadows of the lumps and drops of Stomp and Flick (web/src/air-blow.ts, lib/lumps.wgsl), into the picture of the
// shadows (red, 0..1; blow_shadow.wgsl lays it), each its own quad.

// A drop of water thrown up (a splash): a round lump of water lit by the sun and the sky, and its shadow on the ground.
fn drop_shadow(p: vec2f, l: Lump) -> f32 {
  let e = blow.frame.z;
  let sp = p - (l.g + SHADOW_RUN * l.z * vec2f(1.0, 1.0));
  return (1.0 - ease(0.7, 1.2 + e / l.rc, length(sp / vec2f(1.15, 0.8)) / (l.rc * (1.0 + 0.04 * l.z)))) * 0.17 * l.gone * (1.0 - 0.5 * ease(0.0, 8.0, l.z));
}

// The box of the lump's shadow, m from the origin (lo, hi).
fn shadow_box(l: Lump) -> vec4f {
  let e = blow.frame.z;
  if (l.wet) {
    let at = l.g + vec2f(SHADOW_RUN * l.z);
    let half = l.rc * (1.0 + 0.04 * l.z) * (1.2 + e / l.rc) * vec2f(1.15, 0.8);
    return vec4f(at - half, at + half);
  }
  // (A cell's half side, m, at this radius.)
  let half = 0.5 * blow.clay.z * l.rc / blow.clay.w;
  let at = l.g + vec2f(SHADOW_RUN * middle_of(l));
  let reach = vec2f(half, half / FOOT_SQUASH) + abs(lump_smear(l));
  return vec4f(at - reach, at + reach);
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> SoilVertex {
  var v: SoilVertex;
  v.pos = NOWHERE;
  let l = lump_of(i32(n));
  if (l.gone <= 0.0) { return v; }
  return lump_vertex(i, l, shadow_box(l));
}

@fragment fn fs(v: SoilVertex) -> @location(0) vec4f {
  let p = blow_at(v.px);
  let l = lump_from(v);
  if (l.wet) { return vec4f(drop_shadow(p, l)); }
  return vec4f(clod_shadow(p, l));
}
