// What lies on or just over the ground (the dust, the leaves, a splash's ring), over the shadows of Stomp and Flick
// (lib/air_blow.wgsl). The shadows are one picture, at each pixel the darkest of all that casts there (red, 0..1: the draws
// keep the greater), laid on the ground before these (blow_shadow.wgsl); what lies over them is mixed with their dark in
// linear light, as one surface.

@group(0) @binding(50) var shade_tex: texture_2d<f32>;

// `c` (premultiplied, linear light) at the pixel `px`, under the trees, as it is drawn over the screen with the shadow laid:
// the two show as their mix in light would.
fn ground_cover(c: vec4f, px: vec2f) -> vec4f {
  let own = min(c.a * behind_trees(0.0, 0.0), COVER_MOST);
  let dark = SHADOW_DARK * textureLoad(shade_tex, vec2i(px), 0).r;
  let both = min(own + (1.0 - own) * dark, COVER_MOST);
  return vec4f(srgb(c.rgb * own / max(c.a * both, 1e-4)) * both, own);
}
