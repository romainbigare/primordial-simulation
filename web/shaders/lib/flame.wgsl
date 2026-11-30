// The look of flames, their sparks and their smoke over the live map (flames.wgsl). A fire line is where the burning meets
// the fuel (`Line`: how far inside the burning a point lies, and the way inward). Flames stand on its feet, a zone
// of `depth` m behind it, as tongues of fire (Byram 1959: as long as the flame length): each stands on a place of a
// jittered lattice fixed to the ground, has its own height, width and sway, leans with the wind, rises from its foot in
// a teardrop eaten into wisps by turbulence that flows upward, and cools from a hot core to red at its edge and tip.
// The map's angled view draws a point `z` m above the ground `MAP_VIEW.y` z north of it, so the tongues whose feet lie
// south of a pixel cover it. Colours are the screen's shares, 0..1.

// A fire line seen from a point: how far inside the burning it lies, m (less than 0: ahead of it), and the unit way
// inward, east and south.
struct Line { m: f32, n: vec2f }

// A field that grows inward (`field`, its change over a metre east and south `slope`) as a line: the field over its
// slope is the distance to its zero to first order. Where it does not change, the point lies `field` m inside, its way
// inward to the south.
const SLOPE_LEAST = 1e-6;
fn line_of(field: f32, slope: vec2f) -> Line {
  let g = length(slope);
  if (g < SLOPE_LEAST) { return Line(field, vec2f(0.0, 1.0)); }
  return Line(field / g, slope / g);
}

// The share of the feet at `m` m inside a fire line whose zone is `depth` m deep that stand in it: from `FLAME_LEAD` flame
// lengths `len` ahead of the line (flames lean over the fuel before them) to its far edge.
const FLAME_LEAD = 0.2;
fn in_zone(m: f32, len: f32, depth: f32) -> f32 { return ease(-FLAME_LEAD * len, 0.1 * len, m) * (1.0 - ease(0.6 * depth, depth, m)); }

// The tongues' lattice: cells `TONGUE_CELL` flame lengths across, each with a foot in it (its place drawn within
// `FOOT_SPREAD` of the cell's middle), flames `FLAME_TAPER` shorter by the zone's far edge, the tallest `FLAME_REACH`
// flame lengths. A tongue is `TONGUE_LOW` to `TONGUE_LOW + TONGUE_SPAN` flame lengths tall and `TONGUE_WIDTH` of its
// height across at its foot; it sways by `TONGUE_SWAY` of its height at `SWAY_HZ` times a second and its height
// changes by `PULSE` of itself at `PULSE_HZ`, and each stands bent by `TONGUE_BENT` of its sway either way. The turbulence that eats its edges (`EDGE`) is noise `EDGE_SIZE.x` flame
// lengths across and `EDGE_SIZE.y` tall, with a finer one `EDGE_FINER` times smaller, flowing up `EDGE_RISE` flame lengths a second
// (streams from `FLAME_NOISE`); each tongue's own draws are the stream `TONGUE_NOISE`.
const TONGUE_CELL = 0.5; const FOOT_SPREAD = 0.7; const FLAME_TAPER = 0.5; const FLAME_REACH = 1.75;
const TONGUE_LOW = 0.5; const TONGUE_SPAN = 0.9; const TONGUE_WIDTH = 0.6; const TONGUE_SWAY = 0.25; const SWAY_HZ = 0.7;
const PULSE = 0.18; const PULSE_HZ = 0.9; const TONGUE_BENT = 1.2;
const EDGE = 1.2; const EDGE_SIZE = vec2f(0.16, 0.5); const EDGE_FINER = 2.2; const EDGE_RISE = 1.5; const FLAME_NOISE = 41; const TONGUE_NOISE = 71;
// Deeper in the zone fewer of the feet carry a flame (`TONGUE_SPARSE` of them at its far edge), in patches
// `PATCH_FLAMES` flame lengths across, and the flames burn cooler (by `FLAME_COOL` at the far edge); a tongue's base rounds
// off `TONGUE_BASE` of its height below its foot. A tongue's light takes `FLAME_OPAQUE` of what is behind it; the gain of
// the light.
const TONGUE_SPARSE = 0.2; const PATCH_FLAMES = 6.0; const FLAME_COOL = 0.35; const TONGUE_BASE = 0.1;
const FLAME_OPAQUE = 0.7; const FLAME_GAIN = 1.3;

