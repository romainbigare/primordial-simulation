// uses: draw.wgsl water.wgsl flame.wgsl
// The Meteor shower over the map (web/src/brush-meteor.ts, meteor.ts), drawn on a canvas of its own while bodies fall
// or what they left still shows. All of it is made here from noise, fixed to the world (its places in m), so nothing
// slides as the view moves:
// - a body falling: a white-hot head stretched along its way (its motion's blur) in a sheath of turbulent plasma and a
//   pale ionised glow; behind it high up a thin ionised streak, and low down a trail of fire that cools within a
//   second into smoke, which billows (domain-warped noise), widens and drifts with the wind as it ages, lit orange
//   from the fireball's side and shaded on its far side (its own shadow);
// - where it struck land: a flash; a fireball of billowing fire, its colour the glow of its heat (white, yellow,
//   orange, deep red) as it rises and cools into dark smoke; a ragged ring of blackened ground; the crater's floor
//   cracked and glowing with melt (ambientCG's Lava001, web/textures/meteor.jpg, its brightest threads only) as it
//   cools; and a column of dark smoke, thick and lit by the fire at its foot, thinning as it rises and drifts;
// - where it struck liquid: a burst of steam, a column of spray thrown up that falls back, a curtain of spray round it,
//   and a column of steam (its waves are the Tsunami's, wave.wgsl).
// The map's angled view draws a point z m above the ground `MAP_VIEW.y` z north of it: columns rise up the screen.
// Colours are the screen's shares, 0..1, premultiplied.

struct Shower {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), the metres a pixel takes, the time, s.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin; how many bodies fall and how many landed.
  corner: vec4f,
  // The wind, m/s east and south.
  wind: vec4f,
  // Of each body falling: where its head is drawn, m from the origin, its radius, m, and the share of its fall done;
  // where the top of its trail is drawn, m from the origin, its whole fall, s, and its own number.
  head: array<vec4f, 8>,
  tail: array<vec4f, 8>,
  // Of each landing: where, m from the origin, its crater's radius, m, and its age, s; whether in liquid (1) or not
  // (0), how strong what it left still is (0..1), its own number, and the share of its stroke's heat left in its floor.
  hit: array<vec4f, 8>,
  state: array<vec4f, 8>,
}
@group(0) @binding(2) var<uniform> shower: Shower;
@group(0) @binding(3) var melt_tex: texture_2d_array<f32>;
@group(0) @binding(4) var melt_sampler: sampler;

const NOISE_K = 1301;
// The ionised glow and streak, the sheath's light, and smoke: unlit, lit by fire, and steam and spray.
const ION_RGB = vec3f(0.6, 0.78, 1.0); const SMOKE_RGB = vec3f(0.11, 0.10, 0.095); const SMOKE_PALE_RGB = vec3f(0.28, 0.27, 0.26);
const LIT_RGB = vec3f(0.9, 0.36, 0.08); const STEAM_RGB = vec3f(0.86, 0.88, 0.9); const FLASH_RGB = vec3f(1.0, 0.75, 0.5);
// The head: blurred along its way over this many of its radii behind it; its glow this many radii wide.
const BLUR_HEADS = 2.5; const GLOW_HEADS = 4.0;
// The trail: fire burns in it for this long after the head passed (e^-(t / this), s); its smoke widens from this many
// head radii to this many more over the square root of its age in s; the streak is this share of the head wide, and
// shows above this share of the fall's height; the smoke thins out over this many s. Low down the smoke stands this many
// times wider (a column where the body tore through thick air), high up a third as wide.
const TRAIL_FIRE_S = 0.15; const TRAIL_WIDE = vec2f(1.0, 4.0); const LOW_WIDE = 2.2; const STREAK = 0.12; const STREAK_HIGH = vec2f(0.3, 0.75); const TRAIL_SMOKE_S = 14.0;
// Smoke billows in cells this many head radii across; its density is this opaque.
const BILLOW_HEADS = 1.6; const TRAIL_OPAQUE = 2.2;
// The fireball of a landing on land lasts this long, s; swells to this many crater radii in this share of it, rises
// this many radii; the flash lasts e^-(t / this), s.
const BALL_S = 2.2; const BALL_RADII = 1.1; const BALL_SWELL = 0.35; const BALL_RISE = 1.6; const FLASH_S = 0.12;
// The column of smoke (or steam): this many crater radii high at most, rising this many radii a second, this many
// radii wide at its foot and this much wider each radius up, thinning over e^-(z / this) radii.
const COLUMN_RADII = 9.0; const COLUMN_RISE = 1.6; const COLUMN_FOOT = 0.55; const COLUMN_SPREAD = 0.22; const COLUMN_THIN = 4.5;
// The blackened ring: from the rim out to this many crater radii, ragged by noise this many radii across.
const SCORCH_RADII = 1.9; const SCORCH_RAGGED = 0.3; const SCORCH = 0.45;
// The melt: its photograph laid this many m across; its threads glow where its light passes these; the floor glows
// within this share of the radius; it cools by e^-(t / this), s.
const MELT_M = 4.0; const CRACK_LIGHT = vec2f(0.42, 0.8); const FLOOR_RADII = 0.75; const COOL_S = 30.0;
// The spray of a landing in liquid: its column this many radii high, falling back over this many s; its curtain.
const SPRAY_RADII = 3.5; const SPRAY_S = 2.6;

