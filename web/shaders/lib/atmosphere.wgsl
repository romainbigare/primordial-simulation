// Mist, clouds and falling weather share the map's wind and one bounded episode.
const AIR_CYCLE_S = 180.0;
const AIR_SEED_PERIOD = f32(NOISE_SIDE);
const AIR_PHASE_SWING_S = 8.0;
const AIR_FORM_S = vec2f(22.0, 46.0);
const AIR_BREAK_S = vec2f(68.0, 135.0);
const AIR_CLEAR_S = vec2f(140.0, 160.0);
const AIR_CLOUD_FORM_S = vec2f(18.0, 48.0);
const AIR_CLOUD_CLEAR_S = vec2f(132.0, 160.0);
const AIR_FALL_FORM_S = vec2f(43.0, 65.0);
const AIR_FALL_CLEAR_S = vec2f(119.0, 151.0);
const AIR_STORM_FORM_S = vec2f(72.0, 93.0);
const AIR_STORM_CLEAR_S = vec2f(122.0, 139.0);
const AIR_BREAK_KEEP = 0.35;
// Actual local relief is compared with its surroundings where the surface is resident.
const AIR_TERRAIN_REACH = 0.35;
const AIR_TERRAIN_HEIGHT = vec2f(-35.0, 80.0);
const AIR_TERRAIN_GAIN = vec2f(0.60, 1.28);
const AIR_CROWN_CLEAR = 0.35;
const AIR_CROWN_SHIFT_PX = 0.75; const AIR_CROWN_SHIFT_M = 0.40;
// The weather translates on fixed axes, centred around the middle of a bank's life.
const AIR_WIND_CENTRE_S = 72.0;
const AIR_SEED_OFFSET = vec2f(23.0, 61.0);
// Metres per noise cell along and across the advection frame.
const AIR_BANK_SCALE = vec2f(96.0, 56.0);
const AIR_CLOUD_SCALE = vec2f(245.0, 175.0);
const AIR_FINE_SCALE = vec2f(28.0, 13.0);
const AIR_FRONT_SCALE = vec2f(175.0, 103.0);
const AIR_SQUALL_SCALE = vec2f(112.0, 18.0);
const AIR_CLOUD_HEIGHT_M = 740.0;
const AIR_CLOUD_LIGHT_M = 190.0;
const AIR_FOG_RIM_M = 48.0;
const AIR_THUNDER_BUILD = vec2f(0.07, 0.27);
const AIR_STRIKE_CELL_M = 2700.0;
const AIR_STRIKE_FROM_S = 80.0;
const AIR_STRIKE_STEP_S = 9.0;
// Lose the branches as they become too small to resolve, retaining the flash.
const AIR_BRANCH_FADE_M = vec2f(4.0, 18.0);

// A wider or denser screen can resolve tiny particles even from very far
// away. Limit close effects by the scene span as well as the pixel footprint.
const AIR_DETAIL_PIXELS = 800.0;
fn air_scale(e: f32) -> f32 {
  return e * max(1.0, max(draw.size.x, draw.size.y) / AIR_DETAIL_PIXELS);
}

struct AirLook {
  mist: f32,
  cloud: f32,
  cover: vec4f,
  mist_tint: vec3f,
  fall: vec3f,
  bolt: vec3f,
}
const AIR_CLEAR = AirLook(0.0, 0.0, vec4f(0.0), vec3f(0.0), vec3f(0.0), vec3f(0.0));

// Month-blended wind east and south, m/s, then fog and cloud suitability, 0..1.
fn air_climate(q: vec2f) -> vec4f {
  return textureSampleLevel(season_tex, plate_colour_sampler, season_uv(q), 3, 0.0);
}

fn air_direction() -> vec2f {
  let angle = 2.0 * PI * fract(season.air.x * 0.61803399 + 0.17);
  return vec2f(cos(angle), sin(angle));
}

// Cloud, mist and fall use the same fixed seeded tile, at different scales.
fn air_pattern(at: vec2f, scale: vec2f, dir: vec2f) -> vec4f {
  let axes = vec2f(dot(at, dir), dot(at, vec2f(-dir.y, dir.x)));
  // Reduce the integral seed shift before adding fine coordinates. Large seeds
  // must not round moving wisps to whole texels.
  let seed = season.air.x % AIR_SEED_PERIOD;
  let uv = (axes / scale + seed * AIR_SEED_OFFSET) / AIR_SEED_PERIOD;
  return textureSampleLevel(fall_noise, fall_sampler, uv, 0.0);
}

// Change the pattern only in the clear interval.
fn air_episode_offset(seconds: f32) -> vec2f {
  let cycle = i32(floor(seconds / AIR_CYCLE_S));
  let bits = lowbias(vec2i(cycle, i32(season.air.x)), 426);
  return vec2f(f32(bits & 1023u), f32((bits >> 10u) & 1023u)) * 97.0;
}

