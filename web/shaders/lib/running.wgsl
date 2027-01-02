// The screen samples a pair of bands of the same wave field in world metres. Their
// wavelengths are fourfold apart. At each handover the surviving band keeps its scale,
// position, velocity and phase. About six pixels per dominant wavelength leave room for
// its shorter ripples. Up close keep a share of the next swell under those ripples.
const ROLL_PX = 6.5; const ROLL_FIRST = 0.27;
// Open water loses its moving light by this many metres per pixel (land.ts WATER_SHOWS_E).
const SEA_LAST_E = 75.0;
// Velocities of short ripples and longer rolls relative to the river's current.
const STREAM_DRIFT = vec2f(0.8, 1.16);
// Wind waves travel at a speed proportional to the square root of their wavelength.
// The plate holds the speed at this wavelength, m. Beyond a swell the pattern is wind.
const WIND_REFERENCE_M = 0.8;
// The shortest wave field renews this many times in one wrap of the page clock.
// Whole texture shifts per wrap on each axis give successive fields different origins.
const ROLL_CYCLES = 2048.0; const ROLL_SHIFT = vec2f(379.0, 631.0);
// Sample the shared noise field over this many wave tiles (a power of two).
// Its slow channels group waves into sets. The finer ones break up crests.
const ROLL_PATCH = 128;
// Turn each wavelength away from its neighbours by this many radians.
const ROLL_TURN = 1.13;
// Fade when this fraction of a peak wavelength passes the pixel in one frame.
const ROLL_TRAVEL = vec2f(0.18, 0.5);

// Slopes in the world's axes and light convergence over its mean. Two fields travel
// half a cycle apart (Vlachos 2010). Each fades with zero derivative before resetting.
// A quarter turn between them prevents alignment at particular speeds. Unit length
// weights keep the variance of independent waves steady through the crossing.
const RIPPLE_AXIS = vec2f(0.38, 1.62);
fn current_band(k: f32, e: f32, velocity: vec2f, open: f32, clock: f32, dt: f32, basis: mat2x2f) -> vec3f {
  let scale = exp2(k);
  let wave = ROLL_SHORTEST_M * scale * scale;
  let side = WAVE_PEAK * wave;
  let drift = mix(STREAM_DRIFT.x, STREAM_DRIFT.y, saturate(0.5 * k));
  let wind = sqrt(min(wave, SEA_WAVE.y) / WIND_REFERENCE_M);
  let pace = velocity * mix(drift, wind, open);
  let travel = length(pace) * dt;
  let shown = 1.0 - smoothstep(ROLL_TRAVEL.x, ROLL_TRAVEL.y, travel / wave);
  if (shown == 0.0) { return vec3f(0.0); }
  let footprint = sqrt(e * e + travel * travel) / side;
  let dx = vec2f(footprint, 0.0);
  let dy = dx.yx;

  let angle = ROLL_TURN * k;
  let axis = vec2f(cos(angle), sin(angle));
  // Stretch stream reflections along the current. Apply the same basis
  // to position and travel, then turn the light back into world space.
  let turn = mat2x2f(axis, vec2f(-axis.y, axis.x));
  let r = turn * basis;
  let cell = lat(r * (1.0 / side), vec2f(0.0));
  // Keep the fractional position precise even on a large map. These coordinates
  // wrap only where the noise itself wraps. The two travelling samples share
  // the displacement so a crest keeps its shape while crossing a tile edge.
  let patch_at = (vec2f(cell.i & vec2i(ROLL_PATCH - 1)) + cell.f) / f32(ROLL_PATCH);
  let field = textureSampleLevel(fall_noise, fall_sampler, patch_at, 0.0) - 0.5;
  let warp = vec2f(0.75 * field.b + 0.065 * field.r, 0.31 * field.a - 0.42 * field.b);
  let uv = cell.f + warp;
  let cycles = ROLL_CYCLES / scale;
  let stagger = 0.80 * field.g + 0.30 * field.b;
  let cycle = vec2f(0.0, 0.5) + (clock * cycles + stagger);
  let phase = fract(cycle);
  let weight = normalize(smoothstep(vec2f(0.0), vec2f(1.0), 1.0 - abs(2.0 * phase - 1.0)));
  let slide = (r * pace) * (REAL_WRAP_S / (side * cycles));
  let a = uv - (phase.x - 0.5) * slide;
  let b = uv - (phase.y - 0.5) * slide;
  let shift = ROLL_SHIFT / cycles;
  let u = textureSampleGrad(detail_tex, detail_sampler, a + fract(floor(cycle.x) * shift), WATER_FROM, dx, dy).rgb;
  let v = textureSampleGrad(detail_tex, detail_sampler, vec2f(-b.y, b.x) + fract(floor(cycle.y) * shift), WATER_FROM, dx, dy).rgb;
  let slopes = weight.x * (u.xy - 0.5) + weight.y * (v.yx - 0.5) * vec2f(1.0, -1.0);
  let focus = dot(weight, vec2f(u.z, v.z) * CAUSTIC_RANGE - 1.0);
  // Long, sheltered troughs separate groups of steeper, glinting waves.
  let group = smoothstep(-0.22, 0.24, field.g + 0.55 * field.b);
  let strength = mix(1.0, mix(0.57, 1.14, group), open);
  return shown * strength * vec3f((transpose(turn) * slopes) * (2.0 * WAVE_RANGE), focus);
}