// The heat of a flame, 0 (out) to 1.2 (white), as its colour, the screen's shares: the glow of an ember, dark red, red
// orange, yellow and a white-yellow core, as a flame of burning wood glows at about 1400 K at its foot and cools to
// 1000 K in its tip (Drysdale 2011, read).
const FLAME_EMBER = vec3f(0.30, 0.025, 0.0); const FLAME_RED = vec3f(0.80, 0.14, 0.01); const FLAME_ORANGE = vec3f(1.0, 0.38, 0.04);
const FLAME_YELLOW = vec3f(1.0, 0.66, 0.16); const FLAME_WHITE = vec3f(1.0, 0.95, 0.70);
fn flame_rgb(heat: f32) -> vec3f {
  var c = FLAME_EMBER * ease(0.0, 0.1, heat);
  c = mix(c, FLAME_RED, ease(0.1, 0.28, heat));
  c = mix(c, FLAME_ORANGE, ease(0.28, 0.5, heat));
  c = mix(c, FLAME_YELLOW, ease(0.5, 0.78, heat));
  return mix(c, FLAME_WHITE, ease(0.78, 1.15, heat));
}

// A random word's byte `k` (0..3) as a number 0..1.
fn byte_of(w: u32, k: u32) -> f32 { return f32((w >> (8u * k)) & 255u) * (1.0 / 255.0); }

// The flames of fire line `line` as seen at `at`, flames `flame_m` m long, their zone `depth` m deep, in wind-led `lean`
// (the way a flame's tip lies from its foot over its height, east and south), seen at `e` m a pixel at time `time` s: the
// light they give (the screen's shares) and how much of the map behind they hide. The tongues are met from the
// south, the nearest first (the viewer looks from there), each covering what is behind it by its density.
fn flame_volume(at: vec2f, line: Line, flame_m: f32, depth: f32, lean: vec2f, e: f32, time: f32) -> vec4f {
  let len = flame_m / sqrt(1.0 + dot(lean, lean));
  let up = MAP_VIEW.y - lean.y;
  let cell = TONGUE_CELL * len;
  let reach = FLAME_REACH * len * up;
  // The feet the pixel's flames stand on lie within `reach` m south of it and a tongue's width east or west: none in
  // the zone, none drawn.
  let across = TONGUE_WIDTH * len;
  let lo = line.m - abs(line.n.x) * across - reach * max(-line.n.y, 0.0);
  let hi = line.m + abs(line.n.x) * across + reach * max(line.n.y, 0.0);
  if (hi < -FLAME_LEAD * len || lo > depth) { return vec4f(0.0); }
  // The turbulence that eats the tongues' edges: one noise for all of them, as it rises.
  let size = EDGE_SIZE * len;
  let rise = vec2f(0.0, time * EDGE_RISE);
  var eaten = noise_l(lat(mat2x2f(1.0 / size.x, 0.0, 0.0, 1.0 / size.y), rise), FLAME_NOISE).x;
  if (shows_at(size.x / EDGE_FINER, e) > 0.0) { eaten += 0.6 * noise_l(lat(mat2x2f(EDGE_FINER / size.x, 0.0, 0.0, EDGE_FINER / size.y), EDGE_FINER * rise), FLAME_NOISE + 1).x; }
  let patchy = noise_l(lat_axes(PATCH_FLAMES * len, vec2f(0.0)), FLAME_NOISE + 2).x;
  let l = lat_axes(cell, vec2f(0.0));
  let rows = i32(ceil(reach / cell)) + 1;
  var light = vec3f(0.0);
  var open = 1.0;
  for (var ry = rows; ry >= 0; ry--) {
    for (var rx = -1; rx <= 1; rx++) {
      let c = vec2i(rx, ry);
      let w = lowbias(l.i + c, TONGUE_NOISE);
      let r = vec4f(byte_of(w, 0u), byte_of(w, 1u), byte_of(w, 2u), byte_of(w, 3u));
      // The tongue's foot from the pixel, m (east and south), and its zone.
      let foot = (vec2f(c) + (0.5 - 0.5 * FOOT_SPREAD) + FOOT_SPREAD * r.xy - l.f) * cell;
      let m = line.m + dot(line.n, foot);
      // (Deeper in the zone fewer of the feet carry a flame, in patches: `TONGUE_SPARSE` of them at its far edge.)
      let deep = clamp(m / depth, 0.0, 1.0);
      let carries = mix(1.0, TONGUE_SPARSE, ease(0.0, 0.8, deep)) * (1.0 + 0.8 * patchy) - byte_of(lowbias(l.i + c, TONGUE_NOISE + 1), 0u);
      let zone = in_zone(m, len, depth);
      if (zone <= 0.0 || carries <= 0.0) { continue; }
      let tall = len * (TONGUE_LOW + TONGUE_SPAN * r.z) * (1.0 - FLAME_TAPER * deep) * (1.0 + PULSE * sin(6.2832 * (PULSE_HZ * time + r.w)));
      let v = foot.y / up / tall;
      if (v >= 1.05 || v <= -TONGUE_BASE) { continue; }
      // (Below its foot a tongue's base rounds off, the shape above it mirrored.)
      let a = abs(v);
      let sway = TONGUE_SWAY * tall * a * (sin(6.2832 * (SWAY_HZ * time + r.w) + 3.0 * a) + TONGUE_BENT * (r.x - 0.5)) + lean.x * v * tall;
      let half = 0.5 * TONGUE_WIDTH * tall * pow(max(1.0 - a, 0.0), 0.75) * (0.7 + 0.6 * r.x) * (1.0 + 0.25 * sin(9.0 * a + 6.2832 * r.z - 6.0 * time));
      let u = -foot.x - sway;
      let edge = abs(u) / max(half, 1e-4);
      let body = 1.0 - pow(edge, 2.2) - a * a * a + EDGE * eaten * clamp(a + 0.15, 0.0, 1.0);
      let seen = FLAME_OPAQUE * zone * ease(0.0, 0.45, body) * ease(-TONGUE_BASE, 0.25, v);
      let heat = (1.0 - FLAME_COOL * deep) * (0.95 * pow(max(1.0 - a, 0.0), 1.3) * (0.45 + 0.55 * clamp(1.0 - edge, 0.0, 1.0)) + 0.1 + 0.1 * body);
      light += open * seen * flame_rgb(clamp(heat, 0.0, 1.2));
      open *= 1.0 - seen;
    }
  }
  return vec4f(FLAME_GAIN * light, 1.0 - open);
}

