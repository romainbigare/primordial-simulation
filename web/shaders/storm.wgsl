// uses: draw.wgsl water.wgsl noise3.wgsl ground_window.wgsl storm_cloud.wgsl visibility.wgsl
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

  // Rain mist moves downwind and pools along the flooded margin inside the ground window.
  let at = storm.frame.xy + pix_local;
  let here = fine_at(at, storm.fine);
  let wet_here = here.share * ease(0.01, 0.10, fine_ground(here).y);
  let mist_n = 0.5 + 0.5 * noise((rel - storm.wind.xy * time) / (0.12 * c.rr), NOISE_K + 140).x;
  let mist = clamp(rain * 1.3, 0.0, 1.0) * mist_n * (0.23 + 0.18 * wet_here) * mix(0.3, 1.0, near);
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
  let spray = drops(at, e, wet_here, time) * clamp(rain * 1.4, 0.0, 1.0) * here.share * (1.0 - ease(0.08, 0.3, e));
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