fn air_window(t: f32, starts: vec2f, ends: vec2f) -> f32 {
  return ease(starts.x, starts.y, t) * (1.0 - ease(ends.x, ends.y, t));
}

// Valleys retain fog while nearby crests emerge.
fn air_terrain(at: vec2f) -> f32 {
  if (surface_info.x <= 0.0) { return 1.0; }
  let q = at / season.info.w;
  let local = surface_sample(q, 3).y;
  let offset = vec2f(AIR_TERRAIN_REACH);
  let nearby = 0.5 * (surface_sample(q - offset, 3).y + surface_sample(q + offset, 3).y);
  return mix(AIR_TERRAIN_GAIN.x, AIR_TERRAIN_GAIN.y, ease(AIR_TERRAIN_HEIGHT.x, AIR_TERRAIN_HEIGHT.y, nearby - local));
}

// Low banks retain broad pools, soft billows and illuminated shoulders at the same place.
fn air_fog(at: vec2f, flow: vec2f, dir: vec2f, strength: f32, e: f32) -> vec4f {
  if (strength <= 0.0) { return vec4f(0.0); }
  let fine = 1.0 - ease(12.0, 40.0, e);
  let n = air_pattern(flow, AIR_BANK_SCALE, dir);
  let pool = ease(0.28, 0.65, n.g);
  let billow = mix(0.5, ease(0.29, 0.70, n.b), 1.0 - ease(38.0, 95.0, e));
  var wisp = mix(0.5, ease(0.28, 0.70, n.a), fine);
  if (fine > 0.0) {
    let fibre = air_pattern(flow, AIR_FINE_SCALE, dir).r;
    wisp = mix(wisp, 0.5 * (wisp + ease(0.28, 0.72, fibre)), fine);
  }
  let bank = ease(0.24, 0.83, 0.59 * pool + 0.30 * billow + 0.11 * wisp);
  if (bank <= 0.0) { return vec4f(0.0); }
  let sunward = air_pattern(flow + AIR_FOG_RIM_M * LIGHT.xy, AIR_BANK_SCALE, dir).b;
  let rim = clamp(0.30 + 2.0 * (n.b - sunward) + 0.20 * wisp, 0.0, 1.0);
  let tint = mix(vec3f(0.67, 0.77, 0.84), vec3f(0.94, 0.94, 0.91), rim);
  return vec4f(tint, AIR_MIST_MAX * min(1.0, strength * air_terrain(at)) * bank);
}

fn air_cloud_mass(at: vec2f, dir: vec2f, detail: f32, storm: f32) -> f32 {
  let n = air_pattern(at, AIR_CLOUD_SCALE, dir);
  let mass = 0.45 * n.g + 0.37 * n.b + 0.18 * mix(0.5, n.a, detail);
  return ease(mix(0.45, 0.33, storm), 0.65, mass);
}

struct AirCloud { cover: vec4f, shadow: f32 }
fn air_deck(flow: vec2f, dir: vec2f, strength: f32, storm: f32, e: f32) -> AirCloud {
  if (strength <= 0.0) { return AirCloud(vec4f(0.0), 0.0); }
  let detail = 1.0 - ease(54.0, 110.0, e);
  // Project the same cloud north up the screen and south-east down the sunlight.
  let depth = AIR_CLOUD_HEIGHT_M * (1.0 + 0.35 * storm);
  let deck = flow + vec2f(0.0, MAP_VIEW.y * depth);
  let mass = air_cloud_mass(deck, dir, detail, storm);
  let shade_at = flow + LIGHT.xy * (depth / LIGHT.z);
  let shadow = AIR_CLOUD_MAX * strength * air_cloud_mass(shade_at, dir, detail, storm);
  if (mass <= 0.0) { return AirCloud(vec4f(0.0), shadow); }
  let ahead = air_cloud_mass(deck + LIGHT.xy * AIR_CLOUD_LIGHT_M, dir, detail, storm);
  let dome = clamp(0.62 + 2.1 * (mass - ahead) - 0.15 * mass, 0.0, 1.0);
  let dark = mix(vec3f(0.49, 0.59, 0.70), vec3f(0.19, 0.26, 0.36), storm);
  let lit = mix(vec3f(1.0, 0.98, 0.92), vec3f(0.65, 0.73, 0.81), storm);
  let tint = mix(dark, lit, dome);
  let opacity = strength * mix(0.28 + 0.20 * dome, 0.52, storm) * mass;
  return AirCloud(vec4f(tint * opacity, opacity), shadow);
}

