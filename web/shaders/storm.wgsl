// uses: draw.wgsl water.wgsl noise3.wgsl ground_window.wgsl
// The Flood tool's storm over the map (web/src/brush-storm.ts, storm.ts), drawn on a canvas of its own while the brush is
// held and while the storm drifts away, as a camera in the air sees it (the map's angled view: a point `z` m up is drawn
// `MAP_VIEW.y` z up the screen). All of it is made here from noise, fixed to the world (places in m), so nothing slides as
// the view moves. Light is worked in linear light; the sun is the map's own (`LIGHT`, low in the north-west).
// - The cell: a cumulonimbus marched ray by ray from the eye through a density field of a towering core that leans down the
//   wind, a wide dark base with a ragged underside, and an anvil spreading downwind from the top; eroded by 3D noise that
//   rises and turns; lit by the sun through the cloud itself (a few taps), by the sky from above, and from within by
//   each flash.
// - Its shadow: the sun's ray from the ground through the same field (steeper than the sun is, so the shade lies under the
//   storm), and the dark of wet ground under the rain.
// - The rain: a column of curtains under the base, marched through its heights (shafts, slanted by the wind and bent by
//   gusts), with streaks fixed to the screen's pixels that fall faster the nearer they are, grey veils and mist over the
//   ground, and rings and splashes where drops strike water and land.
// - The lightning: a bolt of jagged channel and branches from the base to the ground, the flash it throws on the rain and
//   the ground, and the light it gives the cloud from within.
// Nothing here covers the whole view: the ground always shows through (`COVER_MOST`).

struct Storm {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), the metres a pixel takes, the time, s.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin; how many bolts show; the height of the view, m.
  corner: vec4f,
  // The cell's middle, m from the origin; its radius, m; its own number.
  cell: vec4f,
  // How far the cloud has grown (0..1), how heavy the rain falls (0..1), how far the cloud has come apart (0..1), the gust
  // (0..1, a gust of the wind at this moment).
  state: vec4f,
  // The wind, m/s east and south; the device pixels a css pixel takes; the cloud's thinness (0..1).
  wind: vec4f,
  // Of each bolt: where it strikes, m from the origin, how brightly it shines (0..1), its own number; and where it leaves
  // the cloud, m from the origin, the height of that, m, and whether it stays in the cloud (1) or reaches the ground (0).
  strikes: array<vec4f, 4>,
  leaves: array<vec4f, 4>,
  // The ground window over the view (web/src/map.ts `groundWindow`): its west, north, width and height, m (width 0: none).
  fine: vec4f,
}
@group(0) @binding(2) var<uniform> storm: Storm;
// The ground's fine height (red, green), and the depth of the liquid standing on it (blue), over the window `storm.fine`
// (lib/ground_window.wgsl), where the drops of rain strike water.
@group(0) @binding(7) var fine_tex: texture_2d<f32>;

const NOISE_K = 2111;
// No pixel is covered more than this: the ground shows through; a view inside the rain (no taller than `NEAR_VIEW_RADII`
// of the cell's radius) is covered no more than the second.
const COVER_MOST = 0.9; const NEAR_MOST = 0.42; const NEAR_VIEW_RADII = 0.45;
// The light of the sun and of the sky on a cloud lit flat, linear.
const SUN_RGB = vec3f(1.0, 0.95, 0.88); const SKY_RGB = vec3f(0.5, 0.58, 0.72);
// The light of a bolt: its channel's core and its glow, linear.
const BOLT_RGB = vec3f(1.0, 0.96, 0.9); const GLOW_RGB = vec3f(0.5, 0.6, 1.0);
// What the rain's veil reflects in the cloud's dark and where the sun reaches it, linear.
const VEIL_DARK = vec3f(0.09, 0.1, 0.13); const VEIL_LIT = vec3f(0.36, 0.38, 0.44);

