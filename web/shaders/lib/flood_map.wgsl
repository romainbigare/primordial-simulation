// The flood's standing sheet on the map: a pond of muddy water with the flood's debris and foam (lib/flood.wgsl). It reads
// the photographs of the small waves and the debris through the map's detail strip (tex.wgsl), the debris as the
// sticks of the dark mud's photograph.

fn water_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  if (!models_ready()) { return vec4f(0.5, 0.5, 0.5, 1.0); }
  let g = e / side;
  return textureSampleGrad(detail_tex, detail_sampler, way * q / side, WATER_FROM + layer, way * vec2f(g, 0.0), way * vec2f(0.0, g));
}
// The debris' flecks, as colours that `flood_body` reads back to light (its `pow(.., 2.2)` and gain 4).
fn surge_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  if (!models_ready()) { return vec4f(0.1, 0.08, 0.05, 1.0); }
  let g = e / side;
  let c = photo(DARK_MUD_TEX, way * q / side, way * vec2f(g, 0.0), way * vec2f(0.0, g));
  return vec4f(pow(c * 0.25, vec3f(1.0 / 2.2)), 1.0);
}

// A standing sheet is a shallow, very muddy pond (colour.wgsl: the lake's optics with the flood's load, its small waves
// damped): over it lie what a flood has and a pond lacks, sparse mats of debris and sticks, and foam.
// The silt's warmth over the lake's grey-blue optics.
const FLOOD_TINT = vec3f(1.25, 1.0, 0.72);
fn flood_over_water(water: vec3f, p: Spot) -> vec3f {
  let shallow = 1.0 - ease(0.1, 1.0, p.depth);
  let clump = noise(p.at / 9.0, NOISE_K + 44).x + 0.4 * noise(p.at / 2.5, NOISE_K + 45).x;
  let sticks = dot(surge_at(p.at, DEBRIS_M, 2, p.e, mat2x2f(1.0, 0.0, 0.0, 1.0)).rgb, vec3f(1.0 / 3.0));
  let mats = ease(0.6, 1.0, clump) * (0.3 + 0.7 * shallow) * shows_at(2.5, p.e);
  let rgb = mix(water * FLOOD_TINT, FLOOD_GAP_RGB * (1.0 + 6.0 * sticks), 0.8 * mats);
  return flood_lines(rgb, p.at, p.depth, p.e, 0.1, mats);
}
