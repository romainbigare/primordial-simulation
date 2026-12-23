// uses: draw.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl placed.wgsl air_blow.wgsl air_trees.wgsl air_clay.wgsl lumps.wgsl
// The lumps and drops of Stomp and Flick (web/src/air-blow.ts, lib/lumps.wgsl), each its own quad, over what lies on the
// ground (their shadows: blow_soil_shadow.wgsl).

const WATER_RGB = vec3f(0.35, 0.42, 0.48);

fn drop_look(p: vec2f, l: Lump) -> vec4f {
  let e = blow.frame.z;
  let rel = p - (l.g - vec2f(0.0, MAP_VIEW_K * l.z));
  if (length(rel) > 1.2 * l.rc + 2.0 * e) { return vec4f(0.0); }
  let q = rel / l.rc;
  let rr = length(q);
  let h = sqrt(max(1.0 - rr * rr, 0.02));
  let a = (1.0 - ease(1.0 - 0.8 * e / l.rc, 1.0 + 0.4 * e / l.rc, rr)) * l.gone * 0.7;
  return vec4f(srgb(lit(WATER_RGB, normalize(vec3f(-q * 0.9 / max(h + 0.4, 0.4), 1.0)))) * a, a);
}

// The box of the lump, m from the origin (lo, hi).
fn look_box(l: Lump) -> vec4f {
  if (l.wet) {
    let at = l.g - vec2f(0.0, MAP_VIEW_K * l.z);
    let half = 1.2 * l.rc + 2.0 * blow.frame.z;
    return vec4f(at - half, at + half);
  }
  let half = 0.5 * blow.clay.z * l.rc / blow.clay.w;
  let at = l.g - vec2f(0.0, MAP_VIEW_K * middle_of(l));
  return vec4f(at - half, at + half);
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> SoilVertex {
  var v: SoilVertex;
  v.pos = NOWHERE;
  let l = lump_of(i32(n));
  if (l.gone <= 0.0) { return v; }
  return lump_vertex(i, l, look_box(l));
}

@fragment fn fs(v: SoilVertex) -> @location(0) vec4f {
  let p = blow_at(v.px);
  let l = lump_from(v);
  trees_here = trees_at(v.px);
  if (l.wet) { return drop_look(p, l); }
  let rel = p - (l.g - vec2f(0.0, MAP_VIEW_K * middle_of(l)));
  return clod_look(rel, l.rc, l.v, l.k, blow.frame.z) * l.gone * behind_trees(l.g.y - p.y, l.z);
}
