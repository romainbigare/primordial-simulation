// Mist and cloud shadow follow the local wind, terrain and a clear-bounded visual episode.
const AIR_CYCLE_S = 180.0;
// Tile width in texels and the period of the seed offset in these coordinates.
const AIR_TILE_SIDE = f32(NOISE_SIDE * FALL_NOISE_CELL);
const AIR_SEED_PERIOD = f32(NOISE_SIDE) * AIR_TILE_SIDE;
const AIR_PHASE_SWING_S = 8.0;
// The bank breaks into a thinner veil over a minute, clear before the global reset.
const AIR_FORM_S = vec2f(22.0, 46.0); const AIR_BREAK_S = vec2f(68.0, 135.0);
const AIR_CLEAR_S = vec2f(140.0, 160.0);
const AIR_CLOUD_FORM_S = vec2f(18.0, 48.0); const AIR_CLOUD_CLEAR_S = vec2f(132.0, 160.0);
const AIR_BREAK_KEEP = 0.35;
// Actual local relief is compared with its surroundings, where the surface texture exists.
const AIR_TERRAIN_REACH = 0.35; const AIR_TERRAIN_HEIGHT = vec2f(-35.0, 80.0);
const AIR_TERRAIN_GAIN = vec2f(0.55, 1.15);
const AIR_MIST_COLOUR = vec3f(0.73, 0.81, 0.87);
// Sunlit wisps take a warmer tint. Crowns rise above some of the ground mist.
const AIR_MIST_LIGHT = vec3f(0.24, 0.16, 0.11);
const AIR_CROWN_CLEAR = 0.35;
const AIR_CROWN_SHIFT_PX = 0.75; const AIR_CROWN_SHIFT_M = 0.40;
const AIR_SEED_OFFSET = vec2f(23.0, 61.0);
// Centre local displacement near the middle of the mist episode.
const AIR_WIND_CENTRE_S = 72.0;
// Metres per noise cell along and across the wind.
const AIR_BANK_SCALE = vec2f(92.0, 52.0);
const AIR_CLOUD_SCALE = vec2f(1800.0, 900.0);
const AIR_FINE_SCALE = vec2f(28.0, 13.0);

