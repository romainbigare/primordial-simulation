// Two populations at fixed world scales. A gust carries many more grains than
// there are falling flakes. The camera changes only how much a pixel resolves.
const FLAKE_SPACING_M = 0.96;
const POWDER_SPACING_M = 0.36;
const FLAKE_RADIUS_M = vec2f(0.012, 0.043);
const SNOW_FADE_M_PX = vec2f(0.16, 0.48);

// A turning flake has six arms only when it spans several pixels. Integrate a
// smaller flake into its pixel, keeping a faint underside against pale ground.
fn snow_flake(p: vec2f, size: f32, e: f32, spin: f32) -> vec2f {
  let radius = mix(FLAKE_RADIUS_M.x, FLAKE_RADIUS_M.y, size);
  let d = length(p);
  if (d > 1.4 * radius + e) { return vec2f(0.0); }
  let bright = 1.0 - ease(0.28 * radius, radius + 0.82 * e, d);
  let underside = length(p + LIGHT.xy * (0.46 * radius + 0.31 * e));
  let edge = 0.38 * (1.0 - ease(0.3 * radius, radius + e, underside));
  let resolved = ease(1.3 * e, 2.3 * e, radius);
  var light = bright;
  if (resolved > 0.0) {
    let turn = vec2f(cos(spin), sin(spin));
    let q = abs(vec2f(dot(p, turn), dot(p, vec2f(turn.y, -turn.x))));
    let spoke = min(q.y, abs(0.8660254 * q.x - 0.5 * q.y));
    let arms = 1.0 - ease(0.0, radius * 0.14 + 0.57 * e, spoke);
    light *= mix(1.0, 0.32 + 0.68 * arms, resolved);
  }
  return min(1.0, radius / e) * vec2f(light, edge);
}

// The length of a windblown grain's trail depends on its speed in m/s.
fn snow_grain(p: vec2f, velocity: vec2f, size: f32, e: f32) -> vec2f {
  let speed = length(velocity);
  let axis = velocity / max(speed, 1e-4);
  let along = abs(dot(p, axis));
  let across = abs(dot(p, vec2f(axis.y, -axis.x)));
  let half_len = min(0.084, 0.018 + 0.021 * speed) * (0.6 + 0.4 * size);
  let width = 0.009 + 0.01 * size;
  let line = (1.0 - ease(0.0, width + 0.82 * e, across))
    * (1.0 - ease(0.25 * half_len, half_len + 0.75 * e, along));
  return min(1.0, 1.45 * width / e) * line * vec2f(0.85, 0.08);
}

// The lattice moves in metres per second, independent of the gust's local
// density. Each particle wanders and settles on its own clock. A new flake
// takes a fresh position while the old one is invisible.
fn airborne_snow(amount: f32, wind: vec2f, e: f32, powder: bool) -> vec2f {
  if (amount <= 0.0) { return vec2f(0.0); }
  let spacing = select(FLAKE_SPACING_M, POWDER_SPACING_M, powder);
  let drift = clamp(wind, vec2f(-16.0), vec2f(16.0));
  let speed = select(vec2f(0.0, 0.61) + 0.064 * drift, vec2f(0.0, 0.28) + 0.21 * drift, powder);
  var plane = turned_map(1.0);
  if (powder) { plane = transpose(plane); }
  let clock = season.air.z - AIR_WIND_CENTRE_S;
  let flow = lat(plane * (1.0 / spacing), -(plane * speed) * (clock / spacing));
  // Bend the rows with the moving air. Keep the eddies several grains across
  // so they gather and scatter the snow without stretching individual flakes.
  let uv = (vec2f(flow.i & vec2i(2047)) + flow.f) / 2048.0;
  let eddy = textureSampleLevel(fall_noise, fall_sampler, uv, 0.0).ra - 0.5;
  let bent = flow.f + vec2f(2.1, 2.7) * eddy;
  let l = Lat(flow.i + vec2i(floor(bent)), fract(bent));
  let key = i32(season.air.x) + select(4721, 7639, powder);
  let seed = lowbias(l.i, key);
  let period = select(2.2, 1.15, powder) * (0.8 + 0.55 * byte_of(seed, 0u));
  let count = clock / period + byte_of(seed, 1u);
  let bits = lowbias3(vec3i(l.i, i32(floor(count))), key);
  let age = fract(count);
  let strength = ease(0.0, 0.27, amount - 0.85 * byte_of(bits, 0u)) * ease(0.0, 0.17, min(age, 1.0 - age));
  if (strength <= 0.0) { return vec2f(0.0); }
  let size = byte_of(bits, 3u);
  let jitter = vec2f(byte_of(bits, 1u), byte_of(bits, 2u)) - 0.5;
  let local = l.f - 0.5;
  if (powder) {
    let grain = transpose(plane) * (spacing * (local - 0.56 * jitter));
    return strength * snow_grain(grain, speed, size, e);
  }
  let phase = 2.0 * PI * (size + age);
  let flutter = vec2f(0.095 * sin(phase), 0.052 * cos(phase * 1.7));
  let p = transpose(plane) * (spacing * (local - 0.64 * jitter - flutter));
  return strength * (0.82 + 0.18 * sin(phase)) * snow_flake(p, size, e, phase * 0.6);
}

// The light and darker edges read on both snow and shadow. Keep within the
// remaining atmospheric opacity after shadow and low air.
fn air_fall_paint(colour: vec3f, fall: vec3f, wind: vec2f, e: f32, cover: vec4f, wet: f32) -> vec3f {
  let rain = rain_drop(fall.x, wind, e, wet, season.air.z, i32(season.air.x));
  let snow = airborne_snow(fall.y, wind, e, false);
  let spray = airborne_snow(fall.z, wind, e, true);
  let bright = rain.x + snow.x + spray.x;
  let shade = rain.y + spray.y + snow.y * (1.0 - snow.x);
  // Lit flakes replace the light of the air behind them. Keep the same
  // lower bound on land contrast even where the mist is thickest.
  let clear = max(AIR_MAX - cover.a, 0.0) / max(1.0 - cover.a, 1e-4);
  let alpha = min(clear, bright + shade);
  let tint = mix(vec3f(0.28, 0.39, 0.51), vec3f(0.95, 0.98, 1.0), bright / max(bright + shade, 1e-4));
  let painted = mix(colour, tint, alpha);
  let flake = min(1.0, snow.x + spray.x);
  return painted + flake * (1.0 - alpha) * (cover.a * vec3f(0.95, 0.98, 1.0) - cover.rgb);
}
