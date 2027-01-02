// The look of flames, their sparks and their smoke over the live map (fire_flames.wgsl, fire_smoke.wgsl). A fire line is where the burning meets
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
// lengths across and `EDGE_SIZE.y` tall, with `EDGE_OCTAVES` finer ones each `EDGE_FINER` times smaller and `EDGE_FALL` as strong (as many as the pixel shows), flowing up `EDGE_RISE` flame lengths a second
// (streams from `FLAME_NOISE`); each tongue's own draws are the stream `TONGUE_NOISE`.
const TONGUE_CELL = 0.5; const FOOT_SPREAD = 0.95; const FLAME_TAPER = 0.5; const FLAME_REACH = 1.75;
const TONGUE_LOW = 0.35; const TONGUE_SPAN = 1.15; const TONGUE_WIDTH = 0.6; const TONGUE_SWAY = 0.25; const SWAY_HZ = 0.7;
const PULSE = 0.18; const PULSE_HZ = 0.9; const TONGUE_BENT = 1.2;
const EDGE = 1.2; const EDGE_SIZE = vec2f(0.16, 0.5); const EDGE_FINER = 2.2; const EDGE_OCTAVES = 7; const EDGE_FALL = 0.76; const EDGE_RISE = 1.5; const FLAME_NOISE = 41; const TONGUE_NOISE = 71;
// Deeper in the zone fewer of the feet carry a flame (`TONGUE_SPARSE` of them at its far edge), and the flames burn cooler (by `FLAME_COOL` at the far edge); a tongue's base rounds
// off `TONGUE_BASE` of its height below its foot. A tongue's light takes `FLAME_OPAQUE` of what is behind it; the gain of
// the light.
const TONGUE_SPARSE = 0.2; const FLAME_COOL = 0.35; const TONGUE_BASE = 0.06;
const FLAME_OPAQUE = 0.8; const FLAME_GAIN = 1.3;
// The warp that curls the tongues is noise `WARP_SIZE` flame lengths across flowing up `WARP_RISE` cells a second; it
// bends a tongue by `FLAME_WARP` of its height; the finer turbulence flows faster by their size ratio to the power
// `EDGE_SPEED`; the streaks it gives the heat are `HEAT_STREAK` of it. Flames behind are `BACK_DIM` as bright, a tip
// is `SOOT` dark, a flame adds `FLAME_ADD` of its light whatever lies before it, and hides `FLAME_HIDE` of what is behind.
const WARP_SIZE = 1.2; const WARP_RISE = 0.5; const FLAME_WARP = 0.5; const EDGE_SPEED = 0.6; const HEAT_STREAK = 0.12;
const BACK_DIM = 0.55; const SOOT = 0.6; const FLAME_ADD = 0.45; const FLAME_HIDE = 0.7;

// The heat of a flame, 0 (out) to 1.2 (white), as its colour, the screen's shares: the glow of an ember, dark red, red
// orange, yellow and a white-yellow core, as a flame of burning wood glows at about 1400 K at its foot and cools to
// 1000 K in its tip (Drysdale 2011, read).
const FLAME_EMBER = vec3f(0.39, 0.025, 0.04); const FLAME_RED = vec3f(0.86, 0.105, 0.032); const FLAME_ORANGE = vec3f(1.0, 0.38, 0.04);
const FLAME_YELLOW = vec3f(1.0, 0.73, 0.225); const FLAME_WHITE = vec3f(1.0, 0.95, 0.70);
fn flame_rgb(heat: f32) -> vec3f {
  var c = FLAME_EMBER * ease(0.0, 0.1, heat);
  c = mix(c, FLAME_RED, ease(0.1, 0.28, heat));
  c = mix(c, FLAME_ORANGE, ease(0.28, 0.5, heat));
  c = mix(c, FLAME_YELLOW, ease(0.5, 0.78, heat));
  return mix(c, FLAME_WHITE, ease(0.78, 1.15, heat));
}


// The wind's lean of flames `len` m long (tan of the angle from the upright, east and south): a flame of length L leans
// by tan θ = `LEAN` u / √(g L) (u the wind, g `GRAVITY`, water.wgsl: a flame's lean goes with its Froude number, Albini
// 1981, read), held to `LEAN_MOST`.
const LEAN = 1.4; const LEAN_MOST = 1.7;
fn flame_lean(wind: vec2f, len: f32) -> vec2f {
  return clamp(LEAN * wind / sqrt(GRAVITY * max(len, 0.01)), vec2f(-LEAN_MOST), vec2f(LEAN_MOST));
}