// Month-blended wind east and south, m/s, then mist and cloud suitability, 0..1.
fn air_climate(q: vec2f) -> vec4f {
  let size = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x -= floor(at.x / size.x) * size.x; }
  return textureSampleLevel(season_tex, plate_colour_sampler, (at + 1.0) / (size + 2.0), 3, 0.0);
}
fn air_direction() -> vec2f {
  let angle = 6.2831853 * fract(season.air.x * 0.61803399 + 0.17);
  return vec2f(cos(angle), sin(angle));
}
// Cloud shadow and mist use a fixed seeded tile at different scales.
fn air_pattern(at: vec2f, scale: vec2f, dir: vec2f) -> vec4f {
  let axes = vec2f(dot(at, dir), dot(at, vec2f(-dir.y, dir.x)));
  let uv = (axes * (AIR_TILE_SIDE / scale) + season.air.x * AIR_SEED_OFFSET) / AIR_SEED_PERIOD;
  return textureSampleLevel(fall_noise, fall_sampler, uv, 0.0);
}
// Reset the episode only in the fully clear interval. A new seed offset prevents the same bank returning each cycle.
fn air_episode_offset(seconds: f32) -> vec2f {
  let cycle = i32(floor(seconds / AIR_CYCLE_S));
  let bits = lowbias(vec2i(cycle, i32(season.air.x)), 426);
  return vec2f(f32(bits & 1023u), f32((bits >> 10u) & 1023u)) * 97.0;
}
// A bank thins gradually into remaining strands before it clears.
fn air_envelope(t: f32) -> f32 {
  return ease(AIR_FORM_S.x, AIR_FORM_S.y, t) * mix(1.0, AIR_BREAK_KEEP, ease(AIR_BREAK_S.x, AIR_BREAK_S.y, t))
    * (1.0 - ease(AIR_CLEAR_S.x, AIR_CLEAR_S.y, t));
}
fn air_cloud_envelope(t: f32) -> f32 {
  return ease(AIR_CLOUD_FORM_S.x, AIR_CLOUD_FORM_S.y, t) * (1.0 - ease(AIR_CLOUD_CLEAR_S.x, AIR_CLOUD_CLEAR_S.y, t));
}
// Valleys retain mist while nearby crests emerge, using resident ground height rather than a named biome.
fn air_terrain(at: vec2f) -> f32 {
  if (surface_info.x <= 0.0) { return 1.0; }
  let q = at / season.info.w;
  let local = surface_sample(q, 3).y;
  let offset = vec2f(AIR_TERRAIN_REACH);
  let nearby = 0.5 * (surface_sample(q - offset, 3).y + surface_sample(q + offset, 3).y);
  return mix(AIR_TERRAIN_GAIN.x, AIR_TERRAIN_GAIN.y, smoothstep(AIR_TERRAIN_HEIGHT.x, AIR_TERRAIN_HEIGHT.y, nearby - local));
}
struct AirLook { mist: f32, cloud: f32, light: f32 }
fn air_look(at: vec2f, climate: vec4f, seconds: f32, e: f32) -> AirLook {
  let phase = season.air.z;
  if (phase < 0.0 || e >= 120.0 || (climate.z <= 0.0 && climate.w <= 0.0)) { return AirLook(0.0, 0.0, 0.0); }
  let far = 1.0 - ease(80.0, 120.0, e);
  // Independent smooth 3–9 km undulations stagger the valley mist and the clouds.
  let mist_phase = AIR_PHASE_SWING_S * (0.65 * sin(dot(at, vec2f(0.00125, 0.00068)) + season.air.x * 0.017)
    + 0.35 * sin(dot(at, vec2f(-0.00072, 0.00165)) + season.air.x * 0.029));
  let cloud_phase = AIR_PHASE_SWING_S * (0.65 * sin(dot(at, vec2f(-0.00091, 0.00058)) + season.air.x * 0.023)
    + 0.35 * sin(dot(at, vec2f(0.00070, 0.00115)) + season.air.x * 0.037));
  let mist_time = air_envelope(phase + mist_phase) * far;
  let cloud_time = air_cloud_envelope(phase + cloud_phase) * far;
  if (max(mist_time, cloud_time) <= 0.0) { return AirLook(0.0, 0.0, 0.0); }
  // A fixed seeded frame avoids rotating the world coordinates as local wind changes.
  let dir = air_direction();
  let flow = at - climate.xy * (phase - AIR_WIND_CENTRE_S) + air_episode_offset(seconds);
  var mist = 0.0;
  var cloud = 0.0;
  var light = 0.0;
  if (climate.w > 0.0 && cloud_time > 0.0) {
    let n = air_pattern(flow, AIR_CLOUD_SCALE, dir).r;
    cloud = AIR_CLOUD_MAX * climate.w * cloud_time * smoothstep(0.50, 0.75, n);
  }
  let fog_place = smoothstep(0.06, 0.65, climate.z);
  if (fog_place > 0.0 && mist_time > 0.0) {
    let pattern = air_pattern(flow, AIR_BANK_SCALE, dir).gba;
    let pool = pattern.x;
    let billow = mix(0.5, smoothstep(0.34, 0.68, pattern.y), 1.0 - ease(28.0, 70.0, e));
    let fine = 1.0 - ease(10.0, 32.0, e);
    var wisps = mix(0.5, smoothstep(0.32, 0.68, pattern.z), fine);
    // The fine scale is read only while a pixel can resolve it.
    if (fine > 0.0) {
      let detail = air_pattern(flow, AIR_FINE_SCALE, dir).r;
      wisps = mix(wisps, 0.5 * (wisps + smoothstep(0.30, 0.70, detail)), fine);
    }
    let shape = smoothstep(0.34, 0.95, 0.58 * pool + 0.28 * billow + 0.14 * wisps);
    mist = AIR_MIST_MAX * clamp(fog_place * air_terrain(at), 0.0, 1.0) * mist_time * shape;
    light = fine * wisps * (0.45 + 0.55 * billow);
  }
  return AirLook(mist, cloud, light);
}