// The cell's shape, in m: its base's height and its top's, at the most and as grown; the radius of its wide base and of
// its core; how far the core leans downwind at the top, the anvil's length and width, the thickness of the base.
const BASE_Z = 0.55; const TOP_Z = vec2f(0.8, 1.3); const SLAB_R = 0.85; const CORE_R = 0.5; const LEAN = 0.32;
const ANVIL = vec2f(1.5, 0.8); const CLOUD_SCALE = 1.7; const SLAB_THICK = 0.24;
// The noise: its first octave's cells are this many radii across; it rises this many cells a second and turns this many
// radians a second; it erodes the shape by this much.
const CELL_R = 0.07; const RISE = 0.2; const TURN_RATE = 0.04; const ERODE = 0.3;
// The march: this many steps through the cloud's height, this many taps toward the sun, how far each reaches (radii)
// and how much the cloud there darkens what it lights; and the shadow's march.
const MARCH = 30; const SUN_STEPS = 3; const SUN_REACH = vec3f(0.03, 0.2, 0.7); const SUN_SHADE = vec3f(5.5, 3.4, 2.6);
const SHADOW_STEPS = 12; const SHADOW_SLANT = 0.45;
// The cloud's opacity: a radius of dense cloud this thick (optical depth); the sun's light on it is this many times flat
// ground's.
const CLOUD_K = 20.0; const SUN_GAIN = 3.4;
// The octaves that show of noise whose cells are `size` m, at `e` m a pixel (the finest no less than 3 pixels), at most `most`.
fn octaves_of(size: f32, e: f32, most: i32) -> i32 { return clamp(i32(log2(max(size / (3.0 * e), 1.0))) + 1, 1, most); }

// Over `under`, premultiplied: `over` (premultiplied) on top.
fn over(top: vec4f, under: vec4f) -> vec4f { return top + (1.0 - top.a) * under; }

struct Cell {
  // The cloud's radius, m (`CLOUD_SCALE` times the brush's), the brush's radius, where the rain falls, m, the base's height and the top's, and the base's radius.
  r: f32, rr: f32, zb: f32, zt: f32, rb: f32,
  // The way the wind blows (a unit vector, east and south); how far the cloud grew; how far it has come apart.
  wd: vec2f, grow: f32, decay: f32,
  // The octaves that show.
  oct: i32, seed: i32,
  // The metres a pixel takes.
  e: f32,
}

fn cell_of(e: f32) -> Cell {
  var c: Cell;
  c.rr = storm.cell.z;
  c.r = CLOUD_SCALE * c.rr;
  c.grow = storm.state.x; c.decay = storm.state.z;
  c.zb = BASE_Z * c.r;
  c.zt = c.r * mix(TOP_Z.x, TOP_Z.y, c.grow);
  c.rb = c.r * (0.45 + 0.55 * c.grow);
  c.wd = normalize(storm.wind.xy + vec2f(1e-3, 0.0));
  c.oct = octaves_of(CELL_R * c.r, e, 4);
  c.seed = i32(storm.cell.w) % 16;
  c.e = e;
  return c;
}

// The turret `i` of the core (a dome of the cauliflower top): where its middle is, m from the cell's middle (east, south, up),
// and its radius, m. The first is the overshooting top at the middle; the rest stand about it, lower and smaller toward
// the rim, each leaning downwind as it rises, and swelling and sinking a little as the heat boils up.
const TURRETS = 15; const TURRET_R = vec2f(0.2, 0.46);
fn turret(i: i32, c: Cell) -> vec4f {
  let h1 = hash3(vec3i(i, 1, 0), NOISE_K + c.seed) * 0.5 + 0.5;
  let h2 = hash3(vec3i(i, 2, 0), NOISE_K + c.seed) * 0.5 + 0.5;
  let h3 = hash3(vec3i(i, 3, 0), NOISE_K + c.seed) * 0.5 + 0.5;
  let a = 6.2832 * h1;
  let reach = 0.6 * c.rb;
  let rho = select(reach * sqrt(h2), 0.0, i == 0);
  let u = 1.0 - rho / reach;
  let boil = 1.0 + 0.07 * sin(0.9 * storm.frame.w + 6.0 * h1);
  var r = c.r * mix(TURRET_R.x, TURRET_R.y, h3) * mix(0.65, 1.15, u) * (0.35 + 0.65 * c.grow) * boil;
  var z = c.zb + 0.6 * r + (c.zt - c.zb - 1.7 * r) * pow(u, 0.7) * (0.65 + 0.35 * h3);
  if (i == 0) { r = 0.4 * c.r * (0.35 + 0.65 * c.grow); z = c.zt - 0.9 * r; }
  // (Two more towers of the cluster, nearly as tall.)
  if (i == 1 || i == 2) { r = 0.27 * c.r * (0.35 + 0.65 * c.grow) * boil; z = c.zt - (1.2 + 0.4 * h3) * r; }
  let up = clamp((z - c.zb) / max(c.zt - c.zb, 1.0), 0.0, 1.0);
  let lean = c.wd * LEAN * c.r * up * up * c.grow;
  return vec4f(vec2f(cos(a), sin(a)) * rho + lean, z, r);
}