// A bed of fuel that lights from its middle out, as the heat the brush holds does (`bed`: its middle from the pixel, m,
// its radius, m, and how far it has lit, 0..1; a radius of 0: none, the fire line rules): a foot carries a flame once the
// heat it holds, `BED_GAIN` times `bed.w` falling from the middle as (1 − (d/r)²)², passes its draw, and its flame
// grows to its height over `BED_GROW` of the heat past that.
const TONGUE_REACH = 0.65;
const BED_GAIN = 1.4; const BED_GROW = 0.3;

// The flames of fire line `line` as seen at `at`, flames `flame_m` m long, their zone `depth` m deep, in wind-led `lean`
// (the way a flame's tip lies from its foot over its height, east and south), seen at `e` m a pixel at time `time` s: the
// light they give (the screen's shares, added, so flames in front of flames burn brighter) and how much of the map behind
// they hide. The tongues are met from the south, the nearest first (the viewer looks from there); those behind are
// dimmer (`BACK_DIM`); the feet stand `cell_len` flame lengths apart (`TONGUE_CELL` on the map). Turbulence warps them all: licks and curls that flow up, the finer faster, and tear at the top.
// The feet of the tongues `flame_volume` drew at the pixel: the sum of their weights and of the weights times how far south
// of the pixel each foot lies, m (the live layer hides a flame by the trees in front of its foot, lib/trees_read.wgsl).
var<private> tongue_feet: vec2f = vec2f(0.0);
fn flame_volume(at: vec2f, line: Line, flame_m: f32, depth: f32, lean: vec2f, bed: vec4f, cell_len: f32, e: f32, time: f32) -> vec4f {
  let len = flame_m / sqrt(1.0 + dot(lean, lean));
  let up = MAP_VIEW.y - lean.y;
  let cell = cell_len * len;
  let reach = FLAME_REACH * len * up;
  // The feet the pixel's flames stand on lie within `reach` m south of it and a tongue's width east or west: none in
  // the zone, none drawn.
  let across = TONGUE_WIDTH * len;
  let lo = line.m - abs(line.n.x) * across - reach * max(-line.n.y, 0.0);
  let hi = line.m + abs(line.n.x) * across + reach * max(line.n.y, 0.0);
  if (hi < -FLAME_LEAD * len || lo > depth) { return vec4f(0.0); }
  // The turbulence: noise that warps the tongues and eats their edges, one for all of them, flowing up; its finer
  // octaves (as many as the pixel shows) flow faster (`EDGE_SPEED`).
  let size = EDGE_SIZE * len;
  let rise = vec2f(0.0, time * EDGE_RISE);
  var eaten = noise_l(lat(mat2x2f(1.0 / size.x, 0.0, 0.0, 1.0 / size.y), rise), FLAME_NOISE).x;
  var finer = 1.0;
  for (var o = 1; o <= EDGE_OCTAVES; o++) {
    finer *= EDGE_FINER;
    if (shows_at(size.x / finer, e) <= 0.0) { break; }
    eaten += pow(EDGE_FALL, f32(o)) * noise_l(lat(mat2x2f(finer / size.x, 0.0, 0.0, finer / size.y), finer * pow(finer, EDGE_SPEED) * rise), FLAME_NOISE + o).x;
  }
  let big = WARP_SIZE * len;
  let warp = vec2f(noise_l(lat(mat2x2f(1.0 / big, 0.0, 0.0, 1.0 / big), vec2f(0.0, time * WARP_RISE)), FLAME_NOISE + 9).x,
                   noise_l(lat(mat2x2f(1.0 / big, 0.0, 0.0, 1.0 / big), vec2f(3.1, time * WARP_RISE)), FLAME_NOISE + 10).x);
  let l = lat_axes(cell, vec2f(0.0));
  let rows = i32(ceil(reach / cell)) + 1;
  // (A tongue is no wider than `TONGUE_REACH` flame lengths to a side: the feet of that many cells about the pixel's.)
  let cols = i32(ceil(TONGUE_REACH / cell_len - 0.5));
  var light = vec3f(0.0);
  var open = 1.0;
  for (var ry = rows; ry >= 0; ry--) {
    let dim = mix(BACK_DIM, 1.0, f32(ry) / f32(rows));
    for (var rx = -cols; rx <= cols; rx++) {
      let c = vec2i(rx, ry);
      let w = lowbias(l.i + c, TONGUE_NOISE);
      let r = vec4f(byte_of(w, 0u), byte_of(w, 1u), byte_of(w, 2u), byte_of(w, 3u));
      let draw = byte_of(lowbias(l.i + c, TONGUE_NOISE + 1), 0u);
      // The tongue's foot from the pixel, m (east and south), and its zone.
      let foot = (vec2f(c) + (0.5 - 0.5 * FOOT_SPREAD) + FOOT_SPREAD * r.xy - l.f) * cell;
      let m = line.m + dot(line.n, foot);
      // (Deeper in the zone fewer of the feet carry a flame: `TONGUE_SPARSE` of them at its far edge; on a bed, those the
      // heat has lit.)
      let deep = clamp(m / depth, 0.0, 1.0);
      var carries = mix(1.0, TONGUE_SPARSE, ease(0.0, 0.8, deep)) - draw;
      var grown = 1.0;
      if (bed.z > 0.0) {
        let d = length(foot - bed.xy) / bed.z;
        let past = BED_GAIN * bed.w * pow(max(1.0 - d * d, 0.0), 2.0) - draw;
        carries = past;
        grown = 0.5 + 0.5 * min(past / BED_GROW, 1.0);
      }
      let zone = in_zone(m, len, depth);
      if (zone <= 0.0 || carries <= 0.0) { continue; }
      let tall = grown * len * (TONGUE_LOW + TONGUE_SPAN * r.z) * (1.0 - FLAME_TAPER * deep) * (1.0 + PULSE * sin(6.2832 * (PULSE_HZ * time + r.w)));
      let v0 = foot.y / up / tall;
      if (v0 >= 1.1 || v0 <= -TONGUE_BASE) { continue; }
      // (Below its foot a tongue's base rounds off, the shape above it mirrored.) The warp bends it by `FLAME_WARP` of its
      // height, the more the higher, and lifts and drops its tip.
      let v = v0 + FLAME_WARP * 0.3 * warp.y * clamp(v0, 0.0, 1.0);
      let a = abs(v);
      let sway = TONGUE_SWAY * tall * a * (sin(6.2832 * (SWAY_HZ * time + r.w) + 3.0 * a) + TONGUE_BENT * (r.x - 0.5)) + lean.x * v * tall + FLAME_WARP * tall * a * warp.x;
      let half = 0.5 * TONGUE_WIDTH * tall * pow(max(1.0 - a, 0.0), 0.75) * (0.55 + 0.9 * r.x) * (1.0 + 0.25 * sin(9.0 * a + 6.2832 * r.z - 6.0 * time));
      let u = -foot.x - sway;
      let edge = abs(u) / max(half, 1e-4);
      let body = 1.0 - pow(edge, 2.2) - a * a * a + EDGE * eaten * clamp(a + 0.15, 0.0, 1.0);
      // The core is dense and the rim thin: a flame's edge is see-through, its heart is not.
      let thick = ease(0.0, 0.9, body);
      let seen = FLAME_OPAQUE * zone * pow(thick, 1.4) * ease(-TONGUE_BASE, 0.4, v);
      // Its heat: hottest low and in the heart, cooler up and out (and deeper in the zone), streaked by the turbulence;
      // the tips are dark with soot.
      let heat = (1.0 - FLAME_COOL * deep) * (0.95 * pow(max(1.0 - a, 0.0), 1.3) * (0.4 + 0.6 * clamp(1.0 - edge, 0.0, 1.0)) + 0.1 + 0.2 * thick + HEAT_STREAK * eaten);
      let soot = 1.0 - SOOT * ease(0.45, 1.0, a) * (1.0 - ease(0.2, 0.6, heat));
      light += (FLAME_ADD + (1.0 - FLAME_ADD) * open) * seen * dim * soot * flame_rgb(clamp(heat, 0.0, 1.2));
      open *= 1.0 - seen * FLAME_HIDE;
      tongue_feet += seen * dim * vec2f(1.0, foot.y);
    }
  }
  return vec4f(FLAME_GAIN * light, 1.0 - open);
}

