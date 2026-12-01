// The cloud a meteor's blast raises over land (meteor.wgsl `landing`): a fireball that lifts and cools into a tall column
// of soot and dust under a billowing cap, seen from the map's angled view as a volume. It is marched ray by ray from the
// eye through a density field made of the cap, its rolled rim, the stem and the flare of dust at the foot, each eroded by
// 3D noise that rolls and rises with it. The sun reaches each step through the cloud itself (a few taps toward `LIGHT`),
// so its sunward side is lit brown and its far side is in its own shade; the same march along the sun's rays down to the
// ground gives the cloud's shadow there. The fire under it lights it orange from below while it burns.

// The cloud's size over time and its place: its cap, m (`rb`), and the height of the cap's middle (`zc`) and of its top
// (`zt`), m; the stem's radius at its foot (`flare`), m; the time (`clock`, s), the crater's radius (`rc`, m); the octaves of
// noise that show (`oct`) and the stream of the landing (`seed`).
struct Blast { rc: f32, rb: f32, zc: f32, zt: f32, flare: f32, clock: f32, oct: i32, seed: i32 }

// The cap is this many radii across at first, and grows to this many more over e^-(t / `CAP_SWELL_S`) and by `CAP_CREEP` of
// a radius a second; its middle stands this many radii up at first and rises this many more over e^-(t / `CAP_RISE_S`).
const CAP_R = vec2f(0.8, 1.7); const CAP_SWELL_S = 2.5; const CAP_CREEP = 0.04; const CAP_Z = vec2f(0.6, 5.0); const CAP_RISE_S = 9.0;
// The cap's height as a share of its radius: a ball at first, an oblate dome in `CAP_FLAT_S` s; its rim rolled in a ring this
// share of the cap's radius thick.
const CAP_FLAT = vec2f(1.0, 0.6); const CAP_FLAT_S = vec2f(0.5, 4.0); const ROLL_THICK = 0.3;
// The stem is this share of the cap's radius across, wider lower down by this much, from `STEM_S` s on.
const STEM_R = 0.2; const STEM_BELLY = 0.1; const STEM_S = vec2f(0.8, 2.2);
// The high wind carries the top this many times as fast as the ground's, from the ground up to the cap.
const HIGH_WIND = 3.0;
// The noise: its first octave is this many cells across the cap's radius and its edge is eroded by this much of it.
const BILLOW_CELLS = 3.0; const ERODE = 0.6; const BILLOW_RISE = 0.3;
// The march: this many steps through the cloud's height, this many taps toward the sun, how far each reaches (cap radii)
// and how much the cloud there darkens what it lights.
const MARCH_STEPS = 32; const SUN_STEPS = 3; const SUN_REACH = vec3f(0.03, 0.25, 0.9); const SUN_SHADE = vec3f(3.0, 1.8, 1.4);
// The sun's light on the cloud is this many times what it is on flat ground (the cloud is dark, and the sun low).
const SUN_GAIN = 2.8;
// Its opacity: a cap radius of dense cloud this thick (optical depth).
const CLOUD_K = 10.0;
// What the column reflects, linear: its soot, and the dust it lifts (browner and brighter).
const COLUMN_SOOT = vec3f(0.025, 0.021, 0.018); const COLUMN_DUST = vec3f(0.15, 0.108, 0.07);

fn blast_for(rc: f32, clock: f32, e: f32, seed: i32) -> Blast {
  var b: Blast;
  b.rc = rc; b.clock = clock; b.seed = seed;
  b.rb = rc * (CAP_R.x + CAP_R.y * (1.0 - exp(-clock / CAP_SWELL_S)) + CAP_CREEP * clock);
  b.zc = rc * (CAP_Z.x + CAP_Z.y * (1.0 - exp(-clock / CAP_RISE_S)));
  let flat = mix(CAP_FLAT.x, CAP_FLAT.y, ease(CAP_FLAT_S.x, CAP_FLAT_S.y, clock));
  b.zt = b.zc + (flat + 0.1) * b.rb;
  b.flare = 1.1 * rc;
  b.oct = clamp(octaves_of(b.rb / BILLOW_CELLS, e), 1, 4);
  return b;
}

fn flatness(clock: f32) -> f32 { return mix(CAP_FLAT.x, CAP_FLAT.y, ease(CAP_FLAT_S.x, CAP_FLAT_S.y, clock)); }

