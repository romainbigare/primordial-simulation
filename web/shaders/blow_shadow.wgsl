// uses: draw.wgsl live_view.wgsl placed.wgsl air_blow.wgsl
// The shadows of Stomp and Flick laid on the ground: the picture that holds, at each pixel, the darkest of what casts
// there (blow_boot.wgsl, blow_soil.wgsl; web/src/air-blow.ts), over the draw's rectangle, the screen's pixel for pixel.

@group(0) @binding(50) var shade_tex: texture_2d<f32>;

@fragment fn fs(v: Varying) -> @location(0) vec4f { return vec4f(0.0, 0.0, 0.0, SHADOW_DARK * textureLoad(shade_tex, vec2i(v.px), 0).r); }
