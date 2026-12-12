// uses: draw.wgsl water.wgsl style.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl motion.wgsl running.wgsl still_light.wgsl
// The light pass of the moving water over a picture of its own texture (web/src/beat.ts `Beat.draw`): see lib/still_light.wgsl.

@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var motion_a: texture_2d<f32>;
@group(0) @binding(3) var motion_b: texture_2d<f32>;

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let texel = vec2i(v.px);
  return still_pixel(v.px, textureLoad(picture, texel, 0).rgb, textureLoad(motion_a, texel, 0), textureLoad(motion_b, texel, 0));
}
