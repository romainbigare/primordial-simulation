// A river carries the wave texture downstream. Two copies travel forward half a cycle apart
// (Vlachos 2010). Each fades smoothly to zero, with zero derivative, before its offset resets.
// A whole number of cycles in REAL_WRAP_S keeps the page clock's wrap continuous. Centring
// the travel on peak weight limits shear between fast and slow water round bends.
const FLOW_CYCLES = 1024.0;
// Successive patches start at distinct locations. The shift spans a whole
// number of texture repeats at the clock wrap, on each axis of each band.
const FLOW_SHIFT = vec2f(379.0, 631.0) / FLOW_CYCLES;
// Pool speed and the extra speed of a riffle and a steep reach, m/s.
const PACE_POOL = 0.48; const PACE_ROUGH = 0.35; const PACE_FAST = 0.8;
// Mean square slopes of a pool and of a riffle. The three bands share the variance,
// with most of the energy in the middle wavelengths, less in the broad swells.
const POOL_MSS = 0.008; const RIFFLE_MSS = 0.032;
const ROLL_POWER = vec3f(0.34, 0.55, 0.11);
const ROLL_M = vec3f(ROLL_SHORTEST_M, sqrt(ROLL_SHORTEST_M * ROLL_LONGEST_M), ROLL_LONGEST_M);
// A low pass along the flow keeps fine ripples from flickering between light passes.
// The blur length is the distance travelled in this many seconds.
const RIPPLE_EXPOSURE_S = 0.055;

// The motion targets hold direction, roughness and speed as bytes, and the share of
// white water in the running interval of the kind byte. The map reads those same bytes.
fn running_coded(down: vec2f, flow: vec3f) -> vec3f {
  return vec3f(quant(fract(atan2(down.y, down.x) / TAU)), quant(flow.x), quant(flow.z));
}
fn running_kind(white: f32) -> f32 { return quant(mix(MOTION_RUNNING, 1.0, clamp(white, 0.0, 1.0))); }
fn running_white(kind: f32) -> f32 { return (kind - MOTION_RUNNING) / (1.0 - MOTION_RUNNING); }

// A white patch breaks into bubbles as far as its lace resolves. At a wake's edge
// the contrast fades with the foam, so no whole white dots appear at once.
const FOAM_SOFT = 0.16;
fn foam_lace(e: f32, drift: vec2f, white: f32) -> f32 {
  let lace = foam_read(e, drift);
  if (lace.x < 0.0) { return white; }
  let cut = 1.0 - white;
  let front = smoothstep(cut - FOAM_SOFT, cut + FOAM_SOFT, lace.x);
  let strength = shows_at(FOAM_LACE_M, e) * smoothstep(0.0, FOAM_SOFT, white);
  return mix(white, front * (0.5 + lace.y), strength);
}

// Sky light reflected by the facets that face the sun, in units of a pool's rms slope.
const GLINT_SLOPES = vec2f(0.45, 2.2); const GLINT_SKY = 0.105;
// The three spare bytes of the motion targets carry the original moving light. Square-root
// encoding gives the dark water more levels. Light values are relative to diffuse white.
fn light_code(rgb: vec3f) -> vec3f { return round(255.0 * sqrt(clamp(rgb, vec3f(0.0), vec3f(1.0)))) / 255.0; }

// The moving light reflected and scattered by running water. The fixed water colour
// and bed show through the unbroken fraction. A beat only evaluates this at time t.
fn running_light(e: f32, code: vec3f, kind: f32, t: f32) -> vec3f {
  let down = vec2f(cos(TAU * code.x), sin(TAU * code.x));
  let velocity = down * (PACE_POOL + PACE_ROUGH * code.y + PACE_FAST * code.z);
  let cycle = vec2f(0.0, 0.5) + FLOW_CYCLES * t / REAL_WRAP_S;
  let phase = fract(cycle);
  let offset_a = fract(floor(cycle.x) * FLOW_SHIFT);
  let offset_b = fract((floor(cycle.y) - 0.5) * FLOW_SHIFT);
  let weight = smoothstep(vec2f(0.0), vec2f(1.0), 1.0 - abs(2.0 * phase - 1.0));
  let slide = velocity * (REAL_WRAP_S / FLOW_CYCLES);
  let a = (phase.x - 0.5) * slide;
  let b = (phase.y - 0.5) * slide;
  var g = vec2f(0.0);
  var shown = 0.0;
  if (models_ready()) {
    for (var k = 0; k < rolled(3); k++) {
      let visible = shows_at(ROLL_M[k], e);
      if (visible <= 0.0) { continue; }
      let side = WAVE_PEAK * ROLL_M[k];
      let angle = f32(k) * WAVE_TURN;
      let r = mat2x2f(cos(angle), sin(angle), -sin(angle), cos(angle));
      let uv = lat(r * (1.0 / side), vec2f(0.0)).f;
      let along = r * down * (max(e, length(velocity) * RIPPLE_EXPOSURE_S) / side);
      let across = r * vec2f(-down.y, down.x) * (e / side);
      let u = textureSampleGrad(detail_tex, detail_sampler, uv - r * a / side + offset_a, WATER_FROM, along, across).xy;
      let v = textureSampleGrad(detail_tex, detail_sampler, uv - r * b / side + offset_b, WATER_FROM, along, across).xy;
      let slopes = weight.x * (u - 0.5) + weight.y * (v - 0.5);
      g += visible * sqrt(ROLL_POWER[k]) * (transpose(r) * slopes);
      shown += visible * visible * ROLL_POWER[k];
    }
  }
  let mss = mix(POOL_MSS, RIFFLE_MSS, code.y);
  g *= (2.0 * WAVE_RANGE) * sqrt(0.5 * mss / dot(weight, weight));
  let tilt = dot(g, normalize(LIGHT.xy)) / sqrt(0.5 * POOL_MSS);
  let glint = GLINT_SKY * SKY * smoothstep(GLINT_SLOPES.x, GLINT_SLOPES.y, tilt);
  let reflected = painted_reflection(g, mss * (1.0 - shown)) + glint;
  let white = running_white(kind);
  if (white <= 0.0) { return reflected; }
  let foam = weight.x * foam_lace(e, a - offset_a * FOAM_TEX_M, white) + weight.y * foam_lace(e, b - offset_b * FOAM_TEX_M, white);
  return reflected * (1.0 - white) + foam * FOAM_RGB;
}