// The return stroke lights only the neighborhood of the strike. Cells taper
// the radiance to zero before their borders.
fn air_strike(at: vec2f, phase: f32, thunder: f32, e: f32, seconds: f32) -> vec3f {
  if (thunder <= 0.13 || phase < AIR_STRIKE_FROM_S) { return vec3f(0.0); }
  let occurrence = (phase - AIR_STRIKE_FROM_S) / AIR_STRIKE_STEP_S;
  let cell = floor(at / AIR_STRIKE_CELL_M);
  let local = at - cell * AIR_STRIKE_CELL_M;
  let cycle = i32(floor(seconds / AIR_CYCLE_S));
  let key = 2003 + i32(season.air.x) + 23 * cycle;
  let bits = lowbias3(vec3i(vec2i(cell), i32(floor(occurrence))), key);
  let age = fract(occurrence) * AIR_STRIKE_STEP_S - 1.3 * byte_of(bits, 0u);
  if (age < 0.0 || age >= 0.80) { return vec3f(0.0); }
  let pulse = ease(0.0, 0.07, age) * (1.0 - ease(0.37, 0.80, age));
  let power = pulse * ease(0.13, 0.53, thunder);
  let strike = AIR_STRIKE_CELL_M * vec2f(0.37 + 0.26 * byte_of(bits, 1u), 0.52 + 0.17 * byte_of(bits, 2u));
  let top = strike + vec2f(160.0 * (byte_of(bits, 3u) - 0.5), -MAP_VIEW.y * (470.0 + 360.0 * byte_of(bits, 3u)));
  let middle = (top + strike) * 0.5;
  let edge = max(abs(local.x / AIR_STRIKE_CELL_M - 0.5), abs(local.y / AIR_STRIKE_CELL_M - 0.5));
  let bounded = 1.0 - ease(0.29, 0.49, edge);
  let glow = (1.0 - ease(90.0, 700.0, length(local - middle))) * 0.21;
  var light = vec3f(0.0, 0.0, glow);
  let reach = vec2f(410.0, 0.56 * (strike.y - top.y) + 85.0);
  let branches = 1.0 - ease(AIR_BRANCH_FADE_M.x, AIR_BRANCH_FADE_M.y, air_scale(e));
  if (branches > 0.0 && all(abs(local - middle) <= reach)) {
    let line = bolt_channels(local, top, strike, i32(bits & 65535u), max(1.15 * e, 1.2));
    light += branches * vec3f(0.92 * line.x, 0.37 * line.y, 0.0);
  }
  return light * power * bounded;
}

struct AirFall { curtain: vec4f, marks: vec3f, thunder: f32 }
const AIR_FALL_CLEAR = AirFall(vec4f(0.0), vec3f(0.0), 0.0);

// Falling weather builds in curtains. Strong cold winds carry powder in finer
// bands, while warm storm cells have darker rain shafts.
fn air_precip(uv: vec2f, at: vec2f, flow: vec2f, dir: vec2f, wind: vec2f, phase: f32, far: f32, e: f32) -> AirFall {
  let fall_time = air_window(phase, AIR_FALL_FORM_S, AIR_FALL_CLEAR_S);
  if (fall_time <= 0.0) { return AIR_FALL_CLEAR; }
  let climate = textureSampleLevel(season_tex, plate_colour_sampler, uv, SEASON_FALL_LAYER, 0.0);
  if (max(max(climate.x, climate.y), max(climate.z, climate.w)) <= 0.0) { return AIR_FALL_CLEAR; }
  let storm_time = air_window(phase, AIR_STORM_FORM_S, AIR_STORM_CLEAR_S);
  let front = air_pattern(flow, AIR_FRONT_SCALE, dir);
  let curtain = ease(0.25, 0.73, 0.64 * front.g + 0.36 * front.b);
  let squall = 0.32 + 0.68 * curtain;
  let tropical = climate.w * tropics(season.globe.yz, at.y / (season.info.z * season.info.w));
  let thunder = ease(AIR_THUNDER_BUILD.x, AIR_THUNDER_BUILD.y, tropical) * storm_time * squall;
  let blizzard = ease(0.08, 0.48, climate.z) * storm_time;
  let rain = max(ease(0.015, 0.74, climate.x) * fall_time * squall, thunder);
  var snow = ease(0.015, 0.68, climate.y) * fall_time * squall;
  var powder = 0.0;
  if (blizzard > 0.0) {
    let bands = air_pattern(flow - 0.65 * wind * (phase - AIR_WIND_CENTRE_S), AIR_SQUALL_SCALE, dir);
    // As the narrowest gusts approach a pixel, show the wider banks
    // carrying them. The powder and the bank travel together.
    let narrow = 0.58 * bands.b + 0.42 * bands.a;
    let broad = 0.64 * bands.g + 0.36 * bands.b;
    let drift = ease(0.26, 0.77, mix(narrow, broad, ease(0.20, 0.85, e / AIR_SQUALL_SCALE.y)));
    powder = blizzard * (0.28 + 0.72 * drift);
    snow = max(snow, blizzard * (0.42 + 0.58 * drift));
  }
  let rain_veil = 0.065 * rain + 0.21 * thunder;
  // A cold deck shades the snowfield. Wind lifts bright ribbons of
  // loose snow across its shadow.
  let ceiling = ease(0.0, 0.52, snow) * 0.44;
  let powder_veil = max(ceiling, 0.46 * powder);
  let haze = rain_veil + (1.0 - rain_veil) * powder_veil;
  let rain_tint = mix(vec3f(0.50, 0.61, 0.68), vec3f(0.22, 0.31, 0.41), thunder);
  let snow_tint = mix(vec3f(0.13, 0.22, 0.34), vec3f(0.91, 0.94, 1.0), powder);
  let tint = rain_tint * rain_veil + snow_tint * (powder_veil * (1.0 - rain_veil));
  return AirFall(far * vec4f(tint, haze), vec3f(rain, snow, blizzard), thunder);
}

