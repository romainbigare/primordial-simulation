// Particles in two overlapping depth bands. The bands use world lattices with
// fixed seeds and fade with viewing scale, so neither a pan nor a plate edge
// drags the fall across the map.
const FALL_NEAR_CELL_M = 0.65;
const FALL_DEPTH_STEP = 4.0;
const FALL_BAND_PX = 28.0;
// Stop switching to new particle scales once a close view has pulled back.
// Existing marks then shrink with the ground until only the curtains remain.
// Last lattice levels for drops and flakes, then fades in metres per pixel.
const FALL_LAST_RAIN_BAND = 3.0;
const FALL_LAST_SNOW_BAND = 2.0;
const FALL_CRYSTAL_FADE_M = vec2f(0.38, 0.85);
const FALL_RAIN_FADE_M = vec2f(1.6, 3.2);
const FALL_SNOW_FADE_M = vec2f(0.8, 1.9);
const FALL_TIME_CENTRE_S = 90.0;

fn air_streak(p: vec2f, way: vec2f, size: f32, pixel: f32) -> vec2f {
  let along = dot(p, way);
  let across = abs(dot(p, vec2f(way.y, -way.x)));
  let half_len = 0.16 + 0.13 * size;
  let tail = ease(-half_len, 0.48 * half_len, along);
  let head = 1.0 - ease(0.62 * half_len, half_len + pixel, along);
  let width = max(0.008 + 0.005 * size, 0.52 * pixel);
  let core = 1.0 - ease(0.0, width + 0.5 * pixel, across);
  let blur = 1.0 - ease(width, width + pixel, across);
  return vec2f(core, 0.24 * blur) * (tail * head);
}

fn air_crystal(p: vec2f, size: f32, pixel: f32, turn: vec2f, detail: f32) -> vec2f {
  let d = length(p);
  let radius = 0.048 + 0.12 * size;
  let bright = 1.0 - ease(radius * 0.42, radius + 0.6 * pixel, d);
  // A soft, offset underside gives a flake depth without outlining a circle.
  let underside = length(p + LIGHT.xy * (0.32 * radius));
  let edge = 0.42 * (1.0 - ease(0.3 * radius, radius + pixel, underside));
  let resolved = detail * ease(1.35 * pixel, 2.65 * pixel, radius);
  if (resolved <= 0.0 || d > radius + pixel) { return vec2f(bright, edge); }
  let q = abs(vec2f(dot(p, turn), dot(p, vec2f(turn.y, -turn.x))));
  let spoke = min(q.y, abs(0.8660254 * q.x - 0.5 * q.y));
  let arms = (1.0 - ease(0.0, radius * 0.14 + 0.57 * pixel, spoke)) *
    (1.0 - ease(0.82 * radius, radius + 0.45 * pixel, d));
  return vec2f(mix(bright, max(arms, bright * 0.47), resolved), edge);
}

