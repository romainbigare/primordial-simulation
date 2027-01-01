// A pair of projections of the same cloud_light volume. The high banks carry the
// shape at island scale. A lower, slower layer resolves into scud under a storm.
// Repeat widths in metres. The base and thickness scale with the width.
const CLOUD_HIGH_M = 18800.0;
const CLOUD_LOW_M = 4550.0;
const CLOUD_LOW_FADE_M = vec2f(9.0, 34.0);
const CLOUD_SHEAR = 0.36;

struct AirCloud { cover: vec4f, shadow: f32 }

fn cloud_layer(flow: vec2f, width: f32, e: f32) -> vec4f {
  // Bend the repeating banks and their shadows together across the wind.
  let tile = flow / width;
  let bank = tile + 0.063 * sin(tile.yx * vec2f(2.23, 3.61));
  let level = max(0.0, log2(e * f32(textureDimensions(cloud_light, 0).x) / width));
  return textureSampleLevel(cloud_light, fall_sampler, bank, level);
}

fn air_deck(flow: vec2f, drift: vec2f, strength: f32, storm: f32, flash: f32, e: f32) -> AirCloud {
  if (strength <= 0.0) { return AirCloud(vec4f(0.0), 0.0); }
  let high = cloud_layer(flow, CLOUD_HIGH_M, e);
  let fine = 1.0 - ease(CLOUD_LOW_FADE_M.x, CLOUD_LOW_FADE_M.y, e);
  var cloud = high;
  if (fine > 0.0) {
    let low = cloud_layer(flow + CLOUD_SHEAR * drift, CLOUD_LOW_M, e);
    let amount = fine * mix(0.40, 1.0, storm);
    // Each layer lets a different fraction through along the eye and the sun.
    // As the storm builds downwards, a translucent upper sheet reveals the
    // smaller towers beneath. Both banks still intercept the grazing sunlight.
    let upper = (1.0 - 0.58 * storm * fine) * high.rgb;
    let seen = upper + (1.0 - upper.r) * amount * low.rgb;
    cloud = vec4f(seen, high.a + (1.0 - high.a) * amount * low.a);
  }
  let shadow = strength * cloud.a;
  // The sun lights the faces and thin edges. Scattered skylight reaches higher
  // shelves better than low ones. Deep rain clouds absorb most of that light.
  let base = mix(vec3f(0.22, 0.31, 0.45), vec3f(0.052, 0.082, 0.16), storm);
  let sky = mix(vec3f(0.62, 0.64, 0.66), vec3f(0.36, 0.41, 0.55), storm);
  let sun = mix(vec3f(0.88, 0.78, 0.61), vec3f(0.84, 0.84, 0.93), storm);
  let light = base * cloud.r + sky * cloud.b + sun * cloud.g;
  // The return stroke illuminates the cloud from within. Light escapes most
  // readily from the thin parts around the channel.
  let pulse = flash * (1.7 * cloud.r - 1.65 * cloud.b + 1.25 * cloud.g) * vec3f(0.68, 0.74, 1.0);
  return AirCloud(strength * vec4f(light + pulse, cloud.r), shadow);
}
