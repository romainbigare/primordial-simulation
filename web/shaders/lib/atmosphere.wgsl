// Moving air presents climate and terrain. A seeded prevailing breeze moves each bank through a clear-bounded episode;
// local simulated wind adds a bounded displacement over each episode.
const AIR_CYCLE_S = 180.0;
// Tile width in texels and the period of the seed offset in these coordinates.
const AIR_TILE_SIDE = f32(NOISE_SIDE * FALL_NOISE_CELL);
const AIR_SEED_PERIOD = f32(NOISE_SIDE) * AIR_TILE_SIDE;
const AIR_PHASE_SWING_S = 5.0; const AIR_FORM_S = vec2f(30.0, 60.0); const AIR_CLEAR_S = vec2f(90.0, 147.0);
const AIR_CLOUD_FORM_S = vec2f(24.0, 52.0); const AIR_CLOUD_CLEAR_S = vec2f(85.0, 145.0);
const AIR_MIST_ALPHA = 0.57; const AIR_CLOUD_DARK = 0.16;
const AIR_MIST_COLOUR = vec3f(0.73, 0.81, 0.87);
// Sunlit wisps take a warmer tint. Crowns rise above some of the ground mist.
const AIR_MIST_LIGHT = vec3f(0.24, 0.16, 0.11);
const AIR_CROWN_CLEAR = 0.35;
const AIR_CROWN_SHIFT_PX = 0.75; const AIR_CROWN_SHIFT_M = 0.40;
const AIR_SEED_OFFSET = vec2f(23.0, 61.0);
const AIR_BREEZE_M_S = 8.0; const AIR_LOCAL_M_S = 2.0;
// Centre local displacement near the middle of the mist episode.
const AIR_WIND_CENTRE_S = 72.0;
// Metres per noise cell along and across the wind.
const AIR_BANK_SCALE = vec2f(92.0, 52.0);
const AIR_CLOUD_SCALE = vec2f(1800.0, 900.0);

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
// The same prevailing breeze and bounded response to the local wind move plants and air.
fn air_local_wind(wind: vec2f) -> vec2f {
  return wind * min(1.0, AIR_LOCAL_M_S / max(length(wind), 1e-4));
}
fn air_breeze(wind: vec2f) -> vec2f {
  return AIR_BREEZE_M_S * air_direction() + air_local_wind(wind);
}
// Both cloud shadow and mist use the same wind-aligned, seeded tile at different scales.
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
fn air_envelope(t: f32, form: vec2f, clear: vec2f) -> f32 {
  return ease(form.x, form.y, t) * (1.0 - ease(clear.x, clear.y, t));
}
struct AirLook { mist: f32, cloud: f32, light: f32 }
fn air_look(at: vec2f, climate: vec4f, seconds: f32, e: f32) -> AirLook {
  let phase = season.air.z;
  if (phase < 0.0 || e >= 120.0 || (climate.z <= 0.0 && climate.w <= 0.0)) { return AirLook(0.0, 0.0, 0.0); }
  let far = 1.0 - ease(80.0, 120.0, e);
  let t = phase + AIR_PHASE_SWING_S * sin(dot(at, vec2f(0.00012, 0.00007)) + season.air.x * 0.017);
  let mist_time = air_envelope(t, AIR_FORM_S, AIR_CLEAR_S) * far;
  let cloud_time = air_envelope(t, AIR_CLOUD_FORM_S, AIR_CLOUD_CLEAR_S) * far;
  let dir = air_direction();
  let offset = air_episode_offset(seconds);
  var mist = 0.0;
  var cloud = 0.0;
  var light = 0.0;
  if (climate.w > 0.0 && cloud_time > 0.0) {
    let n = air_pattern(at - dir * (1.35 * AIR_BREEZE_M_S * phase) + offset, AIR_CLOUD_SCALE, dir).r;
    cloud = AIR_CLOUD_DARK * climate.w * cloud_time * smoothstep(0.50, 0.75, n);
  }
  let fog_place = smoothstep(0.06, 0.65, climate.z);
  if (fog_place > 0.0 && mist_time > 0.0) {
    let flow = at - dir * (AIR_BREEZE_M_S * phase) + offset;
    let local = air_local_wind(climate.xy) * (phase - AIR_WIND_CENTRE_S);
    let pattern = air_pattern(flow - local, AIR_BANK_SCALE, dir).gba;
    // A wide pool holds a thin veil and nested billows; small wisps fade before they alias.
    let pool = pattern.x;
    let billow = mix(0.5, smoothstep(0.34, 0.68, pattern.y), 1.0 - ease(28.0, 70.0, e));
    let fine = 1.0 - ease(10.0, 32.0, e);
    let wisps = mix(0.5, smoothstep(0.32, 0.68, pattern.z), fine);
    let shape = smoothstep(0.34, 0.95, 0.58 * pool + 0.28 * billow + 0.14 * wisps);
    mist = AIR_MIST_ALPHA * fog_place * mist_time * shape;
    light = fine * wisps * (0.45 + 0.55 * billow);
  }
  return AirLook(mist, cloud, light);
}