// The cloud's shape at `P` (m from the cell's middle, east, south, up): how deep inside it is, about -1 (far) to 1 (its
// heart): the turrets of the core piled on each other, the wide base with its ragged underside, and the anvil, a flat plate
// under the overshooting top.
fn shape_of(P: vec3f, c: Cell, under: f32) -> f32 {
  var core = -1.0;
  for (var i = 0; i < rolled(TURRETS); i++) {
    let t = turret(i, c);
    core = max(core, 1.0 - length(P - vec3f(t.xy, t.z)) / t.w);
  }
  // The base: a wide slab, its underside ragged (a lumpy floor `under` m deep).
  let slab_top = c.zb + SLAB_THICK * c.r;
  let slab = min(1.0 - length(P.xy) / (SLAB_R * c.rb), min((P.z - (c.zb - under)) / (0.1 * c.r), (slab_top - P.z) / (0.1 * c.r)));
  // The anvil: a flat plate, longer downwind than it is across, with a firm edge, level with the turrets' shoulders.
  let grown = ease(0.4, 0.95, c.grow);
  let lean = c.wd * LEAN * c.r * 0.6 * c.grow;
  let along = dot(P.xy - lean, c.wd) - 0.75 * c.r * grown;
  let across = dot(P.xy - lean, vec2f(-c.wd.y, c.wd.x));
  // (Its edge ragged and its body fibrous: noise stretched along the wind.)
  // (Fibres along the wind, none finer than a few pixels: a finer streak would only grain.)
  let fibre = noise(vec2f(along / (0.5 * c.r), across / max(0.05 * c.r, 5.0 * c.e)), NOISE_K + 90 + c.seed).x * 0.45 + 0.2 * noise(vec2f(along / (0.7 * c.r), across / max(0.02 * c.r, 4.0 * c.e)), NOISE_K + 92 + c.seed).x + 0.3 * noise(vec2f(along / (0.2 * c.r), across / (0.35 * c.r)), NOISE_K + 91 + c.seed).x;
  let plate = (1.0 - length(vec2f(along / (ANVIL.x * c.r * grown + 1.0), across / (ANVIL.y * c.r * grown + 1.0))) + 0.3 * fibre) * 1.6;
  let za = c.zt - 0.32 * c.r;
  let anvil = min(plate, min((P.z - (za - 0.05 * c.r)) / (0.04 * c.r), (za + 0.04 * c.r - P.z) / (0.04 * c.r)));
  return max(core, max(0.8 * slab, anvil)) - 1.5 * c.decay;
}

// The cloud's density 0..1 at `P` with `oct` octaves of puffs: the shape eroded by a little noise that rises and turns,
// the edge eased over `soft` of the shape's depth.
fn density_at(P: vec3f, c: Cell, oct: i32, soft: f32) -> f32 {
  let spin = TURN_RATE * storm.frame.w;
  let cs = cos(spin); let sn = sin(spin);
  let q = vec3f(cs * P.x - sn * P.y, sn * P.x + cs * P.y, P.z) / (CELL_R * c.r) + vec3f(0.0, 0.0, -RISE * storm.frame.w);
  let under = 0.07 * c.r * (0.5 + 0.5 * noise3(vec3f(P.xy / (0.25 * c.r), 0.0), NOISE_K + 3));
  return ease(0.0, soft, shape_of(P, c, under) + ERODE * fbm3(q, NOISE_K + 20 + c.seed, oct));
}

// The light of the bolts inside the cloud at `P` (m from the cell's middle): each bolt's flash is a glow about where it
// leaves the cloud.
fn within(P: vec3f, c: Cell) -> f32 {
  var s = 0.0;
  for (var k = 0; k < rolled(i32(storm.corner.z)); k++) {
    let f = storm.leaves[k];
    let d = (vec3f(f.xy - storm.cell.xy, f.z) - P) / (0.34 * c.r);
    s += storm.strikes[k].z * exp(-dot(d, d));
  }
  return s;
}