// Sparks rise from the flames and drift with the wind: specks of `SPARK_R` flame lengths in the cells of two lattices
// (cells `SPARK_M` flame lengths across, each holding one with the chance `SPARK_DENSITY`), carried up `SPARK_RISE`
// flame lengths a second and along `SPARK_DRIFT` of the wind, each flickering at its own pace; not under `SPARK_PX`
// pixels across. They show where a flame's zone lies below them, as high as `SPARK_Z` flame lengths (the first
// share of their light, the second `SPARK_FAR` of it). Their noise streams start at `SPARK_NOISE`.
const SPARK_M = 0.55; const SPARK_DENSITY = 0.35; const SPARK_R = 0.025; const SPARK_PX = 1.2;
const SPARK_RISE = 1.6; const SPARK_DRIFT = 0.6; const SPARK_Z = vec2f(0.9, 2.2); const SPARK_NOISE = 51;
const SPARK_HEAT = 0.9; const SPARK_GAIN = 1.0; const SPARK_FAR = 0.5;
fn sparks(at: vec2f, line: Line, len: f32, depth: f32, wind: vec2f, e: f32, time: f32) -> vec3f {
  let drift = SPARK_DRIFT * wind / (SPARK_RISE * len);
  let rate = dot(line.n, vec2f(drift.x, drift.y - MAP_VIEW.y));
  let low = in_zone(line.m - SPARK_Z.x * len * rate, len, depth);
  let high = in_zone(line.m - SPARK_Z.y * len * rate, len, depth);
  let near = max(low, SPARK_FAR * high);
  if (near <= 0.0) { return vec3f(0.0); }
  let cell = SPARK_M * len;
  let carried = vec2f(SPARK_DRIFT * wind.x, SPARK_DRIFT * wind.y - MAP_VIEW.y * SPARK_RISE * len);
  var light = 0.0;
  for (var k = 0; k < 2; k++) {
    let p = lat_axes(cell, -carried * time / cell + 0.5 * f32(k));
    let c = p.i;
    if (unit(c, SPARK_NOISE + k) > SPARK_DENSITY) { continue; }
    let own = vec2f(unit(c, SPARK_NOISE + 2 + k), unit(c, SPARK_NOISE + 4 + k));
    let r = max(SPARK_R * len, SPARK_PX * e);
    let flicker = 0.5 + 0.5 * sin(6.2832 * (time * (2.0 + 3.0 * unit(c, SPARK_NOISE + 6)) + unit(c, SPARK_NOISE + 7)));
    light += (1.0 - ease(0.3 * r, r, length((p.f - own) * cell))) * flicker;
  }
  return SPARK_GAIN * near * light * flame_rgb(SPARK_HEAT);
}

