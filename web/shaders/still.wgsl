// uses: draw.wgsl water.wgsl style.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl motion.wgsl running.wgsl
// The light pass of the moving water (web/src/beat.ts `Beat`): a picture the map drew, and what the map wrote beside it
// of its moving water (motion.wgsl, two targets of the same size; the plant cover is drawn over the first as over the
// picture, so what it keeps of the water's light shows there, `motion_read`), drawn again with its water's light at the
// real time now. The map drew each surface at the real time it was drawn at; this pass takes that surface's light away
// and puts the surface's light now in its place, over the share of the pixel that is water that moves, and by the
// share of the water's light that shows (a plant's shadow darkens it, a crown hides it). Everything else
// in the pixel (the bed, the plants, the foam, the shade) stays as it was drawn. It touches no other pixel: a pixel
// with no moving water is copied.

@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var motion_a: texture_2d<f32>;
@group(0) @binding(3) var motion_b: texture_2d<f32>;
struct Still {
  // The draw's origin, m (a whole multiple of 1024 m), the metres a pixel of the target takes, and the metres a pixel
  // of the screen takes (the same four numbers as the map's draw, live_map.wgsl `live_map`).
  frame: vec4f,
  // The world's point under the target's first pixel, m from the origin; the metres a square of the world takes, and how
  // far the picture stands between the frame of the world before (0) and the latest (1), which the wind is read at.
  corner: vec4f,
  // The real time now and the real time the picture was drawn at, s (kept modulo `REAL_WRAP_S`).
  time: vec4f,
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

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let texel = vec2i(v.px);
  let rgb = textureLoad(picture, texel, 0).rgb;
  let m = motion_read(textureLoad(motion_a, texel, 0), textureLoad(motion_b, texel, 0));
  if (m.w <= 0.0) { return vec4f(rgb, 1.0); }
  pix_origin = still.frame.xy;
  pix_local = still.corner.xy + v.px * still.frame.z;
  let lit = surface_lit(m, pix_origin + pix_local, still.frame.w);
  // The water's own colour is what the picture shows over `m.t` of it (a plant's shadow darkens it, a crown hides it).
  let water = min(rgb / m.t, vec3f(1.0));
  let light = unsrgb(unpainted(water));
  let moved = painted(srgb(max(light + m.w * (lit.now - lit.drawn), vec3f(0.0))));
  // Only the part of the change that shows moves the picture.
  return vec4f(clamp(rgb + m.t * (moved - painted(srgb(light))), vec3f(0.0), vec3f(1.0)), 1.0);
}
