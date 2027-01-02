// The sun and eye cross the same moving field at different points. The baked
// volume supplies light within each tower. Condensation decides which parts
// of that volume survive, including its outline, on the present wind.
const CLOUD_HIGH_M = 14300.0;
const CLOUD_LOW_M = 5730.0;
const CLOUD_VIEW_FADE_M = vec2f(CLOUD_NEAR_M_PX, 6.0);
const CLOUD_LOW_FADE_M = vec2f(9.0, 34.0);
// Densest height in cloud_light, as a fraction of the upper tile's width.
const CLOUD_BANK_HEIGHT = 0.052;
const CLOUD_FORM_S = vec2f(12.0, 39.0);
const CLOUD_CLEAR_S = vec2f(108.0, 159.0);

struct AirCloud { cover: vec4f, shadow: f32 }

fn cloud_possible(phase: f32) -> bool {
  return phase > CLOUD_FORM_S.x && phase < CLOUD_CLEAR_S.y;
}

// Remove thin parts first. A dry patch eats into a bank until only the
// tallest lobes remain. Preserve the baked light per unit of surviving cloud.
fn cloud_edge(column: vec4f, water: f32, pixel: f32, sun: bool) -> vec3f {
  let mass = select(column.x, column.w, sun);
  let height = select(column.z - 0.43 * mass, 0.0, sun);
  let depth = water - 0.38 * (1.0 - mass) + 0.27 * height;
  let rim = 0.052 + min(0.11, pixel / 900.0);
  let opacity = ease(-rim, rim, depth) * ease(0.09, 0.85, mass);
  if (sun) { return vec3f(opacity, 0.0, 0.0); }
  return vec3f(opacity, column.yz * (opacity / max(0.09, mass)));
}

// Each air parcel moves through a slowly changing region of lift. Upper and
// lower air travel at different speeds. A cross-current curls the lobes and
// exposes fresh edges. All coordinates are in metres until the texture reads.
fn cloud_column(at: vec2f, shift: vec2f, offset: vec2f, phase: f32, storm: f32, fine: f32, e: f32, sun: bool) -> vec3f {
  let source = at + shift * (CLOUD_HIGH_M * CLOUD_BANK_HEIGHT);
  let climate = air_climate(source / season.info.w);
  let build = air_window(phase, CLOUD_FORM_S, CLOUD_CLEAR_S);
  let lift = max(climate.w, 0.98 * storm);
  let potential = 0.73 * lift - 0.65 - 0.66 * (1.0 - build);
  if (potential < -0.49) { return vec3f(0.0); }

  // Accelerate the passage of fronts on the map clock. Limit the local
  // contribution so changes of gust across a ridge don't stretch a cloud flat.
  let t = phase - AIR_WIND_CENTRE_S;
  let wind = clamp(climate.xy, vec2f(-12.0), vec2f(12.0));
  let upper = vec2f(44.0, -11.0) + 1.55 * wind;
  let flow = source + offset - t * upper;
  let front = textureSampleLevel(fall_noise, fall_sampler, (flow - 0.29 * t * upper) / 96300.0, 0.0);
  let water = potential + dot(front.gba - 0.5, vec3f(1.15, 0.48, 0.09));
  if (water < -0.18) { return vec3f(0.0); }

  let curl = textureSampleLevel(fall_noise, fall_sampler, (flow.yx + t * vec2f(19.0, -34.0)) / 32900.0, 0.0);
  let warp = (front.gb - 0.5) * vec2f(1100.0, 310.0) + (curl.gb - 0.5) * vec2f(330.0, 90.0);
  // Small eddies peel material from the rim as the tower rises.
  let eddy = textureSampleLevel(fall_noise, fall_sampler, (flow + warp + t * vec2f(-9.0, 7.0)) / 9900.0, 0.0);
  let edge = water + dot(curl.ba - 0.5, vec2f(0.19, 0.06)) + 0.12 * (eddy.b - 0.5);
  let sculpt = warp + 68.0 * (eddy.ba - 0.5);
  let size = e * f32(textureDimensions(cloud_light, 0).x);
  let high_at = (flow + sculpt) / CLOUD_HIGH_M - shift * CLOUD_BANK_HEIGHT;
  let high = textureSampleLevel(cloud_light, fall_sampler, high_at, max(0.0, log2(size / CLOUD_HIGH_M)));
  var cloud = cloud_edge(high, edge, e, sun);
  if (fine > 0.0 && cloud.x < 0.995) {
    let lower = flow + t * (0.41 * upper - wind) + 0.64 * sculpt;
    let low_at = lower / CLOUD_LOW_M - shift * CLOUD_BANK_HEIGHT;
    let low = textureSampleLevel(cloud_light, fall_sampler, low_at, max(0.0, log2(size / CLOUD_LOW_M)));
    let scud = cloud_edge(low, edge - 0.06, e, sun);
    cloud += (1.0 - cloud.x) * fine * mix(0.70, 1.0, storm) * scud;
  }
  // Fine variations in the direct and scattered light follow the moving eddies.
  cloud.y *= 0.95 + 0.60 * (eddy.b - 0.50);
  cloud.z *= 0.97 + 0.20 * (eddy.a - 0.50);
  return cloud;
}

fn air_deck(at: vec2f, offset: vec2f, storm: f32, flash: f32, phase: f32, far: f32, e: f32) -> AirCloud {
  let zoom = least_e();
  let shown = far * ease(CLOUD_VIEW_FADE_M.x, CLOUD_VIEW_FADE_M.y, zoom);
  if (shown <= 0.0 || !cloud_possible(phase)) { return AirCloud(vec4f(0.0), 0.0); }
  let fine = 1.0 - ease(CLOUD_LOW_FADE_M.x, CLOUD_LOW_FADE_M.y, zoom);
  let cloud = cloud_column(at, MAP_VIEW.xy, offset, phase, storm, fine, e, false);
  let shadow = shown * cloud_column(at, LIGHT.xy / LIGHT.z, offset, phase, storm, fine, e, true).x;
  // The sun lights the faces and thin edges. Scattered skylight reaches higher
  // shelves better than low ones. Deep rain clouds absorb most of that light.
  let base = mix(vec3f(0.184, 0.258, 0.443), vec3f(0.052, 0.082, 0.16), storm);
  let sky = mix(vec3f(0.595, 0.715, 0.80), vec3f(0.36, 0.41, 0.55), storm);
  let sun = mix(vec3f(1.08, 0.93, 0.728), vec3f(0.84, 0.84, 0.93), storm);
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
