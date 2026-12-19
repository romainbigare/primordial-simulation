// uses: draw.wgsl
// Combine independently cached premultiplied layers without a round trip through the CPU.
@group(0) @binding(1) var ground_image: texture_2d<f32>;
@group(0) @binding(2) var grass_image: texture_2d<f32>;
@group(0) @binding(3) var water_image: texture_2d<f32>;
@group(0) @binding(4) var burn_image: texture_2d<f32>;
@group(0) @binding(5) var shadow_image: texture_2d<f32>;
fn layer_over(base: vec3f, layer: vec4f) -> vec3f { return base * (1.0 - layer.a) + layer.rgb; }
@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let p = vec2i(v.px);
  let soil = textureLoad(ground_image, p, 0).rgb;
  let grass = layer_over(soil, textureLoad(grass_image, p, 0));
  let burnt = layer_over(grass, textureLoad(burn_image, p, 0));
  let shaded = burnt * (1.0 - textureLoad(shadow_image, p, 0).r);
  let water = layer_over(shaded, textureLoad(water_image, p, 0));
  return vec4f(water * draw.alpha, draw.alpha);
}