fn air_look(at: vec2f, uv: vec2f, climate: vec4f, seconds: f32, e: f32) -> AirLook {
  let phase = season.air.z;
  if (phase < 0.0 || e >= 120.0) { return AIR_CLEAR; }
  let far = 1.0 - ease(80.0, 120.0, e);
  // Slow, independent waves stagger the formation of banks and cloud fields.
  let mist_phase = AIR_PHASE_SWING_S * (0.65 * sin(dot(at, vec2f(0.00125, 0.00068)) + season.air.x * 0.017)
    + 0.35 * sin(dot(at, vec2f(-0.00072, 0.00165)) + season.air.x * 0.029));
  let cloud_phase = AIR_PHASE_SWING_S * (0.65 * sin(dot(at, vec2f(-0.00091, 0.00058)) + season.air.x * 0.023)
    + 0.35 * sin(dot(at, vec2f(0.00070, 0.00115)) + season.air.x * 0.037));
  let mist_t = phase + mist_phase;
  let mist_time = air_window(mist_t, AIR_FORM_S, AIR_CLEAR_S)
    * mix(1.0, AIR_BREAK_KEEP, ease(AIR_BREAK_S.x, AIR_BREAK_S.y, mist_t)) * far;
  let cloud_time = air_window(phase + cloud_phase, AIR_CLOUD_FORM_S, AIR_CLOUD_CLEAR_S) * far;
  if (mist_time <= 0.0 && cloud_time <= 0.0 && (phase <= AIR_FALL_FORM_S.x || phase >= AIR_FALL_CLEAR_S.y)) { return AIR_CLEAR; }
  let dir = air_direction();
  let flow = at - climate.xy * (phase - AIR_WIND_CENTRE_S) + air_episode_offset(seconds);
  let weather = air_precip(uv, at, flow, dir, climate.xy, phase, far, e);
  let storm = weather.thunder;
  let cloud = max(ease(0.04, 0.61, climate.w), storm) * cloud_time;
  let deck = air_deck(flow, dir, cloud, storm, e);
  let mist = air_fog(at, flow, dir, ease(0.04, 0.46, climate.z) * mist_time, e);
  let cover = weather.curtain + (1.0 - weather.curtain.a) * deck.cover;
  let bolt = air_strike(at, phase, storm, e, seconds) * far;
  let shade = min(AIR_CLOUD_MAX, deck.shadow + far * AIR_CLOUD_MAX * max(storm, weather.marks.y));
  let scale = air_scale(e);
  let visibility = vec2f(1.0 - ease(FALL_RAIN_FADE_M.x, FALL_RAIN_FADE_M.y, scale),
                         1.0 - ease(FALL_SNOW_FADE_M.x, FALL_SNOW_FADE_M.y, scale));
  return AirLook(mist.a, shade, cover, mist.rgb, weather.marks * vec3f(visibility, 1.0), bolt);
}

fn air_covering(air: AirLook, crowns: f32) -> vec4f {
  let mist = air.mist * (1.0 - AIR_CROWN_CLEAR * crowns);
  let cover = air.cover + (1.0 - air.cover.a) * vec4f(air.mist_tint * mist, mist);
  // Leave some of the contrast budget for contrasting flakes and drop highlights.
  let cap = AIR_MIST_MAX - 0.27 * air.fall.x;
  return cover * min(1.0, cap / max(cover.a, 1e-4));
}

fn air_paint(colour: vec3f, air: AirLook, cover: vec4f) -> vec3f {
  let ground = colour * (1.0 - air.cloud);
  let light = vec3f(0.70, 0.82, 1.0) * air.bolt.y + vec3f(0.90, 0.96, 1.0) * air.bolt.x;
  return ground * (1.0 - cover.a) + cover.rgb + air.bolt.z * vec3f(0.65, 0.77, 1.0) + light;
}
