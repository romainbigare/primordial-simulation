// Moving air presents climate and terrain. A seeded prevailing breeze moves each bank through a clear-bounded episode;
// two short windows blend the bounded contribution of the local simulated wind.
const AIR_NOISE_PERIOD_M = 262144.0; const AIR_FLOW_S = 48.0; const AIR_CYCLE_S = 180.0;
const AIR_PHASE_SWING_S = 5.0; const AIR_FORM_S = vec2f(30.0, 60.0); const AIR_CLEAR_S = vec2f(90.0, 147.0);
const AIR_CLOUD_FORM_S = vec2f(24.0, 52.0); const AIR_CLOUD_CLEAR_S = vec2f(85.0, 145.0);
const AIR_MIST_ALPHA = 0.46; const AIR_CLOUD_DARK = 0.16;
const AIR_MIST_COLOUR = vec3f(0.83, 0.89, 0.91);
const AIR_CROWN_SHIFT_PX = 0.75; const AIR_CROWN_SHIFT_M = 0.40;
const AIR_SEED_OFFSET = vec2f(23.0, 61.0);
const AIR_BREEZE_M_S = 8.0; const AIR_LOCAL_M_S = 2.0;
const AIR_BANK_SCALE = vec2f(950.0, 430.0); const AIR_WISP_SCALE = vec2f(450.0, 150.0);
const AIR_CLOUD_SCALE = vec2f(1800.0, 900.0);
const AIR_WISP_TURN = 0.38; const AIR_WISP_SPEED = 1.4; const AIR_BANK_BEND_M = 420.0;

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
fn air_breeze(wind: vec2f) -> vec2f {
  let local = wind * min(1.0, AIR_LOCAL_M_S / max(length(wind), 1e-4));
  return AIR_BREEZE_M_S * air_direction() + local;
}
fn air_noise(at: vec2f, octave: f32) -> f32 {
  return textureSampleLevel(fall_noise, fall_sampler, (at + season.air.x * AIR_SEED_OFFSET) * (octave / AIR_NOISE_PERIOD_M), 0.0).r;
}
// A noise cell has one feature across it. Turning into the prevailing wind and scaling each axis makes long banks.
fn air_pattern_turned(at: vec2f, scale: vec2f, turn: f32) -> f32 {
  let base = air_direction();
  let dir = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn)) * base;
  let across = vec2f(-dir.y, dir.x);
  let p = vec2f(dot(at, dir), dot(at, across)) * (1024.0 / scale);
  return air_noise(p, 1.0);
}
fn air_pattern(at: vec2f, scale: vec2f) -> f32 { return air_pattern_turned(at, scale, 0.0); }
// Reset the episode only in the fully clear interval. A new seed offset prevents the same bank returning each cycle.
fn air_episode_at(at: vec2f, phase: f32, seconds: f32, speed: f32) -> vec2f {
  let cycle = i32(floor(seconds / AIR_CYCLE_S));
  let bits = lowbias(vec2i(cycle, i32(season.air.x)), 426);
  let offset = vec2f(f32(bits & 1023u), f32((bits >> 10u) & 1023u)) * 97.0;
  return at - air_direction() * (speed * phase) + offset;
}
// The two residual wind windows reset under zero weight, while the prevailing breeze carries both continuously.
fn air_bank(at: vec2f, wind: vec2f, seconds: f32) -> f32 {
  let a = fract(seconds / AIR_FLOW_S);
  let b = fract(a + 0.5);
  let weight = 0.5 - 0.5 * cos(6.2831853 * a);
  let local = wind * min(1.0, AIR_LOCAL_M_S / max(length(wind), 1e-4));
  return mix(air_pattern(at - local * (AIR_FLOW_S * b), AIR_BANK_SCALE), air_pattern(at - local * (AIR_FLOW_S * a), AIR_BANK_SCALE), weight);
}
fn air_envelope(at: vec2f, phase: f32, form: vec2f, clear: vec2f) -> f32 {
  let offset = AIR_PHASE_SWING_S * sin(dot(at, vec2f(0.00012, 0.00007)) + season.air.x * 0.017);
  let t = phase + offset;
  return ease(form.x, form.y, t) * (1.0 - ease(clear.x, clear.y, t));
}
struct AirLook { mist: f32, cloud: f32 }
fn air_look(at: vec2f, climate: vec4f, seconds: f32, e: f32) -> AirLook {
  let phase = season.air.z;
  if (phase < 0.0 || e >= 120.0 || (climate.z <= 0.0 && climate.w <= 0.0)) { return AirLook(0.0, 0.0); }
  let far = 1.0 - ease(80.0, 120.0, e);
  let mist_time = air_envelope(at, phase, AIR_FORM_S, AIR_CLEAR_S) * far;
  let cloud_time = air_envelope(at, phase, AIR_CLOUD_FORM_S, AIR_CLOUD_CLEAR_S) * far;
  var mist = 0.0;
  var cloud = 0.0;
  if (climate.w > 0.0 && cloud_time > 0.0) {
    let n = air_pattern(air_episode_at(at, phase, seconds, 1.35 * AIR_BREEZE_M_S), AIR_CLOUD_SCALE);
    cloud = AIR_CLOUD_DARK * climate.w * cloud_time * smoothstep(0.50, 0.75, n);
  }
  let fog_place = smoothstep(0.06, 0.65, climate.z);
  if (fog_place > 0.0 && mist_time > 0.0) {
    let flow = air_episode_at(at, phase, seconds, AIR_BREEZE_M_S);
    let fine = 1.0 - ease(16.0, 48.0, e);
    var wisp = 0.5;
    if (fine > 0.0) {
      // The finer strands turn and travel at another speed. Their low frequency bends the broad bank across the wind.
      let wisps = air_episode_at(at, phase, seconds, AIR_WISP_SPEED * AIR_BREEZE_M_S);
      wisp = mix(0.5, air_pattern_turned(wisps, AIR_WISP_SCALE, AIR_WISP_TURN), fine);
    }
    let dir = air_direction();
    let across = vec2f(-dir.y, dir.x);
    let bank = air_bank(flow + across * ((wisp - 0.5) * AIR_BANK_BEND_M), climate.xy, seconds);
    let threshold = mix(0.61, 0.33, mist_time);
    let upper = mix(0.84, 0.90, mist_time);
    let shape = smoothstep(threshold, upper, 0.72 * bank + 0.28 * wisp);
    mist = AIR_MIST_ALPHA * fog_place * mist_time * shape * (0.65 + 0.7 * wisp);
  }
  return AirLook(mist, cloud);
}
