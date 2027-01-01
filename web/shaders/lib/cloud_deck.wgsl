// A pair of projections of the same cloud_light volume. The high banks carry the
// shape at island scale. A lower, slower layer resolves into scud under a storm.
// Repeat widths in metres. The base and thickness scale with the width.
const CLOUD_HIGH_M = 18800.0;
const CLOUD_LOW_M = 4550.0;
const CLOUD_VIEW_FADE_M = vec2f(CLOUD_NEAR_M_PX, 6.0);
const CLOUD_LOW_FADE_M = vec2f(9.0, 34.0);
const CLOUD_SHEAR = 0.36;
// Fair weather forms and clears in each neighborhood at its own time.
const CLOUD_FORM_S = vec2f(24.0, 36.0);
const CLOUD_CLEAR_S = vec2f(49.0, 64.0);
const CLOUD_DELAY_S = 30.0;
const CLOUD_BANK_SPACING_M = 9800.0;
const CLOUD_BANK_RADIUS = vec2f(0.27, 0.34);
const CLOUD_STORM_RADIUS = 0.35;
// Height of the densest part of the baked volume, as a fraction of tile width.
const CLOUD_BANK_HEIGHT = 0.052;

struct AirCloud { cover: vec4f, shadow: f32 }
struct CloudBanks { phase: f32, fair: f32, storm: f32 }

fn cloud_fair_possible(phase: f32) -> bool {
  return phase > CLOUD_FORM_S.x && phase < CLOUD_CLEAR_S.y + CLOUD_DELAY_S;
}

// Empty space between banks comes from a rim that ends before the cell edge.
// Positions and starting times stay fixed in the same advected frame.
fn cloud_bank(at: vec2f, banks: CloudBanks) -> f32 {
  let p = at / CLOUD_BANK_SPACING_M;
  let bits = lowbias(vec2i(floor(p)), i32(season.air.x) + 5579);
  let centre = 0.5 + 0.29 * (vec2f(byte_of(bits, 0u), byte_of(bits, 1u)) - 0.5);
  let radius = mix(mix(CLOUD_BANK_RADIUS.x, CLOUD_BANK_RADIUS.y, byte_of(bits, 2u)), CLOUD_STORM_RADIUS, banks.storm);
  let offset = (fract(p) - centre) * vec2f(1.0, 1.16);
  let distance2 = dot(offset, offset);
  if (distance2 >= radius * radius) { return 0.0; }
  let time = banks.phase - CLOUD_DELAY_S * byte_of(bits, 3u);
  let ordinary = banks.fair * air_window(time, CLOUD_FORM_S, CLOUD_CLEAR_S);
  return max(ordinary, banks.storm) * (1.0 - ease(0.50 * radius, radius, sqrt(distance2)));
}

fn cloud_layer(flow: vec2f, width: f32, e: f32, banks: CloudBanks) -> vec4f {
  // Find the same bank along the eye and sun paths through its dense middle.
  let height = CLOUD_BANK_HEIGHT * width;
  let seen = cloud_bank(flow + MAP_VIEW.xy * height, banks);
  let shade = cloud_bank(flow + LIGHT.xy * (height / LIGHT.z), banks);
  if (max(seen, shade) <= 0.0) { return vec4f(0.0); }
  // Bend the repeating banks and their shadows together across the wind.
  let tile = flow / width;
  let bank = tile + 0.063 * sin(tile.yx * vec2f(2.23, 3.61));
  let level = max(0.0, log2(e * f32(textureDimensions(cloud_light, 0).x) / width));
  return vec4f(vec3f(seen), shade) * textureSampleLevel(cloud_light, fall_sampler, bank, level);
}

fn air_deck(flow: vec2f, drift: vec2f, climate: f32, storm: f32, flash: f32, phase: f32, far: f32, e: f32) -> AirCloud {
  let zoom = least_e();
  let shown = far * ease(CLOUD_VIEW_FADE_M.x, CLOUD_VIEW_FADE_M.y, zoom);
  let fair = select(0.0, ease(0.04, 0.61, climate), cloud_fair_possible(phase));
  let convection = ease(0.17, 0.64, storm);
  if (shown <= 0.0 || max(fair, convection) <= 0.0) { return AirCloud(vec4f(0.0), 0.0); }
  let banks = CloudBanks(phase, fair, convection);
  let high = cloud_layer(flow, CLOUD_HIGH_M, e, banks);
  let fine = 1.0 - ease(CLOUD_LOW_FADE_M.x, CLOUD_LOW_FADE_M.y, zoom);
  var cloud = high;
  if (fine > 0.0) {
    let low = cloud_layer(flow + CLOUD_SHEAR * drift, CLOUD_LOW_M, e, banks);
    let amount = fine * mix(0.40, 1.0, storm);
    // Each layer lets a different fraction through along the eye and the sun.
    // As the storm builds downwards, a translucent upper sheet reveals the
    // smaller towers beneath. Both banks still intercept the grazing sunlight.
    let upper = (1.0 - 0.58 * storm * fine) * high.rgb;
    let seen = upper + (1.0 - upper.r) * amount * low.rgb;
    cloud = vec4f(seen, high.a + (1.0 - high.a) * amount * low.a);
  }
  let shadow = shown * cloud.a;
  // The sun lights the faces and thin edges. Scattered skylight reaches higher
  // shelves better than low ones. Deep rain clouds absorb most of that light.
  let base = mix(vec3f(0.22, 0.31, 0.45), vec3f(0.052, 0.082, 0.16), storm);
  let sky = mix(vec3f(0.62, 0.64, 0.66), vec3f(0.36, 0.41, 0.55), storm);
  let sun = mix(vec3f(0.88, 0.78, 0.61), vec3f(0.84, 0.84, 0.93), storm);
  let lit = base * cloud.r + sky * cloud.b + sun * cloud.g;
  // Compress the brightest sunlit rims together so their texture and hue
  // survive the display ceiling, even in the opaque cores.
  let peak = max(lit.r, max(lit.g, lit.b));
  let excess = max(peak - 0.78, 0.0);
  let light = lit * (1.0 - excess * excess / ((excess + 0.22) * max(peak, 0.78)));
  // The return stroke illuminates the cloud from within. Light escapes most
  // readily from the thin parts around the channel.
  let pulse = flash * (1.7 * cloud.r - 1.65 * cloud.b + 1.25 * cloud.g) * vec3f(0.68, 0.74, 1.0);
  return AirCloud(shown * vec4f(light + pulse, cloud.r), shadow);
}
