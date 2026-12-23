// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl lay.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl
// The trunks a flood broke (web/src/log-live.ts), on the live layer: one quad a log, its foot and length along its axis,
// tipping, floating or lying, with the plate of roots it tore up at its foot and its shadow on the ground. Lit by the
// slope it lies on as the bodies are, hidden by the trees that stand in front of it (lib/trees_read.wgsl) and shaded by
// their shadows.

// Of each log (a row) three texels: the map square of its foot and the metres into it; the unit vector (east, south)
// from its foot to its top, its length as seen from above and its width, m; how far it has tipped over (1: lying),
// whether it floats (1) and the slope of the ground under it (rise over run, east and south).
@group(0) @binding(46) var log_tex: texture_2d<f32>;

// The share a trunk narrows toward its top; the root plate this many times the trunk's width across, its soil and the
// bark (linear); the shadow's reach over the trunk's width and depth; the water a floating trunk is half under.
const LOG_TAPER = 0.35; const LOG_ROOT = 2.4; const LOG_SOIL = vec3f(0.075, 0.052, 0.035); const LOG_BARK = vec3f(0.17, 0.12, 0.08);
const LOG_SHADOW_OFF = 0.8; const LOG_SHADOW = 0.45; const LOG_WET = vec3f(0.035, 0.09, 0.1); const LOG_FOAM = vec3f(0.55, 0.6, 0.62);
// Under `LOG_LEAST_PX` long a log is not drawn; it comes in whole by `LOG_WHOLE_PX`.
const LOG_LEAST_PX = 1.0; const LOG_WHOLE_PX = 3.0;

struct LogAt {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // The foot (m from the target's corner) and the axis.
  @location(1) @interpolate(flat) axis: vec4f,
  // Length, width, tip, afloat.
  @location(2) @interpolate(flat) size: vec4f,
  @location(3) @interpolate(flat) light: vec3f,
}

fn root_m(length_m: f32, width: f32) -> f32 { return max(0.5 * LOG_ROOT * width, min(0.3, 0.12 * length_m)); }

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> LogAt {
  let a = textureLoad(log_tex, vec2i(0, i32(n)), 0);
  let b = textureLoad(log_tex, vec2i(1, i32(n)), 0);
  let c = textureLoad(log_tex, vec2i(2, i32(n)), 0);
  let foot = view_metres(a.xy, a.zw);
  let e = view_mpp();
  let pad = root_m(b.z, b.w) + LOG_SHADOW_OFF * b.w + 2.0 * e;
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let p = foot + b.xy * mix(-pad, b.z + pad, corner.x) + vec2f(-b.y, b.x) * mix(-pad, pad, corner.y);
  let px = p / e;
  var v: LogAt;
  v.pos = vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0);
  v.px = px;
  v.axis = vec4f(foot, b.xy);
  v.size = vec4f(b.z, b.w, c.x, c.y);
  v.light = relief_tint(vec3f(1.0), relief_light(hill_shade(c.zw, EXAGGERATE)));
  return v;
}

// How much of a pixel `e` m wide the trunk covers at `s` m along it and `c` m across.
fn trunk_cover(s: f32, c: f32, size: vec4f, e: f32) -> f32 {
  let r = trunk_radius(s, size, e);
  let along = clamp(s / e + 0.5, 0.0, 1.0) * clamp((size.x - s) / e + 0.5, 0.0, 1.0);
  return clamp((r - abs(c)) / e + 0.5, 0.0, 1.0) * along * clamp(size.y / e, 0.85, 1.0);
}

fn trunk_radius(s: f32, size: vec4f, e: f32) -> f32 {
  // (From far one even line: the taper shows only where the trunk's width does.)
  return 0.5 * max(size.y, e) * (1.0 - LOG_TAPER * shows_at(size.y, e) * clamp(s / max(size.x, e), 0.0, 1.0));
}

@fragment fn fs(v: LogAt) -> @location(0) vec4f {
  let e = view_mpp();
  let p = v.px * e;
  let d = p - v.axis.xy;
  let u = v.axis.zw;
  let perp = vec2f(-u.y, u.x);
  let s = dot(d, u);
  let c = dot(d, perp);
  let fade = ease(LOG_LEAST_PX, LOG_WHOLE_PX, v.size.x / e);
  let trees = trees_at(v.px);
  // (Its place on the pixel's line: what stands south of it hides it.)
  let seen = (1.0 - trees_hide(trees, v.axis.y + u.y * clamp(s, 0.0, v.size.x) - p.y)) * fade;
  let afloat = v.size.w > 0.5;
  var dst = vec4f(0.0);
  var shade = trees.shade;
  if (!afloat) {
    let off = d - vec2f(LOG_SHADOW_OFF * v.size.y * v.size.z);
    shadow(&dst, &shade, LOG_SHADOW * trunk_cover(dot(off, u), dot(off, perp), v.size, e) * seen);
  }
  // The plate of roots and soil, up once the tree is half over.
  let plate = root_m(v.size.x, v.size.y);
  let up = ease(0.5, 1.0, v.size.z) * clamp((plate - length(d)) / e + 0.5, 0.0, 1.0) * clamp(2.0 * plate / e, 0.0, 1.0);
  if (up > 0.0) { over(&dst, LOG_SOIL * (0.6 + 0.8 * noise(d / max(0.3 * plate, e), 11).x) * v.light, up * seen); }
  let cover = trunk_cover(s, c, v.size, e);
  if (cover > 0.0) {
    let r = trunk_radius(s, v.size, e);
    // (Its round side and its bark show as its width does; from far it is one quiet dark line.)
    let near = shows_at(v.size.y, e);
    let side = clamp(c / r, -1.0, 1.0) * near;
    let lambert = dot(vec3f(perp * side, sqrt(1.0 - side * side)), LIGHT) / LIGHT.z;
    let grain = mix(0.5, noise(vec2f(s / max(1.5 * v.size.y, e), c / max(0.2 * v.size.y, e)), 12).x, near);
    var rgb = LOG_BARK * (0.7 + 0.6 * grain) * clamp(0.6 + 0.4 * lambert, 0.3, 1.7) * v.light;
    // (Half under: its sides lie in the water, a line of foam along them.)
    if (afloat) {
      rgb = mix(rgb, LOG_WET, 0.65 * ease(0.45, 0.85, abs(side)));
      rgb = mix(rgb, LOG_FOAM, 0.6 * ease(0.8, 1.0, abs(side)));
    }
    over(&dst, rgb, cover * seen);
  }
  if (dst.a <= 0.0) { return vec4f(0.0); }
  return vec4f(painted(srgb(dst.rgb / dst.a)), 1.0) * dst.a;
}