// Sparks rise from the flames and drift with the wind: specks of `SPARK_R` flame lengths (no more than `SPARK_MOST_M` m) in the cells of two lattices
// (cells `SPARK_M` flame lengths across, each holding one with the chance `SPARK_DENSITY`), carried up `SPARK_RISE`
// flame lengths a second and along `SPARK_DRIFT` of the wind, each flickering at its own pace; not under `SPARK_PX`
// pixels across. They show where a flame's zone lies below them, as high as `SPARK_Z` flame lengths (the first
// share of their light, the second `SPARK_FAR` of it). Their noise streams start at `SPARK_NOISE`.
const SPARK_M = 0.45; const SPARK_DENSITY = 0.5; const SPARK_R = 0.025; const SPARK_MOST_M = 0.5; const SPARK_PX = 1.2;
const SPARK_RISE = 1.6; const SPARK_DRIFT = 0.6; const SPARK_Z = vec2f(0.9, 2.2); const SPARK_NOISE = 51;
const SPARK_HEAT = 1.0; const SPARK_GAIN = 1.0; const SPARK_FAR = 0.5;
// A spark wanders `SPARK_WANDER` of its cell either way at `SPARK_WANDER_HZ` times a second, and its trail is `SPARK_TRAIL` times its width.
const SPARK_WANDER = 0.3; const SPARK_WANDER_HZ = 0.8; const SPARK_TRAIL = 5.0;
fn sparks(at: vec2f, line: Line, len: f32, depth: f32, wind: vec2f, e: f32, time: f32) -> vec3f {
  let drift = SPARK_DRIFT * wind / (SPARK_RISE * len);
  let rate = dot(line.n, vec2f(drift.x, drift.y - MAP_VIEW.y));
  let low = in_zone(line.m - SPARK_Z.x * len * rate, len, depth);
  let high = in_zone(line.m - SPARK_Z.y * len * rate, len, depth);
  let near = max(low, SPARK_FAR * high);
  if (near <= 0.0) { return vec3f(0.0); }
  let cell = SPARK_M * len;
  let carried = vec2f(SPARK_DRIFT * wind.x, SPARK_DRIFT * wind.y - MAP_VIEW.y * SPARK_RISE * len);
  var light = vec3f(0.0);
  for (var k = 0; k < 2; k++) {
    let p = lat_axes(cell, -carried * time / cell + 0.5 * f32(k));
    let c = p.i;
    if (unit(c, SPARK_NOISE + k) > SPARK_DENSITY) { continue; }
    // (A spark wanders as it rises, and the older ones have cooled: its heat is its own draw, from red to yellow.)
    var own = vec2f(unit(c, SPARK_NOISE + 2 + k), unit(c, SPARK_NOISE + 4 + k));
    own.x += SPARK_WANDER * sin(6.2832 * (SPARK_WANDER_HZ * time + unit(c, SPARK_NOISE + 8)) + 5.0 * own.y);
    let r = max(min(SPARK_R * len, SPARK_MOST_M), SPARK_PX * e);
    let flicker = 0.5 + 0.5 * sin(6.2832 * (time * (2.0 + 3.0 * unit(c, SPARK_NOISE + 6)) + unit(c, SPARK_NOISE + 7)));
    // (The speck is drawn out behind its way, down the screen, into a short trail.)
    var gap = (p.f - own) * cell;
    if (gap.y > 0.0) { gap.y /= 1.0 + SPARK_TRAIL; }
    light += (1.0 - ease(0.3 * r, r, length(gap))) * flicker * flame_rgb(SPARK_HEAT * (0.4 + 0.6 * unit(c, SPARK_NOISE + 9)));
  }
  return SPARK_GAIN * near * light;
}