// The eye's march through the cell at ground point `rel` (m from the cell's middle) as the map draws it, at `e` m a pixel:
// what it gives back, light and cover premultiplied; `jitter` 0..1 moves the steps.
fn cloud_march(rel: vec2f, c: Cell, jitter: f32) -> vec4f {
  let reach = (SLAB_R * c.rb + 1.0 * c.r) + (ANVIL.x + 0.75) * c.r * ease(0.4, 0.95, c.grow);
  if (abs(rel.x) > reach || rel.y > reach || rel.y < -reach - MAP_VIEW.y * c.zt) { return vec4f(0.0); }
  let z_low = c.zb - 0.1 * c.r;
  let dz = (c.zt - z_low) / f32(MARCH);
  let seg = dz * length(vec2f(1.0, MAP_VIEW.y));
  var col = vec3f(0.0);
  var T = 1.0;
  // (From the top, nearest the eye, down to the base.)
  for (var s = 0; s < rolled(MARCH); s++) {
    let z = c.zt - (f32(s) + jitter) * dz;
    let P = vec3f(rel.x, rel.y + MAP_VIEW.y * z, z);
    let dens = density_at(P, c, c.oct, 0.3);
    if (dens > 0.004) {
      var sun = 1.0;
      for (var j = 0; j < rolled(SUN_STEPS); j++) {
        sun *= exp(-SUN_SHADE[j] * density_at(P + LIGHT * c.r * SUN_REACH[j], c, max(c.oct - 2 * j, 1), 0.3));
      }
      let zr = clamp((z - c.zb) / max(c.zt - c.zb, 1.0), 0.0, 1.0);
      // (The base is dark: the light that reaches it has crossed the whole cloud; the top and the anvil are lit.)
      let sky = SKY_RGB * mix(0.14, 0.7, zr) * (1.0 - 0.45 * clamp(dens, 0.0, 1.0));
      let albedo = mix(vec3f(0.8, 0.84, 0.9), vec3f(1.0, 1.0, 1.0), zr);
      // (What stands open to the sky above it is brilliant.)
      let open = exp(-SUN_SHADE[1] * density_at(P + vec3f(0.0, 0.0, 0.07 * c.r), c, 1, 0.3));
      var scatter = albedo * (SUN_RGB * SUN_GAIN * (0.7 * sun + 0.3 * open) * mix(0.45, 1.0, zr) + sky);
      // (Deep in the cloud the light is spent: what lies behind the first billows is dark.)
      scatter *= mix(0.75, 1.0, T);
      scatter += GLOW_RGB * 16.0 * within(P, c);
      let a = 1.0 - exp(-CLOUD_K * dens * seg / c.rb);
      col += T * a * scatter;
      T *= 1.0 - a;
      if (T < 0.02) { break; }
    }
  }
  return vec4f(col, 1.0 - T) * (1.0 - storm.wind.w);
}

// The cloud's shadow on the ground at `rel` (m from the cell's middle), 0..1: the sun's ray from there up through the cloud,
// the sun taken `SHADOW_SLANT` of as far from the vertical as it is, so the shade lies mostly under the cell.
fn cloud_shadow(rel: vec2f, c: Cell, jitter: f32) -> f32 {
  let slant = LIGHT.xy / LIGHT.z * SHADOW_SLANT;
  let reach = (SLAB_R * c.rb + 1.0 * c.r) + (ANVIL.x + 0.75) * c.r * ease(0.4, 0.95, c.grow) + length(slant) * c.zt;
  if (length(rel) > reach) { return 0.0; }
  let dz = c.zt / f32(SHADOW_STEPS);
  let seg = dz / LIGHT.z * SHADOW_SLANT;
  var tau = 0.0;
  for (var s = 0; s < rolled(SHADOW_STEPS); s++) {
    let z = (f32(s) + jitter) * dz;
    tau += density_at(vec3f(rel + slant * z, z), c, 2, 0.4 + 0.9 * z / c.zt) * seg;
  }
  return (1.0 - exp(-CLOUD_K * tau / c.rb)) * (1.0 - storm.wind.w);
}

// How far a drop's path leans over the ground for each m of height (m, east and south), and the way a streak of the fall
// lies on the map: up the screen, a little to the east with the wind.
fn rain_lean() -> vec2f { return storm.wind.xy * (0.5 / 9.0); }
fn fall_dir() -> vec2f { let l = rain_lean(); return normalize(vec2f(l.x, l.y - MAP_VIEW.y)); }

