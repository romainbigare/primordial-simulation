// uses: draw.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl placed.wgsl air_blow.wgsl air_trees.wgsl air_clay.wgsl air_cover.wgsl
// The dust of Stomp and Flick, and the ring a splash sends out (web/src/air-blow.ts, lib/air_blow.wgsl): the dust that rolls
// out from a sole's edge and rises, the thin dust that rises from the turf a flick tears up, the few puffs where a body
// lands, and, over liquid, the ring. Each puff and ring is its own quad: the instances are `BOOT_PUFFS` of each boot, then
// `SPRAY` places of each gust (every third is a puff, the others are lumps, blow_soil.wgsl), then `LANDING_PUFFS` + 1 of
// each rain of soil (the last is its ring).
// A puff of dust is one of `DUST_PUFFS` billows of the atlas whose alpha is its density, which the puff's age erodes into wisps.

// A puff of dust is `DUST_HALF` radii from its middle to the edge of its picture; its density is eroded up to `DUST_ERODE` of its range as it ages, by a ramp `DUST_SOFT` wide, and it covers `DUST_OPAQUE` at most.
const DUST_HALF = 1.5; const DUST_ERODE = 0.7; const DUST_SOFT = 0.45; const DUST_OPAQUE = 0.5;
// The noise a puff's density is broken by: its strength at a third, a ninth and a twenty-seventh of its radius; and its stream.
const DUST_GRAIN = vec3f(0.3, 0.2, 0.12);
const NOISE_K = 1701;
const BOOT_DUST_S = 2.2;
const SOLE_WIDTH = 0.3667;
// The gust's dust is this share of a puff's density and lasts `DUST_S` s: the torn turf's dust is thin and settles in a moment. The front takes `GUST_WAVE_S` along its strip.
const SPRAY_DUST = 0.5; const DUST_S = 1.4; const GUST_WAVE_S = 0.3;
// The puffs of a landing are a fraction of the body's width (`LANDING_PUFF`: a falling trunk stirs up a patch, not a cloud its own size) and thin (`LANDING_DUST` of a puff's density).
const LANDING_PUFF = 0.3; const LANDING_DUST = 0.5;
// A splash's ring reaches this many times the body's half length at most; its width is `RING_WIDE` of its radius and 1.5 pixels more; a quad `RING_TAIL` widths past it holds it all.
const SPLASH_RING = 2.5; const RING_WIDE = 0.1; const RING_TAIL = 3.0;
const WATER_RGB = vec3f(0.35, 0.42, 0.48);

// A puff or a ring: its middle on the screen, m from the origin, and its radius, m; its age and life, s; its billow and number; the share of a puff's density it has (below 0: a ring).
struct Puff { at: vec2f, rad: f32, age: f32, life: f32, v: i32, seed: i32, weight: f32 }

fn no_puff() -> Puff { return Puff(vec2f(0.0), 0.0, 0.0, 0.0, 0, 0, 0.0); }

// The puff whose middle is `z` m over the ground place `g`.
fn puff_at(g: vec2f, z: f32, rad: f32, age: f32, life: f32, v: i32, seed: i32, weight: f32) -> Puff { return Puff(g - vec2f(0.0, MAP_VIEW_K * z), rad, age, life, v, seed, weight); }

