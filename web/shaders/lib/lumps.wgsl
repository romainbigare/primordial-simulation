// The lumps of earth that Stomp and Flick throw and the drops of water where they strike liquid: where each is now, as
// its picture (blow_soil.wgsl) and its shadow (blow_soil_shadow.wgsl) share it. The finger is never seen: a front runs along the
// strip it sweeps, and where it passes the turf is torn up, soil and clods thrown up and out to both sides. A body that falls,
// or a boot's press, raises a rain of soil: lumps of earth with turf, each flying its own arc, spinning, its shadow on the
// ground, landing and lying a while; where a thrown body falls in water, the same as water (a throw below 0). Each lump is one
// instance: the gusts' `SPRAY` places (those that are dust stand empty), then `LUMPS_SHAPED` places of each rain.
//
// A clod is a lump of torn turf seen by the map's camera and lit by the map's sun, in `CLOD_VARIANTS` shapes (the last
// `CLOD_CRUMBS` crumbs of soil with no turf) each in `CLOD_TUMBLES` turns about the east-west axis (0 grass up, 4 upside down).

// A clod is this wide at most, m, for a blow of 30 m, and this share of it at least; one under `CRUMB_M` (its radius) is mostly a crumb of soil. A shadow is read of the picture with its height squashed by this share.
const THROWN_M = 2.4; const THROWN_LEAST = 0.1; const CRUMB_M = 0.22; const FOOT_SQUASH = 1.1;
// The gust's front takes this long along its strip, s, and its spray flies this long.
const GUST_WAVE_S = 0.3; const SPRAY_S = 2.4;

// A lump as the vertex stage finds it: the ground place under it, m from the origin, its lowest point over the ground, m, its
// radius, m, its shape and turn of the atlas, how much of it shows, and whether it is water.
struct Lump { g: vec2f, z: f32, rc: f32, v: i32, k: i32, gone: f32, wet: bool }

fn no_lump() -> Lump { return Lump(vec2f(0.0), 0.0, 0.0, 0, 0, 0.0, false); }

fn feet_of(v: i32, k: i32) -> f32 { let i = v * CLOD_TUMBLES + k; return blow.feet[i / 4][i % 4]; }

// The height of its flight `tf` s after it left the ground at `vz` m/s.
fn flown_z(vz: f32, tf: f32) -> f32 { return max(vz * tf - 4.905 * tf * tf, 0.0); }

// The shape of a lump of radius `rc` m: a crumb of soil for the small ones (and some larger), else turf.
fn shape_of(rc: f32, shaped: f32, crumbed: f32, small: f32, large: f32) -> i32 {
  let crumb = (rc < CRUMB_M && small < 0.75) || large > 0.93;
  return select(i32(shaped * f32(CLOD_VARIANTS - CLOD_CRUMBS)), CLOD_VARIANTS - CLOD_CRUMBS + i32(crumbed * f32(CLOD_CRUMBS)), crumb);
}

// The turns of a lump's flight yet to run, a share of its whole flight.
fn turns_left(tf: f32, fall: f32) -> f32 { let left = 1.0 - tf / max(fall, 1e-3); return left * sqrt(left); }

