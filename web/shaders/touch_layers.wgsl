// uses: draw.wgsl
// The first texel of the first layer of an array of textures, read and kept nowhere (web/src/gpu.ts `HeldGpu.touch`): a draw that reads a texture makes the
// card hold it, so an array is read once when it is made, and no draw of the map first reads it in a gesture. A flat texture is read by `plate_copy`.

@group(0) @binding(1) var picture: texture_2d_array<f32>;

@fragment fn fs(v: Varying) -> @location(0) vec4f { return textureLoad(picture, vec2i(v.px), 0, 0); }