// The puff `j` of the dust the boot `k` drives out: from the press, puffs leave the sole's edge all round it, roll out, rise, swell and thin away.
fn boot_puff(k: i32, j: i32) -> Puff {
  let b = blow.boot[k];
  let time = blow.boot_time[k];
  let len = b.z;
  let seed = i32(time.w);
  if (time.x > time.z) { return no_puff(); }
  let t = time.x - time.y;
  let r1 = pick(seed, j, 41);
  let r2 = pick(seed, j, 42);
  let r3 = pick(seed, j, 43);
  let ts = t - 0.05 * r2;
  if (t <= 0.0 || ts <= 0.0 || ts > BOOT_DUST_S) { return no_puff(); }
  // The puff starts on the sole's edge (an ellipse, as long and as wide as the sole) and runs out along its normal.
  let wide = len * SOLE_WIDTH;
  let th = 6.2832 * (f32(j) + r1) / f32(BOOT_PUFFS);
  let edge = vec2f(cos(th) * 0.5 * len, sin(th) * 0.5 * wide);
  let out_way = normalize(vec2f(cos(th) * wide, sin(th) * len));
  let travel = len * (0.03 + 0.42 * (1.0 - exp(-ts / 0.6))) * (0.55 + 0.9 * r2 * r3);
  let g = rot(edge + out_way * travel, b.w);
  let grow = 1.0 - exp(-ts / 0.8);
  let rad = len * (0.03 + 0.035 * r2 * r1) * (1.0 + 1.2 * grow);
  let z = len * (0.02 + 0.05 * ts) + 0.3 * rad;
  return puff_at(b.xy + g, z, rad, ts, BOOT_DUST_S, i32(r3 * f32(DUST_PUFFS)), seed + 31 * j, 1.0);
}

// The puff `i` of the spray of the gust `k`.
fn spray_puff(k: i32, i: i32) -> Puff {
  if (i % 3 != 1) { return no_puff(); }
  let q = blow.gust[k];
  let h = blow.gust_b[k];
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
  if (t < 0.0 || t > DUST_S) { return no_puff(); }
  let d = dir_of(q.z);
  let side = vec2f(-d.y, d.x);
  let s = wide / 7.0;
  let sgn = select(-1.0, 1.0, r2 > 0.5);
  let start = q.xy + d * (sweep * r1) + side * ((r3 - 0.5) * wide);
  let g = start + (side * (sgn * (3.0 + 8.0 * r4) * s) + d * ((5.0 + 0.04 * throwm) * (0.5 + r5))) * (t - 0.35 * t * t);
  let vz = (3.0 + 9.0 * r6) * s;
  let tf = min(t, 2.0 * vz / 9.81);
  let z = max(vz * tf - 4.905 * tf * tf, 0.0);
  let rad = 0.5 * s * (1.0 + 2.4 * (1.0 - exp(-t / 0.6))) * (0.6 + 0.8 * r3);
  return puff_at(g, z + 0.5 * t * s, rad, t, DUST_S, i32(r1 * f32(DUST_PUFFS)), seed + 17 * i, SPRAY_DUST);
}

// The puff `j` of the dust a body raises where it lands (a rain of soil with no length), or, `j` = `LANDING_PUFFS`, a splash's ring.
fn rain_puff(k: i32, j: i32) -> Puff {
  let c = blow.clod[k];
  let b = blow.clod_b[k];
  let half = c.z;
  let seed = i32(blow.clod_c[k].x);
  let age = b.z;
  if (j == LANDING_PUFFS) {
    if (b.y >= 0.0) { return no_puff(); }
    let size = SPLASH_RING * max(c.z, c.w) * 2.0;
    return Puff(c.xy, size * (0.3 + 1.6 * (1.0 - exp(-age / 0.7))), age, 0.0, 0, 0, -1.0);
  }
  if (c.w > 0.0 || b.y < 0.0 || age < 0.0) { return no_puff(); }
  let r1 = pick(seed, j, 51);
  let r2 = pick(seed, j, 52);
  let r3 = pick(seed, j, 53);
  let g = dir_of(6.2832 * r1) * half * (0.3 + 1.4 * r2) * (0.4 + 0.6 * (1.0 - exp(-age / 0.5)));
  let rad = LANDING_PUFF * half * (0.5 + 0.5 * r3) * (0.8 + 1.2 * (1.0 - exp(-age / 0.7)));
  return puff_at(c.xy + g, 0.3 * rad + 0.4 * half * age, rad, age, 0.8 * b.w, i32(r3 * f32(DUST_PUFFS)), seed + 13 * j, LANDING_DUST);
}

