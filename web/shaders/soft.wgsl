// uses: draw.wgsl
// The soft target laid over the screen through a smooth filter (web/src/soft-target.ts), premultiplied, covering no
// pixel more than the draw's alpha.

@group(0) @binding(46) var soft_tex: texture_2d<f32>;
@group(0) @binding(47) var soft_sampler: sampler;

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let c = textureSample(soft_tex, soft_sampler, v.uv);
  return c * min(draw.alpha / max(c.a, 1e-4), 1.0);
}