// The smoke over a fire line: a column that rises from its flames over `SMOKE_Z.y` flame lengths (the heat of a fire
// lifts its smoke tens of flame lengths), leaning over with the wind (`SMOKE_LEAN` of its speed), seen in `SMOKE_STEPS`
// steps through the heights from `SMOKE_Z.x` flame lengths. Its billows are `SMOKE_BILLOW` flame lengths across at its foot
// and `SMOKE_SPREAD` of the height wider, and rise `SMOKE_RISE` m a second: a column thick over the flames that thins as it
// rises, dark with soot near the flames and paler as it thins (`SMOKE_HIGH_RGB`), lit orange from below by them
// (`SMOKE_LIT_Z` flame lengths). Its noise streams
// start at `SMOKE_NOISE`.
const SMOKE_STEPS = 6; const SMOKE_Z = vec2f(0.7, 14.0); const SMOKE_LEAN = 0.25; const SMOKE_LEAN_MOST = 1.2;
const SMOKE_BILLOW = 1.5; const SMOKE_SPREAD = 0.3; const SMOKE_RISE = 3.0; const SMOKE_OPAQUE = 0.9; const SMOKE_LIT_Z = 1.2; const SMOKE_NOISE = 61;
const SMOKE_NEAR_RGB = vec3f(0.106, 0.086, 0.135); const SMOKE_HIGH_RGB = vec3f(0.364, 0.345, 0.418); const SMOKE_LIT_RGB = vec3f(0.63, 0.244, 0.11);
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
    let billow = 0.5 + 0.55 * noise(q, SMOKE_NOISE).x + 0.3 * noise(2.3 * q + 0.9 * noise(0.7 * q, SMOKE_NOISE + 2).x, SMOKE_NOISE + 1).x;
    let thin = 1.0 - ease(0.4 * SMOKE_Z.y, SMOKE_Z.y, z / len);
    let seen = 1.0 - exp(-SMOKE_OPAQUE * ease(0.4, 0.8, billow) * thin * zone * (SMOKE_Z.y - SMOKE_Z.x) / f32(SMOKE_STEPS));
    smoke += open * seen * mix(mix(SMOKE_NEAR_RGB, SMOKE_HIGH_RGB, ease(SMOKE_Z.x * len, SMOKE_Z.y * len, z)), SMOKE_LIT_RGB, exp(-z / (SMOKE_LIT_Z * len)));
    open *= 1.0 - seen;
  }
  return vec4f(smoke, 1.0 - open);
}
