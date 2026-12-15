// uses: draw.wgsl
// A texture copied texel for texel into the target (web/src/beat.ts `Beat.light`): the light pass of the water reads a layer of the plates' colour array
// and so cannot draw into another layer of that array, which a pass never does while it reads from it; it draws into a texture of its own and this puts the
// texture's texels in the layer.

@group(0) @binding(1) var picture: texture_2d<f32>;

@fragment fn fs(v: Varying) -> @location(0) vec4f { return textureLoad(picture, vec2i(v.px), 0); }