// The puff's cover at `rel` m from its middle: billow `v` of the atlas (a draw `seed` picks its fine detail), lit from the north-west (bright above,
// dark under), its density broken by noise at three scales (so it has structure at any zoom) and eroded with its age: thin at first, then thick, then wisps that break and are gone, the ground showing through its gaps.
fn dust_puff(rel: vec2f, puff: Puff) -> vec4f {
  let e = blow.frame.z;
  let half = DUST_HALF * puff.rad;
  if (abs(rel.x) >= half || abs(rel.y) >= half) { return vec4f(0.0); }
  let side = blow.clay_b.y;
  let uv = (vec2f(f32(puff.v) * side, blow.clay_b.x) + 0.5 * side + rel * (0.5 * side / half)) / blow.clay.xy;
  let c = textureSampleLevel(clay_tex, boot_sampler, uv, clamp(log2(max(e * 0.5 * side / half, 1.0)), 0.0, CLAY_LOD_MOST));
  let q = rel / puff.rad;
  let sd = vec2f(f32(puff.seed % 61) * 0.37, f32(puff.seed % 53) * 0.61);
  let n = DUST_GRAIN.x * noise(q * 3.0 + sd, NOISE_K + 9).x + DUST_GRAIN.y * noise(q * 9.0 + sd, NOISE_K + 10).x + DUST_GRAIN.z * noise(q * 27.0 + sd, NOISE_K + 11).x;
  let dens = c.a + n * ease(0.0, 0.3, c.a);
  let eaten = ease(0.1 * puff.life, 0.95 * puff.life, puff.age) * DUST_ERODE;
  let a = ease(eaten, eaten + DUST_SOFT, dens) * ease(0.0, 0.1, puff.age) * DUST_OPAQUE;
  return vec4f(unsrgb(c.rgb) * (1.0 + 0.5 * n) * a, a);
}

// The ring a splash sends out over the water at `rel` m from where it fell: a thin ring that widens and fades.
fn splash_ring(rel: vec2f, r: f32, age: f32) -> vec4f {
  let a = exp(-pow((length(rel) - r) / (RING_WIDE * r + 1.5 * blow.frame.z), 2.0)) * exp(-age / 1.1) * 0.5;
  return vec4f(lit(WATER_RGB, vec3f(0.0, 0.0, 1.0)) * a, a);
}

struct DustVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // Its middle and radius, its age; its life, billow, number and weight.
  @location(1) @interpolate(flat) place: vec4f,
  @location(2) @interpolate(flat) look: vec4f,
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> DustVertex {
  var v: DustVertex;
  v.pos = NOWHERE;
  let boots = i32(blow.corner.z) * BOOT_PUFFS;
  let gusts = i32(blow.corner.w) * SPRAY;
  var j = i32(n);
  var puff: Puff;
  if (j < boots) {
    puff = boot_puff(j / BOOT_PUFFS, j % BOOT_PUFFS);
  } else if (j < boots + gusts) {
    j -= boots;
    puff = spray_puff(j / SPRAY, j % SPRAY);
  } else {
    j -= boots + gusts;
    puff = rain_puff(j / (LANDING_PUFFS + 1), j % (LANDING_PUFFS + 1));
  }
  if (puff.weight == 0.0) { return v; }
  var half = DUST_HALF * puff.rad;
  if (puff.weight < 0.0) { half = puff.rad + RING_TAIL * (RING_WIDE * puff.rad + 1.5 * blow.frame.z); }
  let q = placed_m(i, puff.at - half, puff.at + half);
  return DustVertex(q.pos, q.px, vec4f(puff.at, puff.rad, puff.age), vec4f(puff.life, f32(puff.v), f32(puff.seed), puff.weight));
}

@fragment fn fs(v: DustVertex) -> @location(0) vec4f {
  let rel = blow_at(v.px) - v.place.xy;
  trees_here = trees_at(v.px);
  let puff = Puff(v.place.xy, v.place.z, v.place.w, v.look.x, i32(v.look.y), i32(v.look.z), v.look.w);
  if (puff.weight < 0.0) { return ground_cover(splash_ring(rel, puff.rad, puff.age), v.px); }
  return ground_cover(dust_puff(rel, puff) * puff.weight, v.px);
}
