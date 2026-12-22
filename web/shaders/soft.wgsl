// uses: draw.wgsl
// The soft target laid over the screen through a smooth filter (web/src/soft-target.ts), premultiplied.

@group(0) @binding(46) var soft_tex: texture_2d<f32>;
@group(0) @binding(47) var soft_sampler: sampler;

@fragment fn fs(v: Varying) -> @location(0) vec4f { return textureSample(soft_tex, soft_sampler, v.uv); }
