// uses: draw.wgsl
// The first texel of a flat texture, read and kept nowhere (web/src/gpu.ts `HeldGpu.touch`): a draw that reads a texture makes the card hold it, so a texture
// is read once when it is made, and no draw of the map first reads it in a gesture. An array is read by `touch_layers`.

@group(0) @binding(1) var picture: texture_2d<f32>;

@fragment fn fs(v: Varying) -> @location(0) vec4f { return textureLoad(picture, vec2i(v.px), 0); }
