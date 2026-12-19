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

// Change in reflected light. The plate already includes terrain shade and display clipping.
// Estimate how much of the original reflection survived both by comparing the stored light
// to the unshaded surface over a grey channel. A bright foam patch drifting out of shadow
// then takes only its own share of the light away, leaving the bed visible.
fn light_change(m: Told, at: vec2f, e: f32, light: vec3f) -> vec3f {
  if (m.kind > 0.5 * (MOTION_STANDING + MOTION_RUNNING)) {
    let now = light_code(running_light(e, m.code, m.kind, still.time.x));
    let drawn = m.rest * m.rest;
    let diffuse = THREAD_DEEP * (1.0 - running_white(m.kind));
    let unshaded = max(m.w * (diffuse + drawn), vec3f(1e-5));
    let share = light / unshaded;
    // Shade is neutral. The darkest channel sets the available light for all three.
    let kept = clamp(min(share.r, min(share.g, share.b)), 0.0, 1.0);
    return m.w * kept * (now * now - drawn);
  }
  let s = standing_of(m.code, m.rest.xy);
  let wind = wind_in(at / still.corner.z, still.corner.w);
  let now = standing_light(standing_waves(s, wind, at, e, still.time.x));
  let drawn = standing_light(standing_waves(s, wind, at, e, still.time.y));
  return m.w * (now - drawn);
}

// The pixel `px` (of the target, px) of a picture of colour `rgb`, whose water's numbers are `a` and `b`, drawn again at the real time now.
fn still_pixel(px: vec2f, rgb: vec3f, a: vec4f, b: vec4f) -> vec4f {
  let m = motion_read(a, b);
  if (m.w <= 0.0) { return vec4f(rgb, 1.0); }
  pix_origin = still.frame.xy;
  pix_local = still.corner.xy + px * still.frame.z;
  let light = unsrgb(unpainted(rgb));
  let change = light_change(m, pix_origin + pix_local, still.frame.w, light);
  let moved = painted(srgb(max(light + change, vec3f(0.0))));
  return vec4f(clamp(rgb + (moved - painted(srgb(light))), vec3f(0.0), vec3f(1.0)), 1.0);
}