// The smoke over a fire line: a column that rises from its flames over `SMOKE_Z.y` flame lengths (the heat of a fire
// lifts its smoke tens of flame lengths), leaning over with the wind (`SMOKE_LEAN` of its speed), seen in `SMOKE_STEPS`
// steps through the heights from `SMOKE_Z.x` flame lengths. Its billows are `SMOKE_BILLOW` flame lengths across at its foot
// and `SMOKE_SPREAD` of the height wider, and rise `SMOKE_RISE` m a second: a column thick over the flames that thins as it
// rises, dark with soot near the flames and paler as it thins (`SMOKE_HIGH_RGB`), lit orange from below by them
// (`SMOKE_LIT_Z` flame lengths). Its noise streams
// start at `SMOKE_NOISE`.
const SMOKE_STEPS = 8; const SMOKE_Z = vec2f(0.7, 14.0); const SMOKE_LEAN = 0.25; const SMOKE_LEAN_MOST = 1.2;
const SMOKE_BILLOW = 1.5; const SMOKE_SPREAD = 0.3; const SMOKE_RISE = 3.0; const SMOKE_OPAQUE = 0.9; const SMOKE_LIT_Z = 1.2; const SMOKE_NOISE = 61;
const SMOKE_NEAR_RGB = vec3f(0.10, 0.09, 0.085); const SMOKE_HIGH_RGB = vec3f(0.34, 0.32, 0.31); const SMOKE_LIT_RGB = vec3f(0.55, 0.2, 0.04);
fn smoke_volume(at: vec2f, line: Line, len: f32, depth: f32, wind: vec2f, time: f32) -> vec4f {
  let lean = clamp(SMOKE_LEAN * wind, vec2f(-SMOKE_LEAN_MOST), vec2f(SMOKE_LEAN_MOST));
  let view = vec2f(lean.x, lean.y - MAP_VIEW.y);
  let rate = dot(line.n, view);
  let tall = SMOKE_Z.y * len;
  let wide = SMOKE_SPREAD * tall;
  let lo = line.m - tall * max(rate, 0.0);
  let hi = line.m - tall * min(rate, 0.0);
  if (hi < -FLAME_LEAD * len - wide || lo > depth + wide) { return vec4f(0.0); }
  var smoke = vec3f(0.0);
  var open = 1.0;
  // (The sight meets the higher points first.)
  for (var k = SMOKE_STEPS - 1; k >= 0; k--) {
    let z = mix(SMOKE_Z.x, SMOKE_Z.y, (f32(k) + 0.5) / f32(SMOKE_STEPS)) * len;
    // (The column widens as it rises: over the flames' zone and `SMOKE_SPREAD` of its height to each side of it.)
    let spread = SMOKE_SPREAD * z;
    let m = line.m - z * rate;
    let zone = ease(-FLAME_LEAD * len - spread, 0.1 * len - 0.5 * spread, m) * (1.0 - ease(depth + 0.5 * spread, depth + spread, m));
    if (zone <= 0.0) { continue; }
    let size = SMOKE_BILLOW * len + spread;
    let foot = at - z * view;
    let q = vec2f(foot.x, foot.y + z - SMOKE_RISE * time) / size;
    let billow = 0.5 + 0.5 * noise(q, SMOKE_NOISE).x + 0.25 * noise(2.1 * q, SMOKE_NOISE + 1).x;
    let thin = 1.0 - ease(0.4 * SMOKE_Z.y, SMOKE_Z.y, z / len);
    let seen = 1.0 - exp(-SMOKE_OPAQUE * ease(0.3, 0.9, billow) * thin * zone * (SMOKE_Z.y - SMOKE_Z.x) / f32(SMOKE_STEPS));
    smoke += open * seen * mix(mix(SMOKE_NEAR_RGB, SMOKE_HIGH_RGB, ease(SMOKE_Z.x * len, SMOKE_Z.y * len, z)), SMOKE_LIT_RGB, exp(-z / (SMOKE_LIT_Z * len)));
    open *= 1.0 - seen;
  }
  return vec4f(smoke, 1.0 - open);
}