// The clod `i` of the rain `k`: where it is now. It leaves the ground, flies its arc turning (its turn runs through the atlas's turns and slows to the one it lands in) and lies where it fell, a while.
fn rain_lump(k: i32, i: i32) -> Lump {
  let c = blow.clod[k];
  let b = blow.clod_b[k];
  let seed = i32(blow.clod_c[k].x);
  let hw = c.z;
  let hl = c.w;
  let ang = b.x;
  let wet = b.y < 0.0;
  let throwm = max(b.y, 0.0);
  let age = b.z;
  let life = b.w;
  let size = max(hl, hw) * 2.0;
  let scale = clamp(sqrt(size / BLOW_M), BLOW_SCALE_LEAST, BLOW_SCALE_MOST);
  let r1 = pick(seed, i, 21);
  let r2 = pick(seed, i, 22);
  let r3 = pick(seed, i, 23);
  let r4 = pick(seed, i, 24);
  let r5 = pick(seed, i, 25);
  let r6 = pick(seed, i, 26);
  let r7 = pick(seed, i, 27);
  let r8 = pick(seed, i, 28);
  let t = age - 0.06 * r5;
  if (t < 0.0) { return no_lump(); }
  let s0 = c.xy + rot(vec2f((2.0 * r1 - 1.0) * hl * 0.9, (2.0 * r2 - 1.0) * hw * 0.9), ang);
  var way = s0 - c.xy;
  if (throwm > 0.0) { way = rot(dir_of(ang), (r3 - 0.5) * 0.9); } else { if (length(way) > 0.01) { way = normalize(way); } else { way = dir_of(6.28 * r3); } }
  let vh = select((2.0 + 9.0 * r3) * scale, (6.0 + 22.0 * r3) * (0.4 + 0.1 * throwm / 80.0) * scale, throwm > 0.0);
  let vz = (3.0 + 9.0 * r4) * scale;
  // The lump leaves the ground, rises and falls; once down it lies where it fell (water falls back into the water).
  let fall = 2.0 * vz / 9.81;
  let tf = min(t, fall);
  let z = flown_z(vz, tf);
  let g = s0 + way * vh * (tf - 0.18 * tf * tf / max(fall, 1e-3));
  // Its size: many small ones and few large (the square of a draw), `THROWN_M` m across (the diameter) at most for a blow of 30 m.
  let rc = 0.5 * THROWN_M * mix(THROWN_LEAST, 1.0, r6 * r6) * clamp(sqrt(size / 30.0), 0.6, 1.5) * select(1.0, 0.45, wet);
  let gone = select(1.0 - ease(0.8 * life, life, t), 1.0 - ease(fall * 0.9, fall, t), wet);
  if (gone <= 0.0) { return no_lump(); }
  if (wet) { return Lump(g, z, rc, 0, 0, gone, true); }
  // How it lies (grass up mostly, upside down or on an edge) and how it tumbles.
  let shape = shape_of(rc, r1, r3, r7, r7);
  let rest = select(select(0, 4, r4 < 0.3), select(2, 6, r8 < 0.5), r4 > 0.8);
  let turns = 1.0 + floor(2.5 * r5);
  let turn = (rest + i32(select(-1.0, 1.0, r8 > 0.5) * round(turns * f32(CLOD_TUMBLES) * turns_left(tf, fall))) + 8 * CLOD_TUMBLES) % CLOD_TUMBLES;
  return Lump(g, z, rc, shape, turn, gone, false);
}

// The clod `i` of the spray of the gust `k` (every third place is a puff of dust, blow_dust.wgsl).
fn spray_lump(k: i32, i: i32) -> Lump {
  if (i % 3 == 1) { return no_lump(); }
  let q = blow.gust[k];
  let h = blow.gust_b[k];
  let angle = q.z;
  let sweep = q.w;
  let wide = h.x;
  let throwm = h.y;
  let seed = i32(h.w);
  let r1 = pick(seed, i, 31);
  let r2 = pick(seed, i, 32);
  let r3 = pick(seed, i, 33);
  let r4 = pick(seed, i, 34);
  let r5 = pick(seed, i, 35);
  let r6 = pick(seed, i, 36);
  let t = h.z - GUST_WAVE_S * r1;
  if (t < 0.0 || t > SPRAY_S) { return no_lump(); }
  let d = dir_of(angle);
  let side = vec2f(-d.y, d.x);
  let s = wide / 7.0;
  let sgn = select(-1.0, 1.0, r2 > 0.5);
  let start = q.xy + d * (sweep * r1) + side * ((r3 - 0.5) * wide);
  let ease_out = t - 0.35 * t * t;
  let g = start + (side * (sgn * (3.0 + 8.0 * r4) * s) + d * ((5.0 + 0.04 * throwm) * (0.5 + r5))) * ease_out;
  let vz = (3.0 + 9.0 * r6) * s;
  let fall = 2.0 * vz / 9.81;
  let tf = min(t, fall);
  let rc = 0.5 * THROWN_M * mix(THROWN_LEAST, 0.7, r6 * r6) * s;
  let gone = 1.0 - ease(0.6 * SPRAY_S, SPRAY_S, t);
  let turn = (i32(select(-1.0, 1.0, r4 > 0.5) * round((1.0 + floor(2.5 * r5)) * f32(CLOD_TUMBLES) * turns_left(tf, fall))) + 8 * CLOD_TUMBLES) % CLOD_TUMBLES;
  return Lump(g, flown_z(vz, tf), rc, shape_of(rc, r2, r3, r1, r1), turn, gone, false);
}

