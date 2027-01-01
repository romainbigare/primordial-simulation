// A pair of projections of the same cloud_light volume. The high banks carry the
// shape at island scale. A lower, slower layer resolves into scud under a storm.
const CLOUD_HIGH_M = vec2f(18800.0, 620.0); // repeat width, base height
const CLOUD_LOW_M = vec2f(4550.0, 310.0);
const CLOUD_LOW_FADE_M = vec2f(9.0, 34.0);
const CLOUD_SHEAR = 0.36;

struct AirCloud { cover: vec4f, shadow: f32 }

fn cloud_layer(flow: vec2f, size: vec2f, e: f32) -> vec4f {
  // The bake starts its two rays on the base plane. Continue both to the ground.
  // A slow bend across the wind breaks up repeats on a wide map. Both paths
  // use this same displacement before separating with height.
  let tile = flow / size.x;
  let bank = tile + 0.063 * sin(tile.yx * vec2f(2.23, 3.61));
  let view = bank + MAP_VIEW.xy * (size.y / size.x);
  let sun = bank + LIGHT.xy * (size.y / (size.x * LIGHT.z));
  // Filter both projections to the same ground footprint.
  let level = max(0.0, log2(e * f32(textureDimensions(cloud_light, 0).x) / size.x));
  let light = textureSampleLevel(cloud_light, fall_sampler, view, level).rgb;
  let shade = textureSampleLevel(cloud_light, fall_sampler, sun, level).a;
  return vec4f(light, shade);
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