fn air_fall_band(band: f32, wind: vec2f, clock: f32, e: f32, weight: f32, blowing: f32, snow: bool) -> vec2f {
  let spacing = FALL_NEAR_CELL_M * pow(FALL_DEPTH_STEP, band);
  let drift = clamp(wind, vec2f(-20.0), vec2f(20.0));
  let plane = turned_map(1.0);
  let rain = vec2f(0.09 + 0.085 * drift.x, 1.65 + 0.065 * drift.y);
  // Fine powder follows the gust across the view instead of dropping vertically.
  let streak = mix(rain, 0.24 * drift + vec2f(0.0, 0.22), blowing);
  let way = plane * select(streak, vec2f(0.12, 0.62) + mix(0.09, 0.27, blowing) * drift, snow);
  let dir = way / max(length(way), 1e-3);
  let flutter = select(vec2f(0.0), vec2f(0.16 * sin(clock * 1.8 + band), 0.06 * cos(clock * 2.7)), snow);
  let l = lat(plane * (1.0 / spacing), -way * clock + plane * flutter);
  let key = 3809 + i32(band) * 109 + select(0, 912, snow) + i32(season.air.x);
  let bits = lowbias(l.i, key);
  let present = ease(0.0, 0.25, weight * 1.15 - byte_of(bits, 0u));
  if (present <= 0.0) { return vec2f(0.0); }
  let jitter = vec2f(byte_of(bits, 1u), byte_of(bits, 2u)) - 0.5;
  let p = l.f - (0.5 + select(0.68, 0.58, snow) * jitter);
  let size = byte_of(bits, 3u);
  let pixel = min(e / spacing, 0.10);
  if (!snow) {
    let rim = min(min(l.f.x, l.f.y), min(1.0 - l.f.x, 1.0 - l.f.y));
    return present * (0.58 + 0.53 * size) * ease(0.0, 0.06, rim) * air_streak(p, dir, size, pixel);
  }
  if (dot(p, p) > 0.30 * 0.30) { return vec2f(0.0); }
  let spin_phase = clock * 2.2 + 8.0 * size;
  let heading = 2.0 * PI * size + 0.45 * sin(spin_phase);
  let turn = vec2f(cos(heading), sin(heading));
  let detail = 1.0 - ease(FALL_CRYSTAL_FADE_M.x, FALL_CRYSTAL_FADE_M.y, air_scale(e));
  let flake = air_crystal(p, size, pixel, turn, detail);
  let spin = mix(0.72, 1.0, abs(sin(spin_phase)));
  return present * spin * flake;
}

fn air_fall_marks(amount: f32, wind: vec2f, e: f32, blowing: f32, snow: bool, depth: f32) -> vec2f {
  if (amount <= 0.0) { return vec2f(0.0); }
  let last = select(FALL_LAST_RAIN_BAND, FALL_LAST_SNOW_BAND, snow || blowing > 0.0);
  let zoom = clamp(log2(max(e * FALL_BAND_PX / FALL_NEAR_CELL_M, 1.0)) / log2(FALL_DEPTH_STEP), 0.0, last);
  let band = floor(zoom) + log2(depth) / log2(FALL_DEPTH_STEP);
  let share = ease(0.0, 1.0, fract(zoom));
  let clock = season.air.z - FALL_TIME_CENTRE_S;
  var marks = (1.0 - share) * air_fall_band(band, wind, clock, e, amount, blowing, snow);
  if (share > 0.0) {
    marks += share * air_fall_band(band + 1.0, wind, clock, e, amount, blowing, snow);
  }
  return marks;
}

// The light and darker edges read on both snow and shadow. Keep within the
// remaining atmospheric opacity after clouds and low air.
fn air_fall_paint(colour: vec3f, fall: vec3f, wind: vec2f, e: f32, cover: vec4f) -> vec3f {
  var rain = air_fall_marks(fall.x, wind, e, 0.0, false, 1.0);
  // Distant drops fill the gaps between the nearer streaks. In a blizzard
  // this second sheet becomes a denser spray of windblown powder.
  if (fall.x > 0.0) {
    rain += 0.8 * air_fall_marks(fall.x, wind, e, 0.0, false, 0.52);
  }
  let snow = air_fall_marks(fall.y, wind, e, fall.z, true, 1.0);
  var spray = vec2f(0.0);
  if (fall.z > 0.0 && fall.y > 0.0) {
    spray = fall.z * air_fall_marks(fall.y, wind, e, 1.0, false, 0.35);
  }
  let bright = 0.66 * rain.x + snow.x + 0.84 * spray.x;
  let shade = 0.32 * rain.y + 0.30 * spray.y + 0.55 * snow.y * (1.0 - snow.x);
  // Lit flakes replace the light of the air behind them. Keep the same
  // lower bound on land contrast even where the cloud is thickest.
  let clear = max(AIR_MIST_MAX - cover.a, 0.0) / max(1.0 - cover.a, 1e-4);
  let alpha = min(clear, bright + shade);
  let tint = mix(vec3f(0.28, 0.39, 0.51), vec3f(0.95, 0.98, 1.0), bright / max(bright + shade, 1e-4));
  let painted = mix(colour, tint, alpha);
  let flake = min(1.0, snow.x + spray.x);
  return painted + flake * (1.0 - alpha) * (cover.a * vec3f(0.95, 0.98, 1.0) - cover.rgb);
}
