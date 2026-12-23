// The Flood tool's storm cell as its two programs share it (storm.wgsl draws the rain and the lightning at the screen's
// pixels, stormcloud.wgsl the cloud and its shadow in the soft picture): the storm's uniforms, the cell's measures, and the
// marches of the cloud and of its shadow.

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
  // The share of the cloud's march steps beyond the fewest (web/src/frame-budget.ts).
  march: vec4f,
}
@group(0) @binding(2) var<uniform> storm: Storm;

const NOISE_K = 2111;
// No pixel is covered more than this: the ground shows through; a view inside the rain (no taller than `NEAR_VIEW_RADII`
// of the cell's radius) is covered no more than the second.
const COVER_MOST = STORM_MAX; const NEAR_MOST = 0.26; const NEAR_VIEW_RADII = 0.45;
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
  let steps = i32(mix(0.5 * f32(MARCH), f32(MARCH), storm.march.x));
  let dz = (c.zt - z_low) / f32(steps);
  let seg = dz * length(vec2f(1.0, MAP_VIEW.y));
  var col = vec3f(0.0);
  var T = 1.0;
  // (From the top, nearest the eye, down to the base.)
  for (var s = 0; s < rolled(steps); s++) {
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
