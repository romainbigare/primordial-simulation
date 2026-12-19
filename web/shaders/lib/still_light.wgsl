// The moving water pass (still.wgsl) replaces the light from the time the plate was drawn with the
// light now, weighted by the moving water in the ground pixel. Composition adds plants and shadows.

struct Still {
  // The draw's origin, m (a whole multiple of 1024 m), the metres a pixel of the target takes, and the metres a pixel
  // of the screen takes (the same four numbers as the map's draw, live_map.wgsl `live_map`).
  frame: vec4f,
  // The world's point under the target's first pixel, m from the origin; the metres a square of the world takes, and how
  // far the picture stands between the frame of the world before (0) and the latest (1), which the wind is read at.
  corner: vec4f,
  // The real time now and the real time the picture was drawn at, s (kept modulo `REAL_WRAP_S`).
  time: vec4f,
  // The layer of the plates' colour array the picture is, and the layer of the water arrays its numbers are (a picture of one texture: 0, 0).
  layers: vec4f,
}
@group(0) @binding(4) var<uniform> still: Still;

// The light of the surface the map wrote as its numbers.
struct Lit { now: vec3f, drawn: vec3f }
fn surface_lit(m: Told, at: vec2f, e: f32) -> Lit {
  if (m.kind > 0.5 * (MOTION_STANDING + MOTION_RUNNING)) {
    let down = running_down(m.code);
    let flow = running_flow(m.code);
    return Lit(running_light(running_surface(e, down, flow, 0.0, still.time.x)), running_light(running_surface(e, down, flow, 0.0, still.time.y)));
  }
  let s = standing_of(m.code, m.rest);
  let wind = wind_in(at / still.corner.z, still.corner.w);
  return Lit(standing_light(standing_waves(s, wind, at, e, still.time.x)), standing_light(standing_waves(s, wind, at, e, still.time.y)));
}


// The pixel `px` (of the target, px) of a picture of colour `rgb`, whose water's numbers are `a` and `b`, drawn again at the real time now.
fn still_pixel(px: vec2f, rgb: vec3f, a: vec4f, b: vec4f) -> vec4f {
  let m = motion_read(a, b);
  if (m.w <= 0.0) { return vec4f(rgb, 1.0); }
  pix_origin = still.frame.xy;
  pix_local = still.corner.xy + px * still.frame.z;
  let lit = surface_lit(m, pix_origin + pix_local, still.frame.w);
  let light = unsrgb(unpainted(rgb));
  let moved = painted(srgb(max(light + m.w * (lit.now - lit.drawn), vec3f(0.0))));
  return vec4f(clamp(rgb + (moved - painted(srgb(light))), vec3f(0.0), vec3f(1.0)), 1.0);
}
