// uses: draw.wgsl leaves.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl placed.wgsl air_blow.wgsl air_trees.wgsl air_cover.wgsl
// The leaves and bits of grass a flick tears up and carries behind its front (web/src/air-blow.ts, lib/air_blow.wgsl),
// bunches drawn as a thrown tree's are (lib/leaves.wgsl), `GUST_LEAVES` of each gust, each its own quad. Each leaves the
// strip as the front passes it, is lifted by the wind, stops in the air in a moment (`LEAF_DRAG_S`), falls `LEAF_FALL` m/s,
// drifts with the wind and thins over `LEAF_TRAIL_S`.

const LEAF_RGB = vec3f(0.09, 0.1, 0.03);
// The gust's front takes this long along its strip, s.
const GUST_WAVE_S = 0.3;

struct LeafVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // The bunch's middle on the screen, m from the origin, its thinning and the draw of its noise; its four draws; its browning.
  @location(1) @interpolate(flat) place: vec4f,
  @location(2) @interpolate(flat) h: vec4f,
  @location(3) @interpolate(flat) decay: f32,
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> LeafVertex {
  var v: LeafVertex;
  v.pos = NOWHERE;
  let k = i32(n) / GUST_LEAVES;
  let j = i32(n) % GUST_LEAVES;
  let q = blow.gust[k];
  let gust = blow.gust_b[k];
  let angle = q.z;
  let sweep = q.w;
  let wide = gust.x;
  let throwm = gust.y;
  let seed = i32(gust.w);
  let h = vec4f(pick(seed, j, 11), pick(seed, j, 12), pick(seed, j, 13), pick(seed, j, 14));
  let t = gust.z - GUST_WAVE_S * h.x;
  if (t < 0.0 || t > LEAF_TRAIL_S) { return v; }
  let d = dir_of(angle);
  let side = vec2f(-d.y, d.x);
  let s = wide / 7.0;
  let start = q.xy + d * (sweep * h.x) + side * (wide * 2.0 * (h.y - 0.5));
  let z0 = (1.0 + 5.0 * h.z) * s;
  let fell = min(t, z0 / LEAF_FALL);
  let z = max(z0 - LEAF_FALL * t, 0.0);
  let carried = (8.0 + 0.1 * throwm) * (0.5 + h.w) * s * leaf_lag(fell, t);
  let g = start + d * (carried + LEAF_WIND * t) + side * (LEAF_WIND * (h.z - 0.5) * t);
  let at = g - vec2f(0.0, MAP_VIEW_K * z);
  let reach = leaf_reach(h, blow.frame.z);
  let quad = placed_m(i, at - reach, at + reach);
  return LeafVertex(quad.pos, quad.px, vec4f(at, leaf_thin(t), f32(seed)), h, t / LEAF_TRAIL_S);
}

@fragment fn fs(v: LeafVertex) -> @location(0) vec4f {
  let p = blow_at(v.px);
  trees_here = trees_at(v.px);
  return ground_cover(leaf_bunch(p, p - v.place.xy, v.h, blow.frame.z, v.place.z, v.place.w, v.decay, LEAF_RGB), v.px);
}