// The grain of a veil of rain at map point `p` (m): noise stretched along the fall and drifting down it, in octaves of
// stripes `w0` m across, half that, and so on, only those wider than a few pixels at `e` m a pixel; -1..1 about.
const GRAIN_LONG = 9.0; const GRAIN_OCTAVES = 6;
fn rain_grain(p: vec2f, e: f32, w0: f32, time: f32, seed: i32) -> f32 {
  let fall = fall_dir();
  let across = dot(p, vec2f(-fall.y, fall.x)); let along = dot(p, fall);
  var s = 0.0; var amp = 1.0; var w = w0;
  for (var i = 0; i < rolled(GRAIN_OCTAVES); i++) {
    let shown = ease(1.2 * e, 2.8 * e, w);
    s += amp * shown * noise(vec2f(across / w, along / (w * GRAIN_LONG) + time * (0.5 + 0.25 * f32(i))), NOISE_K + 170 + i + seed).x;
    amp *= 0.72; w *= 0.5;
  }
  return s * 0.6;
}

// Noise of the rain's weight over the ground at `g` (m from the cell's middle): shafts stretched along the way the rain
// leans, drifting with the wind and swept by the gust; 0..1.
fn curtains(g: vec2f, c: Cell, time: f32) -> f32 {
  let along = dot(g, c.wd); let across = dot(g, vec2f(-c.wd.y, c.wd.x));
  let sweep = vec2f(0.5 * along, across) / (0.12 * c.rr) - vec2f(0.45 * time, 0.0);
  let a = noise(sweep, NOISE_K + 40 + c.seed).x;
  let b = noise(sweep * vec2f(1.7, 3.1) + vec2f(5.3, 1.1), NOISE_K + 60 + c.seed).x;
  return clamp(0.62 + 0.5 * a + 0.28 * b, 0.0, 1.0);
}

// How heavily the rain falls at a ground point `g` (m from the cell's middle), 0..1: the cell's disc with a ragged edge,
// its shafts, and the gust.
fn rain_at(g: vec2f, c: Cell, time: f32) -> f32 {
  let edge = noise(g / (0.2 * c.rr) + vec2f(time * 0.2, 0.0), NOISE_K + 80 + c.seed).x;
  let disc = 1.0 - ease(0.45, 1.0, length(g) / (0.95 * c.rr * (0.5 + 0.5 * c.grow)) + 0.18 * edge);
  return disc * curtains(g, c, time) * mix(0.8, 1.15, storm.state.w) * storm.state.y;
}

// A fall of drops as streaks fixed to the screen's pixels: at pixel `q` (px), along `dir` (a unit vector, the way they fall),
// cells `w` px across and streaks `len` px long, `speed` px a second, of density `dens` (0..1), stream `k`: how bright.
fn streaks(q: vec2f, dir: vec2f, w: f32, len: f32, speed: f32, dens: f32, k: i32, time: f32) -> f32 {
  let side = vec2f(-dir.y, dir.x);
  let u = dot(q, side) / w;
  let v = (dot(q, dir) - speed * time) / (len * 2.6);
  let cell = floor(u);
  let r = noise(vec2f(cell * 0.731, 3.7), k).x * 0.5 + 0.5;
  let r2 = noise(vec2f(cell * 1.913 + 2.3, 9.1), k + 1).x * 0.5 + 0.5;
  let j = floor(v + r);
  let pos = fract(v + r);
  let on = noise(vec2f(cell * 0.377 + 11.0, j * 1.31), k + 2).x * 0.5 + 0.5;
  let across = abs(fract(u) - 0.5 - 0.22 * (r2 - 0.5));
  let line = 1.0 - ease(0.5 * 0.45, 0.5 * 0.45 + 0.5 / w, across);
  // (Bright at its head, its tail fading; the shorter part of the cell is the streak.)
  let shape = ease(0.0, 0.08, pos) * (1.0 - ease(0.1, 0.4, pos));
  return select(0.0, line * shape, on < dens);
}