// How far the cloud's middle is carried by the wind at height `z`, m (east, south): nothing at the ground, the high wind's
// at the cap.
fn drift_at(b: Blast, z: f32) -> vec2f { return shower.wind.xy * b.clock * (1.0 + (HIGH_WIND - 1.0) * ease(0.0, b.zc, z)); }

// A word of the point `i` (a lattice point) of stream `k`, -1..1 (Jarzynski and Olano 2020, `lowbias`-like mix).
fn hash3(i: vec3i, k: i32) -> f32 {
  var h = bitcast<u32>(i.x) * 0x8da6b343u ^ bitcast<u32>(i.y) * 0xd8163841u ^ bitcast<u32>(i.z) * 0xcb1ab31fu ^ bitcast<u32>(k) * 0x9e3779b9u;
  h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u;
  return f32(h) * (2.0 / 4294967296.0) - 1.0;
}

// Value noise in 3D at `p` (cells) of stream `k`, -1..1, quintic-eased.
fn noise3(p: vec3f, k: i32) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let c = vec3i(i);
  let x00 = mix(hash3(c, k), hash3(c + vec3i(1, 0, 0), k), u.x);
  let x10 = mix(hash3(c + vec3i(0, 1, 0), k), hash3(c + vec3i(1, 1, 0), k), u.x);
  let x01 = mix(hash3(c + vec3i(0, 0, 1), k), hash3(c + vec3i(1, 0, 1), k), u.x);
  let x11 = mix(hash3(c + vec3i(0, 1, 1), k), hash3(c + vec3i(1, 1, 1), k), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

// `oct` octaves of it, each twice finer and half as strong, turned from the last: -0.7..0.7 about.
const TURN3 = mat3x3f(0.8, 0.6, 0.0, -0.48, 0.64, 0.6, 0.36, -0.48, 0.8);
fn fbm3(p: vec3f, k: i32, oct: i32) -> f32 {
  var q = p;
  var s = 0.0;
  var a = 0.5;
  for (var i = 0; i < rolled(oct); i++) {
    s += a * noise3(q, k + i);
    q = TURN3 * q * 2.03 + vec3f(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}

// The cloud's shape at `P` (m from the strike, east, south, up): how deep inside it is, about -1 (far) to 1 (its heart):
// the cap, its rolled rim, the stem and the dust's flare at its foot.
fn blast_shape(P: vec3f, b: Blast) -> f32 {
  let d = P.xy - drift_at(b, P.z);
  let flat = flatness(b.clock);
  let rho = length(d);
  let cap = 1.0 - length(vec3f(d / b.rb, (P.z - b.zc) / (flat * b.rb)));
  let ring = 1.0 - length(vec2f(rho / b.rb - 0.78, (P.z - (b.zc - 0.28 * b.rb)) / (ROLL_THICK * b.rb))) / 0.5;
  let u = clamp(P.z / max(b.zc, 1.0), 0.0, 1.0);
  let reach = b.rb * (STEM_R + STEM_BELLY * (1.0 - u) * (1.0 - u)) + b.flare * exp(-P.z / (0.5 * b.rc));
  // (A signed share: positive inside the stem's span, negative outside, so no empty place reads as the cloud.)
  let life = (b.clock - STEM_S.x) / (STEM_S.y - STEM_S.x);
  let stem = min(min(1.0 - rho / reach, (P.z + 0.05 * b.rc) / (0.3 * b.rc)), min((b.zc - P.z) / (0.3 * b.rb), life));
  return max(cap, max(0.9 * ring, stem));
}

// The density 0..1 at `P` with `oct` octaves of billows: the shape eroded by noise that is the cap's own (it grows with it)
// and rolls up through it.
fn blast_density(P: vec3f, b: Blast, oct: i32) -> f32 { return blast_density_soft(P, b, oct, 0.3); }
// The same with its edge eased over `soft` of the shape's depth (a shadow's, softer the higher what casts it).
fn blast_density_soft(P: vec3f, b: Blast, oct: i32, soft: f32) -> f32 {
  let c = vec3f(drift_at(b, P.z), b.zc);
  let q = (P - c) * (BILLOW_CELLS / b.rb) + vec3f(0.0, 0.0, -BILLOW_RISE * b.clock);
  return ease(0.0, soft, blast_shape(P, b) + ERODE * fbm3(q, NOISE_K + 200 + b.seed % 16, oct));
}

// The eye's march through the cloud at ground point `rel` (m from the strike) as the map draws it, at `e` m a pixel: what
// it gives back, light and cover premultiplied (`Seen.cover`'s form), its shadow's own work being `blast_shadow`'s.
// `heat` is how hot its fire still runs (1 at first, 0 when out); `soot` how black it is, 0..1; `exposure` the eye's; `under`
// how strongly the fire below still lights it.
fn blast_march(rel: vec2f, b: Blast, heat: f32, soot: f32, under: f32, exposure: f32, jitter: f32) -> vec4f {
  let reach = 1.35 * b.rb + 0.5 * b.flare + length(shower.wind.xy) * b.clock * HIGH_WIND;
  if (abs(rel.x) > reach || rel.y > reach || rel.y < -reach - MAP_VIEW.y * b.zt) { return vec4f(0.0); }
  let dz = b.zt / f32(MARCH_STEPS);
  let seg = dz * length(vec2f(1.0, MAP_VIEW.y));
  var col = vec3f(0.0);
  var T = 1.0;
  // (From the top, nearest the eye, down to the ground.)
  for (var s = 0; s < rolled(MARCH_STEPS); s++) {
    let z = b.zt - (f32(s) + jitter) * dz;
    let P = vec3f(rel.x, rel.y + MAP_VIEW.y * z, z);
    let dens = blast_density(P, b, b.oct);
    if (dens > 0.004) {
      var sun = 1.0;
      for (var j = 0; j < rolled(SUN_STEPS); j++) {
        sun *= exp(-SUN_SHADE[j] * blast_density(P + LIGHT * b.rb * SUN_REACH[j], b, max(b.oct - 2 * j, 1)));
      }
      let zr = clamp(z / max(b.zt, 1.0), 0.0, 1.0);
      let dusty = clamp(ease(1.5, 8.0, b.clock) * 0.7 + 0.4 * exp(-z / b.rb) + 0.25 * noise3(P * (3.0 / b.rb), NOISE_K + 230), 0.0, 1.0);
      let albedo = mix(COLUMN_SOOT, COLUMN_DUST, dusty * (1.0 - 0.5 * soot));
      let sky = SKY_RGB * SKY_SHARE * (0.55 + 0.45 * zr);
      var scatter = albedo * (SUN_RGB * SUN_GAIN * sun * (1.0 - SKY_SHARE) + sky);
      // (Lit from within where it burns, and from below by the fire on the ground.)
      let core = clamp(blast_shape(P, b) * 1.3, 0.0, 1.0);
      let fire = heat * (0.3 + 1.1 * core) * (1.0 - 0.9 * soot);
      let from_below = under * (1.0 - ease(0.0, b.zc + 0.5 * b.rb, z)) * (0.5 + 0.5 * (1.0 - sun));
      scatter += flame_rgb(clamp(fire, 0.0, 1.3)) * fire * 3.0 * exposure + flame_rgb(0.55) * from_below * 0.3 * exposure;
      let a = 1.0 - exp(-CLOUD_K * dens * seg / b.rb);
      col += T * a * scatter;
      T *= 1.0 - a;
      if (T < 0.02) { break; }
    }
  }
  return vec4f(col, 1.0 - T);
}

// The cloud's shadow on the ground at `rel`, 0..1: the sun's ray from there up through the cloud.
fn blast_shadow(rel: vec2f, b: Blast) -> f32 {
  let slant = LIGHT.xy / LIGHT.z;
  // (The nearest the ray comes to the cloud's axis between the ground and the cloud's top, m: the cloud is only marched
  // where it can touch it.)
  let along = clamp(-dot(rel, slant) / max(dot(slant, slant), 1e-6), 0.0, b.zt);
  if (length(rel + slant * along) > 2.2 * b.rb + b.flare + length(shower.wind.xy) * b.clock * HIGH_WIND) { return 0.0; }
  let dz = b.zt / f32(MARCH_STEPS);
  let seg = dz / LIGHT.z;
  var tau = 0.0;
  for (var s = 0; s < rolled(MARCH_STEPS); s++) {
    let z = (f32(s) + 0.5) * dz;
    tau += blast_density_soft(vec3f(rel + slant * z, z), b, 3, 0.3 + 0.9 * z / b.zt) * seg;
  }
  return 1.0 - exp(-CLOUD_K * tau / b.rb);
}
