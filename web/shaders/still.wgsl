// uses: draw.wgsl water.wgsl style.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl motion.wgsl running.wgsl still_light.wgsl
// The light pass of the moving water over a plate (web/src/beat.ts `Beat.light`): the plate is a layer of the plates' colour array, its water's numbers are a layer of each of
// the two water arrays (web/src/plate-arrays.ts); the pass is drawn into the plates' scratch and copied into another layer of the colour array (plate_copy.wgsl), which the screen
// shows in place of the plate while the water moves. The plate's alpha, its season byte (lib/season.wgsl), passes through. See lib/still_light.wgsl.

@group(0) @binding(1) var picture: texture_2d_array<f32>;
@group(0) @binding(2) var motion_a: texture_2d_array<f32>;
@group(0) @binding(3) var motion_b: texture_2d_array<f32>;

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let texel = vec2i(v.px);
  let plate = i32(still.layers.x + 0.5);
  let water = i32(still.layers.y + 0.5);
  // (The plate's alpha, what the season changes of the texel, lib/season.wgsl, comes with its colour.)
  let c = textureLoad(picture, texel, plate, 0);
  return vec4f(still_pixel(v.px, c.rgb, textureLoad(motion_a, texel, water, 0), textureLoad(motion_b, texel, water, 0)).rgb, c.a);
}
