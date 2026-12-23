// How much the soft picture (web/src/soft-target.ts) covers a pixel of the screen, for a draw that lies under it and must
// keep the ground seen. The texture is a whole number of times narrower and lower than the screen
// (web/src/frame-budget.ts).
@group(0) @binding(46) var soft_tex: texture_2d<f32>;
@group(0) @binding(47) var soft_sampler: sampler;

fn soft_cover(px: vec2f) -> f32 {
  let texels = vec2f(textureDimensions(soft_tex));
  return textureSampleLevel(soft_tex, soft_sampler, px / (texels * round(draw.size.x / texels.x)), 0.0).a;
}

// The most a draw under the soft picture may cover the pixel `px` so that both cover it no more than `most`.
fn room_under(px: vec2f, most: f32) -> f32 {
  let s = soft_cover(px);
  return max(most - s, 0.0) / max(1.0 - s, 1e-3);
}