// A bolt's offset from its straight line at the share `t` of its length `l`, and the slope of that (stream `k`): the
// channel's jags, a few octaves of noise, none at its ends.
fn jag(t: f32, l: f32, k: i32, amp: f32) -> vec2f {
  var off = 0.0; var slope = 0.0; var a = amp * l; var f = 2.0;
  for (var i = 0; i < 4; i++) {
    let n = noise(vec2f(t * f, 7.7 * f32(i)), k + i);
    off += a * n.x; slope += a * n.y * f / l;
    a *= 0.52; f *= 2.5;
  }
  let env = min(1.0, 5.0 * min(t, 1.0 - t));
  return vec2f(off * env, slope * env);
}

// One channel from `A` to `B` (m, in the ground's frame) at `p`: its core's weight and its glow's, for a channel of
// core half-width `w`.
fn channel(p: vec2f, A: vec2f, B: vec2f, k: i32, w: f32, amp: f32) -> vec2f {
  let ab = B - A;
  let l = max(length(ab), 1e-3);
  let dir = ab / l;
  let rel = p - A;
  let along = dot(rel, dir);
  let t = clamp(along / l, 0.0, 1.0);
  let j = jag(t, l, k, amp);
  let beyond = max(abs(along - 0.5 * l) - 0.5 * l, 0.0);
  let d = length(vec2f(beyond, (dot(rel, vec2f(-dir.y, dir.x)) - j.x) / sqrt(1.0 + j.y * j.y)));
  return vec2f(exp(-d * d / (w * w)), exp(-d / (7.0 * w)));
}

// The light of bolt `k` at `p` (m, the ground's frame): a channel from the cloud to the ground, its branches, and its
// glow; x its core, y its glow, z the bolt's flash on the ground and on the rain about where it strikes.
fn bolt(p: vec2f, k: i32, e: f32, c: Cell) -> vec3f {
  let b = storm.strikes[k];
  let f = storm.leaves[k];
  let power = b.z;
  let seed = i32(b.w);
  let strike = b.xy;
  let flash = power * exp(-length(p - strike) / (0.5 * c.rr));
  if (f.w > 0.5) { return vec3f(0.0, 0.0, 0.35 * flash); }
  let top = vec2f(f.x, f.y - MAP_VIEW.y * f.z);
  let l = length(strike - top);
  let w = max(1.3 * e * storm.wind.z, 0.35);
  let lo = min(top, strike) - 0.6 * l; let hi = max(top, strike) + 0.6 * l;
  var out = vec3f(0.0, 0.0, flash);
  if (any(p < lo) || any(p > hi)) { return out; }
  let main = channel(p, top, strike, seed, w, 0.1);
  out += vec3f(main, 0.0);
  // The branches: three forks off the channel, each running out and down.
  let dir = (strike - top) / max(l, 1e-3);
  let side = vec2f(-dir.y, dir.x);
  for (var i = 0; i < 3; i++) {
    let h = noise(vec2f(f32(i) * 3.3, 5.0), seed + 100).x * 0.5 + 0.5;
    let t0 = 0.18 + 0.2 * f32(i) + 0.12 * h;
    let j0 = jag(t0, l, seed, 0.1);
    let start = top + dir * t0 * l + side * j0.x;
    let turn = (select(-1.0, 1.0, (i + seed) % 2 == 0)) * (0.5 + 0.7 * h);
    let way = normalize(dir * cos(turn) + side * sin(turn) + vec2f(0.0, 0.25));
    let ch = channel(p, start, start + way * (0.3 + 0.12 * h) * l, seed + 7 * (i + 1), 0.55 * w, 0.2);
    out += vec3f(0.6 * ch, 0.0);
  }
  return out;
}