// Display contrast of the reflected sky, from a quiet pool to a riffle, and the
// extra sun on steep facets. Subtract the mean highlight from unit rms slopes.
const ROLL_SKY = vec2f(0.013, 0.032); const ROLL_SUN = 0.131;
// The wind aligns the slopes of open-water wavelets with its own direction.
const WIND_SLOPE_ALIGN = 0.55;
const ROLL_SKY_LIMIT = 2.0; const ROLL_GLINT = vec2f(1.37, 2.04); const ROLL_GLINT_MEAN = 0.039;
// Slopes in the moving texture are normalized. Scale them to the facing of a steep
// wavelet, then give the aligned facets a narrow sun disc inside a softer rim.
const FACET_SLOPE = 0.46;
const FACET_WIDTH = vec2f(0.89, 0.52);
const FACET_RIM = 0.082; const FACET_CORE = 0.395; const FACET_MEAN = 0.018;
const FACET_LAST_E = vec2f(1.8, 10.0);
// Contrast of foam in a breaking wave and inside a white patch. Converging
// wavelets gather the bubbles. The plate supplies the mean coverage of each wake.
const BREAK_CONTRAST = 0.39; const WHITE_CONTRAST = 0.045; const FOAM_TILT = 0.2;

// The sun shows where a facet reflects it up toward the map's eye. Convergence
// in the same wave field clusters the brightest points along moving crests.
fn wave_sun(slope: vec2f, sunward: vec2f, facing: f32, focus: f32) -> f32 {
  let half_slope = length(LIGHT.xy) / ((1.0 + LIGHT.z) * FACET_SLOPE);
  let crosswise = dot(slope, vec2f(-sunward.y, sunward.x));
  let error = vec2f(facing - half_slope, crosswise) / FACET_WIDTH;
  let off = dot(error, error);
  let rim = 1.0 - smoothstep(0.06, 1.0, off);
  let core = 1.0 - smoothstep(0.0, 0.23, off);
  let crest = mix(0.50, 1.0, smoothstep(-0.5, 0.75, focus));
  return FACET_RIM * rim + FACET_CORE * crest * core - FACET_MEAN;
}

// Moving light in display space about the plate's mean. The two mip footprints
// include both the pixel and the distance the waves travel between draws.
fn current_light(e: f32, velocity: vec2f, rough: f32, white: f32, open: f32, direct: f32, t: f32, dt: f32) -> vec3f {
  let creek = 1.0 - smoothstep(0.25 * ROLL_LONGEST_M, 0.75 * ROLL_LONGEST_M, e);
  let sea = 1.0 - smoothstep(0.25 * SEA_LAST_E, SEA_LAST_E, e);
  let shown = mix(creek, sea, open);
  if (shown <= 0.0) { return vec3f(0.0); }
  // Once a full swell is smaller than a few pixels, let the mip filter
  // merge its slopes into the mean light already stored on the plate.
  let last = 0.5 * log2(SEA_WAVE.y / ROLL_SHORTEST_M);
  let level = clamp(0.5 * log2(e * ROLL_PX / ROLL_SHORTEST_M), ROLL_FIRST, last);
  let k = floor(level);
  let share = fract(level);
  let weight = normalize(vec2f(1.0 - share, share));
  let clock = fract(t / REAL_WRAP_S);
  // Both wavelengths travel through the same current. Compute its
  // anisotropy once. The open sea has an identity transform.
  let speed = length(velocity);
  let flow = velocity / max(speed, 1e-5);
  let stretch = (1.0 - open) * smoothstep(0.0, 0.34, speed);
  let axes = mix(vec2f(1.0), RIPPLE_AXIS, stretch);
  let basis = mat2x2f(axes.y, 0.0, 0.0, axes.y) + (axes.x - axes.y) * mat2x2f(flow * flow.x, flow * flow.y);
  let fine = current_band(k, e, velocity, open, clock, dt, basis);
  var broad = vec3f(0.0);
  if (share > 0.0) { broad = current_band(k + 1.0, e, velocity, open, clock, dt, basis); }
  let g = weight.x * fine + weight.y * broad;
  var slope = g.xy;
  if (open > 0.0) {
    let wind = velocity / max(speed, 1e-6);
    slope = mix(slope, wind * dot(slope, wind), open * WIND_SLOPE_ALIGN);
  }
  let sunward = normalize(LIGHT.xy);
  let facing = dot(-slope, sunward);
  let sky = clamp(facing, -ROLL_SKY_LIMIT, ROLL_SKY_LIMIT) * mix(ROLL_SKY.x, ROLL_SKY.y, rough);
  var sun = ROLL_SUN * (smoothstep(ROLL_GLINT.x, ROLL_GLINT.y, facing) - ROLL_GLINT_MEAN);
  let facets = open * (1.0 - smoothstep(FACET_LAST_E.x, FACET_LAST_E.y, air_scale(e)));
  if (facets > 0.0 && season.air.w > 0.0) { sun = mix(sun, wave_sun(slope, sunward, facing, g.z), facets); }
  // The moving wave bands supply both the illuminated lip and its cool
  // underside. Only small areas where the bands agree catch a pale stroke.
  let lip = smoothstep(0.82, 1.62, facing) * smoothstep(0.67, 1.22, g.z);
  let glint = mix(sun, max(sun, 0.31), lip) * mix(1.31, 1.0, open);
  let reflection = SKY * sky + SUN * (direct * glint);
  let lace = clamp(g.z + FOAM_TILT * facing, -1.0, 1.0);
  let foam = white * (WHITE_CONTRAST + BREAK_CONTRAST * (1.0 - white)) * lace;
  return shown * ((1.0 - white) * reflection + foam);
}