// Billowing noise: `octaves` of gradient noise at `q` (cells), each twice finer and half as strong, its places warped by
// a slower noise first (domain warping, Quilez 2012), so the billows curl: -1..1 about.
fn billows(q: vec2f, k: i32, octaves: i32) -> f32 {
  let warp = vec2f(noise(0.45 * q, k + 7).x, noise(0.45 * q + vec2f(5.2, 1.3), k + 8).x);
  var x = q + 0.85 * warp;
  var s = 0.0;
  var a = 0.6;
  for (var i = 0; i < rolled(octaves); i++) {
    s += a * noise(x, k + i).x;
    x = 2.03 * x + vec2f(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}

// The octaves that show of noise whose cells are `size` m, seen at `e` m a pixel (the finest no less than 2 pixels), at
// most `OCTAVES_MOST`.
const OCTAVES_MOST = 7;
fn octaves_of(size: f32, e: f32) -> i32 { return clamp(i32(log2(max(size / (2.0 * e), 1.0))) + 1, 1, OCTAVES_MOST); }

// Light (rgb) and smoke (premultiplied rgba) at `p` of the falling body `k`, seen at `e` m a pixel at time `time`.
struct Seen { light: vec3f, smoke: vec4f }
fn falling(p: vec2f, k: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let h = shower.head[k];
  let t = shower.tail[k];
  let rh = h.z;
  let u = h.w;
  let path = t.xy - h.xy;
  let len = max(length(path), 1e-3);
  let dir = path / len;
  let rel = p - h.xy;
  let along = dot(rel, dir);
  let across = dot(rel, vec2f(-dir.y, dir.x));
  if (along < -6.0 * rh || along > len + 8.0 * rh || abs(across) > 12.0 * rh + 0.3 * along) { return out; }
  let seed = i32(t.w);
  // A point of the trail: when the head passed it (s ago) and how high it is (a share of the fall's height).
  let f = clamp(along / len, 0.0, 1.0);
  let age = u * t.z * f;
  let high = 1.0 - u * (1.0 - f);
  // The smoke drifts with the wind as it ages, and widens.
  let drift = shower.wind.xy * age;
  let q = p - drift - h.xy;
  let qa = dot(q, dir);
  let qc = dot(q, vec2f(-dir.y, dir.x));
  let wide = rh * (TRAIL_WIDE.x + TRAIL_WIDE.y * sqrt(age)) * mix(LOW_WIDE, 0.3, ease(0.1, STREAK_HIGH.y, high));
  let cell = BILLOW_HEADS * rh;
  let n = billows(vec2f(qa, qc) / cell + vec2f(0.0, 0.35 * time), NOISE_K + seed % 64, octaves_of(cell, e));
  let inside = 1.0 - abs(qc) / wide + 0.55 * n;
  let ends = ease(-0.5 * rh, 0.5 * rh, qa) * (1.0 - ease(0.85 * len, len, qa));
  let dens = ease(0.0, 0.7, inside) * ends;
  if (dens > 0.0) {
    // Lit from the fireball's side, shaded on its far side: the density a little toward the head against here.
    let toward = -normalize(rel + vec2f(1e-3));
    let n_lit = billows((vec2f(qa, qc) + 0.35 * cell * vec2f(dot(toward, dir), dot(toward, vec2f(-dir.y, dir.x)))) / cell + vec2f(0.0, 0.35 * time), NOISE_K + seed % 64, octaves_of(cell, e));
    let shade = clamp(0.55 + 1.4 * (n - n_lit), 0.15, 1.2);
    let lit = exp(-length(rel) / (3.0 * rh));
    let thin = mix(1.0, 0.35, ease(STREAK_HIGH.x, STREAK_HIGH.y, high)) * exp(-age / TRAIL_SMOKE_S);
    let a = (1.0 - exp(-TRAIL_OPAQUE * dens)) * thin;
    let rgb = mix(SMOKE_RGB, SMOKE_PALE_RGB, ease(0.0, 3.0, age) * ease(0.2, 0.7, high)) * shade + LIT_RGB * lit * shade * 1.4;
    out.smoke = vec4f(rgb * a, a);
    // Fire still burning in the fresh trail.
    let heat = exp(-age / TRAIL_FIRE_S) * clamp(inside + 0.3 * n, 0.0, 1.0) * ends;
    out.light += 1.4 * flame_rgb(1.15 * heat) * heat;
  }
  // The ionised streak high up: thin, pale, fading as it ages.
  let wi = max(STREAK * rh, 1.2 * e);
  out.light += ION_RGB * exp(-(across * across) / (wi * wi)) * ease(STREAK_HIGH.x, STREAK_HIGH.y, high) * exp(-age / 3.0) * ends * 1.4;
  // The head: stretched behind along its way, in turbulent plasma, a pale glow about it.
  let behind = select(along, along / (1.0 + BLUR_HEADS), along > 0.0);
  let r = length(vec2f(behind, across)) / rh;
  let plasma = billows(rel / (0.6 * rh) + vec2f(0.0, 6.0 * time), NOISE_K + 40, octaves_of(0.6 * rh, e));
  let core = ease(1.4, 0.2, r + 0.35 * plasma);
  out.light += 2.0 * flame_rgb(clamp(1.3 * (1.0 - 0.6 * r) + 0.2 * plasma, 0.0, 1.25)) * core;
  out.light += ION_RGB * 0.35 * exp(-r * r / (GLOW_HEADS * GLOW_HEADS)) * (0.4 + 0.6 * u);
  return out;
}

// Light and smoke at `p` of landing `k`, seen at `e` m a pixel at time `time`.
fn landing(p: vec2f, k: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let c = shower.hit[k];
  let s = shower.state[k];
  let rc = c.z;
  let age = c.w;
  let wet = s.x > 0.5;
  let strong = s.y;
  let seed = i32(s.z);
  let rel = p - c.xy;
  let d = length(rel) / rc;
  // The flash, over the whole view.
  out.light += FLASH_RGB * select(0.55, 0.25, wet) * exp(-age / FLASH_S) * min(sqrt(rc / 300.0), 1.5);
  if (d > COLUMN_RADII + 3.0 && rel.y > -0.5 * rc) { return out; }
  var ground = vec4f(0.0);
  if (!wet) {
    // The blackened ring and the glowing floor.
    let rag = billows(rel / (SCORCH_RAGGED * rc), NOISE_K + 20 + seed % 32, octaves_of(SCORCH_RAGGED * rc, e));
    let scorch = SCORCH * strong * ease(0.0, 0.6, age) * ease(0.6, 1.0, d) * (1.0 - ease(SCORCH_RADII - 0.5, SCORCH_RADII + 0.3, d + 0.45 * rag));
    ground = vec4f(0.0, 0.0, 0.0, scorch);
    let floor_heat = s.w * exp(-age / COOL_S) * (1.0 - ease(FLOOR_RADII - 0.25, FLOOR_RADII + 0.1, d + 0.15 * rag)) * ease(0.0, 0.4, age);
    if (floor_heat > 0.0) {
      let uv = p / MELT_M;
      let g = e / MELT_M;
      let lum = dot(textureSampleGrad(melt_tex, melt_sampler, uv, 0, vec2f(g, 0.0), vec2f(0.0, g)).rgb, vec3f(0.4, 0.45, 0.15));
      let threads = ease(CRACK_LIGHT.x, CRACK_LIGHT.y, lum);
      out.light += 1.6 * flame_rgb(0.25 + 0.75 * threads * floor_heat) * threads * floor_heat;
      // (The crust between the threads, dark.)
      ground = vec4f(0.0, 0.0, 0.0, max(ground.a, 0.3 * floor_heat * (1.0 - threads)));
    }
  }
  // The fireball (on land) or the burst of steam: billows swelling and rising, cooling to smoke.
  let bu = age / BALL_S;
  if (bu < 1.0) {
    let rb = rc * (0.4 + BALL_RADII * ease(0.0, BALL_SWELL, bu));
    let qb = (rel - vec2f(0.0, -rc * BALL_RISE * bu * bu)) / rb;
    let nb = billows(2.2 * qb + vec2f(0.0, 1.5 * age), NOISE_K + 30 + seed % 16, octaves_of(0.45 * rb, e));
    let body = 1.0 - length(qb) + 0.45 * nb;
    let dens = ease(0.0, 0.3, body);
    if (wet) {
      // (Steam in billows: lit on their sunward side, grey in their hollows, thin at their edges.)
      let a = 0.85 * ease(0.0, 0.6, body) * (1.0 - ease(0.4, 1.0, bu));
      out.smoke = vec4f(STEAM_RGB * (0.55 + 0.45 * clamp(nb + 0.5, 0.0, 1.0)) * a, a);
    } else {
      // (Hot within, its billows' edges and hollows cooler: dark smoke rolls over it from its rim as it rises.)
      let heat = clamp(1.4 * (1.0 - length(qb)) * (1.0 - 0.85 * bu) + 0.45 * nb, 0.0, 1.25);
      let fire = dens * (1.0 - ease(0.3, 0.8, bu)) * ease(0.12, 0.45, heat);
      out.light += 1.7 * flame_rgb(heat) * fire;
      let a = 0.92 * dens * clamp(1.0 - 2.2 * heat + 1.2 * bu, 0.0, 1.0) * (1.0 - ease(0.8, 1.0, bu));
      out.smoke = vec4f(mix(SMOKE_RGB, LIT_RGB, 0.5 * (1.0 - ease(0.3, 0.8, bu))) * a, a);
    }
  }
  // The column of smoke or steam: rising up the screen from the crater, leaning with the wind, billowing.
  let z = -rel.y / rc;
  let top = min(COLUMN_RISE * age, COLUMN_RADII);
  if (z > -0.5 && z < top + 1.0) {
    let lean = shower.wind.x / 4.0 * max(z, 0.0);
    let x = rel.x / rc - lean;
    let half = COLUMN_FOOT + COLUMN_SPREAD * max(z, 0.0);
    // (Its billows one size all up the column: a size that grew with height would shear the noise as it rises.)
    let cell = 0.8 * rc;
    let nc = billows(vec2f(rel.x - lean * rc, rel.y + COLUMN_RISE * 0.6 * rc * time) / cell, NOISE_K + 50 + seed % 16, octaves_of(cell, e));
    let inside = 1.0 - abs(x) / half + 0.6 * nc;
    let a = strong * ease(0.0, 0.6, inside) * exp(-max(z, 0.0) / COLUMN_THIN) * (1.0 - ease(top - 0.5, top + 1.0, z)) * ease(-0.5, 0.3, z) * ease(0.3, 1.2, age);
    let fire = select(exp(-max(z, 0.0) / 0.9) * exp(-age / 20.0), 0.0, wet);
    let rgb = select(mix(SMOKE_RGB, SMOKE_PALE_RGB, ease(1.0, COLUMN_RADII, z)) + LIT_RGB * fire, STEAM_RGB, wet) * (0.7 + 0.5 * clamp(nc, -0.5, 0.6));
    let col = vec4f(rgb * a, a);
    out.smoke = out.smoke + (1.0 - out.smoke.a) * col;
  }
  // The spray of a landing in liquid: a column thrown up that falls back, and a curtain round it.
  if (wet && age < SPRAY_S) {
    let su = age / SPRAY_S;
    let ns = billows(rel / (0.35 * rc) + vec2f(0.0, 4.0 * age), NOISE_K + 60, octaves_of(0.35 * rc, e));
    let high = SPRAY_RADII * 4.0 * su * (1.0 - su);
    let colx = rel.x / rc;
    let coly = -rel.y / rc;
    let column = ease(0.0, 0.5, 1.0 - abs(colx) / (0.35 + 0.15 * coly) + 0.5 * ns) * ease(-0.3, 0.2, coly) * (1.0 - ease(high - 0.4, high + 0.3, coly));
    let ring = ease(0.25, 0.0, abs(d - (0.8 + 0.7 * su)) + 0.15 * ns) * (1.0 - su);
    let a = clamp(0.85 * max(column, ring) * (1.0 - ease(0.7, 1.0, su)), 0.0, 0.9);
    out.smoke = vec4f(STEAM_RGB * (0.6 + 0.4 * clamp(ns + 0.5, 0.0, 1.0)) * a, a) + (1.0 - a) * out.smoke;
  }
  out.smoke = out.smoke + (1.0 - out.smoke.a) * ground;
  return out;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let e = shower.frame.z;
  let time = shower.frame.w;
  var light = vec3f(0.0);
  var smoke = vec4f(0.0);
  for (var k = 0; k < rolled(i32(shower.corner.w)); k++) {
    let s = landing(pix_local, k, e, time);
    light += s.light;
    smoke = s.smoke + (1.0 - s.smoke.a) * smoke;
  }
  for (var k = 0; k < rolled(i32(shower.corner.z)); k++) {
    let s = falling(pix_local, k, e, time);
    light += s.light * (1.0 - smoke.a);
    smoke = s.smoke + (1.0 - s.smoke.a) * smoke;
  }
  let shine = min(0.85 * max(light.r, max(light.g, light.b)), 1.0);
  let rgb = light + (1.0 - shine) * smoke.rgb;
  let a = shine + (1.0 - shine) * smoke.a;
  if (a <= 0.0) { return vec4f(0.0); }
  return vec4f(min(rgb / a, vec3f(1.0)) * a, a);
}