// The picture of the clod `v` in its turn `k`, radius `rc` m, at `rel` m from its middle (east, south): its colour in the screen's shares, premultiplied; `soft`: the blur, m.
fn clod_look(rel: vec2f, rc: f32, v: i32, k: i32, soft: f32) -> vec4f {
  let cell = blow.clay.z;
  let mpt = rc / blow.clay.w;
  let s = rel / mpt;
  if (abs(s.x) >= 0.5 * cell || abs(s.y) >= 0.5 * cell) { return vec4f(0.0); }
  let uv = (vec2f(f32(v), f32(k)) * cell + 0.5 * cell + s) / blow.clay.xy;
  let c = textureSampleLevel(clay_tex, boot_sampler, uv, clamp(log2(max(soft / mpt, 1.0)), 0.0, CLAY_LOD_MOST));
  return vec4f(c.rgb * c.a, c.a);
}

// A clod is seen with its middle `feet_of` radii up the screen from its foot (the map draws a height K up the screen), its lowest point `z` m over the ground place `g`: that middle's height, m.
fn middle_of(l: Lump) -> f32 { return l.z + feet_of(l.v, l.k) * l.rc; }

// The softness of its shadow, m, the higher it is the softer, and how far its thickness smears it, m.
fn lump_blur(l: Lump) -> f32 { let e = blow.frame.z; return max(e, 0.04 * l.rc) + 0.05 * l.rc + 0.04 * l.z; }
fn lump_smear(l: Lump) -> f32 { return SHADOW_RUN * 0.6 * feet_of(l.v, l.k) * l.rc; }

// A clod's shadow is its own shape laid on the ground along the sun: the middle's shadow lies `SHADOW_RUN` m on each axis for each m of height, its thickness smears it the same way.
fn clod_shadow(p: vec2f, l: Lump) -> f32 {
  let lay = p - l.g - vec2f(SHADOW_RUN * middle_of(l));
  let blur = lump_blur(l);
  let smear = lump_smear(l);
  var cover = 0.0;
  for (var j = -1; j <= 1; j++) {
    let at = lay + vec2f(smear * f32(j));
    cover = max(cover, clod_look(vec2f(at.x, at.y * FOOT_SQUASH), l.rc, l.v, l.k, blur).a);
  }
  return cover * 0.62 * l.gone * (1.0 - 0.45 * ease(0.0, 8.0, l.z));
}

// The lump of instance `n`, or none.
fn lump_of(n: i32) -> Lump {
  let spray = i32(blow.corner.w) * SPRAY;
  if (n < spray) { return spray_lump(n / SPRAY, n % SPRAY); }
  let j = n - spray;
  let k = j / LUMPS_SHAPED;
  // (A shape with no length is a place a body fell: it throws few lumps.)
  if (j % LUMPS_SHAPED >= select(LUMPS_FALL, LUMPS_SHAPED, blow.clod[k].w > 0.0)) { return no_lump(); }
  return rain_lump(k, j % LUMPS_SHAPED);
}

struct SoilVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // The lump: the ground place, its height and radius; its shape, turn, share shown and whether it is water.
  @location(1) @interpolate(flat) place: vec4f,
  @location(2) @interpolate(flat) look: vec4f,
}

// The quad of the lump `l`, instance vertex `i`, in the box `box` (m from the origin: lo, hi).
fn lump_vertex(i: u32, l: Lump, box: vec4f) -> SoilVertex {
  let q = placed_m(i, box.xy, box.zw);
  return SoilVertex(q.pos, q.px, vec4f(l.g, l.z, l.rc), vec4f(f32(l.v), f32(l.k), l.gone, select(0.0, 1.0, l.wet)));
}

fn lump_from(v: SoilVertex) -> Lump { return Lump(v.place.xy, v.place.z, v.place.w, i32(v.look.x), i32(v.look.y), v.look.z, v.look.w > 0.5); }