// The drops that strike the ground, small rings on water (`wet` 1) and a puff of spray on land, at ground point `p` (m from
// the map's corner): in cells of `SPLASH_M` m fixed to the world; their light, 0..1 about. Only near views draw them (a
// ring is a hand's breadth).
const SPLASH_M = 0.5;
fn drops(p: vec2f, e: f32, wet: f32, time: f32) -> f32 {
  var s = 0.0;
  let w = max(0.02, 1.1 * e);
  for (var layer = 0; layer < 2; layer++) {
    let q = p / SPLASH_M + vec2f(0.37, 0.61) * f32(layer);
    let id = floor(q);
    let f = fract(q) - 0.5;
    let r1 = noise(id * 0.713 + vec2f(1.3, 2.9) * f32(layer + 1), NOISE_K + 120).x * 0.5 + 0.5;
    let r2 = noise(id * 1.371 + vec2f(7.7, 3.1) * f32(layer + 1), NOISE_K + 121).x * 0.5 + 0.5;
    let r3 = noise(id * 2.217 + vec2f(4.1, 8.3) * f32(layer + 1), NOISE_K + 122).x * 0.5 + 0.5;
    let age = fract(time * (0.9 + 0.5 * r1) + r2);
    let at = (vec2f(r2, r3) - 0.5) * 0.25;
    let d = length(f - at) * SPLASH_M;
    // (On water: a ring that grows and fades. On land: a small flash of spray that is gone at once.)
    let ring_r = 0.03 + 0.2 * age;
    let ring = exp(-pow(d - ring_r, 2.0) / (w * w)) * (1.0 - age) * (1.0 - age);
    let puff = exp(-d * d / (3.0 * w * w)) * (1.0 - ease(0.0, 0.18, age)) * 0.6;
    s += select(puff, ring, wet > 0.5) * select(0.0, 1.0, r3 < 0.6);
  }
  return s;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = storm.frame.xy;
  pix_local = storm.corner.xy + v.px * storm.frame.z;
  let e = storm.frame.z;
  let time = storm.frame.w;
  let dpr = storm.wind.z;
  let c = cell_of(e);
  let rel = pix_local - storm.cell.xy;
  var light = vec3f(0.0);
  var cover = vec4f(0.0);
  let near = clamp(storm.corner.w / (NEAR_VIEW_RADII * c.rr), 0.0, 1.0);
  // The bolts: their channels' cores and glow, and their flash on the ground and the rain.
  var flash = 0.0; var channels = 0.0; var glow = 0.0;
  for (var k = 0; k < rolled(i32(storm.corner.z)); k++) {
    let b = bolt(pix_local, k, e, c);
    channels += b.x * storm.strikes[k].z; glow += b.y * storm.strikes[k].z; flash += b.z;
  }

  // (A view inside the rain takes the flash on the ground and the rain less: the ground always shows.)
  flash *= mix(0.3, 1.0, near);

  // The ground: its shade under the cloud, and its wet dark under the rain.
  let rain = rain_at(rel, c, time);
  // (The shadow's steps move from pixel to pixel, so the lumps of the base cast no layered edges.)
  let ign = fract(52.9829189 * fract(dot(v.px, vec2f(0.06711056, 0.00583715))));
  let shade = cloud_shadow(rel, c, ign) * 0.85 * storm.state.x;
  let wet = 0.2 * smoothstep(0.0, 0.5, rain);
  cover = over(vec4f(0.0, 0.0, 0.0, min(shade + wet, 0.78)), cover);

  // The mist low over the ground about the rain: grey, in billows.
  let mist_n = 0.5 + 0.5 * noise(rel / (0.12 * c.rr) + vec2f(0.2 * time, 0.0), NOISE_K + 140).x;
  let mist = clamp(rain * 1.3, 0.0, 1.0) * mist_n * 0.34 * mix(0.08, 1.0, near);
  let mist_rgb = vec3f(0.18, 0.2, 0.23) * (1.0 + 4.0 * flash);
  cover = over(vec4f(mist_rgb * mist, mist), cover);

  // The rain: marched through the heights under the base, each step's shaft shifted along the wind with its height.
  let lean = rain_lean();
  let zr_top = c.zb + 0.05 * c.r;
  let steps = 8;
  var column = 0.0;
  var lit = 0.0;
  for (var s = 0; s < rolled(steps); s++) {
    let z = zr_top * (f32(s) + 0.5) / f32(steps);
    let P = vec2f(rel.x, rel.y + MAP_VIEW.y * z) - lean * z;
    let d = rain_at(P, c, time);
    column += d;
    // (The sun reaches the near side of a shaft: the rain beside a lit gap shines.)
    lit += d * exp(-1.6 * rain_at(P + LIGHT.xy * 0.15 * c.rr, c, time));
  }
  column = column / f32(steps);
  lit = lit / f32(steps);
  let veil_thin = mix(0.65, 1.0, ease(0.5, 6.0, e));
  // (Soft curtains streaked along the fall, finer the nearer the view, drifting down it.)
  let stri = clamp(1.0 + 1.3 * rain_grain(pix_local, e, max(5.0 * e, 0.04 * c.rr), time, c.seed), 0.1, 2.3);
  let veil = (1.0 - exp(-1.2 * column * (zr_top / (0.3 * c.r)) * stri)) * veil_thin;
  let veil_rgb = mix(VEIL_DARK, VEIL_LIT, clamp(lit / max(column, 0.02), 0.0, 1.0) * 0.55) * (1.0 + 3.0 * flash);
  cover = over(vec4f(veil_rgb * veil, veil), cover);

  // The streaks: three layers of falling drops, each finer and fainter the farther it is, on top of the veil; the gust bends them.
  let sway = noise(pix_local / (0.3 * c.r) + vec2f(0.0, 0.3 * time), NOISE_K + 160).x;
  let lean_px = clamp(0.22 * storm.wind.x / 4.0 + 0.22 * sway * (0.3 + 0.7 * storm.state.w), -0.8, 0.8);
  let dir = normalize(vec2f(lean_px, 1.0));
  let q = v.px;
  var drops_seen = 0.0;
  drops_seen += 0.5 * streaks(q, dir, 2.4 * dpr, 16.0 * dpr, 760.0 * dpr, column * 1.1, NOISE_K + 200, time);
  drops_seen += 0.7 * streaks(q, normalize(vec2f(lean_px * 1.05, 1.0)), 3.8 * dpr, 28.0 * dpr, 980.0 * dpr, column * 0.9, NOISE_K + 210, time);
  drops_seen += 0.9 * streaks(q, normalize(vec2f(lean_px * 1.1, 1.0)), 6.5 * dpr, 52.0 * dpr, 1250.0 * dpr, column * 0.55, NOISE_K + 220, time);
  // (From afar a streak is under a pixel: it only grains the veil, so it fades out.)
  let streak_a = clamp(drops_seen, 0.0, 1.0) * 0.5 * (1.0 - ease(0.7, 2.5, e));
  let streak_rgb = (vec3f(0.55, 0.6, 0.66) + 2.5 * GLOW_RGB * flash) * 0.9;
  cover = over(vec4f(streak_rgb * streak_a, streak_a), cover);

  // Where the drops strike: rings on water, spray on land (the ground window says which is which).
  let at = storm.frame.xy + pix_local;
  let here = fine_at(at, storm.fine);
  let wet_here = select(0.0, 1.0, here.share > 0.0 && fine_ground(here).y > 0.04);
  let spray = drops(at, e, wet_here, time) * clamp(rain * 1.4, 0.0, 1.0) * wet_here * (1.0 - ease(0.08, 0.3, e));
  light += vec3f(0.55, 0.6, 0.66) * spray * 0.55 * mix(0.4, 1.0, near);

  // The cloud: its march.
  // (A view small against the cloud sees into its gloom: the cloud there fades to a dark thin veil, so the rain, the mist and the
  // wet ground show. The steps move from pixel to pixel, the more the thinner the cloud, so no layers show.)
  let gloom = 1.0 - ease(1.0, 3.0, storm.corner.w / c.r);
  let jitter = 0.5 + mix(0.3, 1.0, gloom) * (ign - 0.5);
  let cloud = cloud_march(rel, c, jitter) * storm.state.x * vec4f(vec3f(mix(1.0, 0.1, gloom)), mix(1.0, 0.25, gloom));
  cover = over(cloud * mix(0.45, 1.0, near), cover);

  // The lightning over all: the channels, their glow and the flash on the ground.
  // (A channel shows below the cloud's edge only: the cloud hides the rest, lit from within instead.)
  light += (BOLT_RGB * 3.2 * channels + GLOW_RGB * 0.9 * glow) * (1.0 - cloud.a) + vec3f(0.55, 0.62, 0.9) * 0.3 * flash;

  let most = mix(NEAR_MOST, COVER_MOST, near) * mix(1.0, 0.8, gloom);
  let a = min(cover.a, most);
  let base = srgb(cover.rgb / max(cover.a, 1e-4)) * a;
  let shine_light = min(srgb(light), vec3f(most));
  let shine = min(max(shine_light.r, max(shine_light.g, shine_light.b)), 1.0);
  let alpha = min(a + (1.0 - a) * shine * 0.9, most);
  let rgb = min(base * (1.0 - shine) + shine_light, vec3f(1.0));
  if (alpha <= 0.0 && dot(rgb, rgb) <= 0.0) { return vec4f(0.0); }
  return vec4f(rgb, alpha);
}
