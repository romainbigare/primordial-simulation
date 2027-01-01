// uses: draw.wgsl water.wgsl
// The map has a fixed eye and sun. Project a periodic volume along both once, storing
// opacity, direct light, sky light (both premultiplied) and the shadow on the ground.
@group(0) @binding(10) var fall_noise: texture_2d<f32>;
@group(0) @binding(11) var fall_sampler: sampler;

// The banks scale as a whole. Base height and thickness are in tile widths,
// so the eye and sun rays start on the same ground texel at every scale.
// Heights within the slab run from 0 at the base to 1.
const CLOUD_BASE = 0.033;
const CLOUD_DEPTH = 0.046;
const CLOUD_STEPS = 18;
// Optical depth through a full column. The ground also gets diffuse skylight.
const CLOUD_EXTINCTION = 12.0;
const SHADOW_EXTINCTION = 4.0;

// Two oblique sections of the noise cross at different rates with height. Broad banks
// carry smaller rounded lobes. The last octave frays the edges of each lobe.
fn density(p: vec3f) -> f32 {
  let a = textureSampleLevel(fall_noise, fall_sampler, p.xy + p.z * vec2f(-0.002, -0.007), 0.0);
  let b = textureSampleLevel(fall_noise, fall_sampler, p.yx * 2.0 + p.z * vec2f(0.049, -0.023), 0.0);
  let billow = 0.46 * a.g + 0.27 * b.g + 0.18 * a.b + 0.105 * b.b + 0.075 * a.a;
  let height = p.z - 0.42;
  let envelope = 0.56 + 0.91 * height * height;
  return ease(envelope - 0.046, envelope + 0.055, billow) * ease(0.0, 0.16, p.z) * (1.0 - ease(0.88, 1.0, p.z));
}

// The short steps catch a sunlit fringe. Increasing the step into the distance
// lets higher towers shelter the next bank. Thin parts scatter light into the shade.
fn sunlight(p: vec3f) -> f32 {
  let ray = LIGHT * vec3f(CLOUD_DEPTH, CLOUD_DEPTH, 1.0);
  let depth = 0.10 * density(p + ray * 0.07) + 0.21 * density(p + ray * 0.21)
    + 0.38 * density(p + ray * 0.50) + 0.66 * density(p + ray * 1.02)
    + 0.90 * density(p + ray * 1.94);
  return exp(-CLOUD_EXTINCTION * depth);
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let uv = v.px / draw.size;
  let view = uv + MAP_VIEW.xy * CLOUD_BASE;
  let sun = LIGHT.xy / LIGHT.z;
  let ground = uv + sun * CLOUD_BASE;
  var seen = vec3f(0.0);
  var shade = 0.0;
  let step = 1.0 / f32(CLOUD_STEPS);
  for (var i = 0; i < rolled(CLOUD_STEPS); i++) {
    let z = 1.0 - (f32(i) + 0.5) * step;
    let p = vec3f(view + MAP_VIEW.xy * (z * CLOUD_DEPTH), z);
    let d = density(p);
    if (d > 0.0 && seen.x < 0.995) {
      let hit = (1.0 - seen.x) * (1.0 - exp(-d * CLOUD_EXTINCTION * step));
      seen += hit * vec3f(1.0, sunlight(p), z);
    }
    // The long, grazing ray takes twice as many samples to keep stripes out
    // of the penumbra.
    let lo = z - 0.25 * step;
    let hi = z + 0.25 * step;
    shade += density(vec3f(ground + sun * (lo * CLOUD_DEPTH), lo))
      + density(vec3f(ground + sun * (hi * CLOUD_DEPTH), hi));
  }
  return vec4f(seen, 1.0 - exp(-shade * step * 0.5 * SHADOW_EXTINCTION));
}
