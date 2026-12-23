// uses: draw.wgsl leaves.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl
// The two small tools of god mode, Stomp and Flick (web/src/air-blow.ts, blow.ts), over the map as a camera in the air sees it,
// drawn on the effects' canvas while a blow is aimed, falls or shows what it threw. All of it is made here from noise and the boot's
// atlas, fixed to the world (its places in m), so nothing slides as the view moves. Light is the map's own (`LIGHT`, the sun in the
// north-west): a lump of earth is lit on its north-west side, a shadow falls to the south-east. The map's angled view draws a point
// z m above the ground `MAP_VIEW_K` z up the screen (the cosine of the camera's 35 degrees) and its shadow `SHADOW_RUN` z south and
// east. Colours of what covers are linear light, premultiplied; of the boot, the screen's (its atlas is baked lit).
// - A boot comes down fast and flat, presses the ground and lifts away: the sprite baked from a 3D model (web/textures/bake/boot.py),
//   its shadow on the ground (the sole's, sharper as it nears, and the long streak of the leg), a dark contact under the sole, and the
//   dust that rolls out from the sole's edge and rises.
// - The finger is never seen: a front runs along the strip it sweeps, and where it passes the turf is torn up (soil and clods thrown up and
//   out to both sides, dust rising from them) and leaves and grass stream on behind it.
// - Soil thrown up (`clods`): lumps of earth with turf, each flying its own arc, spinning, its shadow on the ground, landing and lying
//   a while; where a thrown body falls in water, the same as water, with a ring on the surface (a throw below 0).
// - Before a blow, only a shadow: the sole's soft shadow where the boot will land, the fingertip's and, while the hand moves, its
//   track.

struct Blow {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), the metres a pixel takes.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin; how many boots and how many gusts show.
  corner: vec4f,
  // How many rains of soil show; what is aimed (0 none, 1 a boot, 2 a fingertip); how many poses the boot is baked in; (unused).
  more: vec4f,
  // The aim: its place, m from the origin, its size, m, and its turn (radians clockwise from east); and of a fingertip the track's
  // length, m, and whether the hand has a way (1: its angle is the turn).
  aim: vec4f,
  aim_track: vec4f,
  // Of each boot: where its sole's middle is, m from the origin, its sole's length, m, its turn; its age, s, how long it falls,
  // how long it shows, and its number.
  boot: array<vec4f, 4>,
  boot_time: array<vec4f, 4>,
  // Of each gust: where its strip begins, m from the origin, its angle, the length swept, m; the fingertip's width, m, how far it throws,
  // m, its age, s, and its number.
  gust: array<vec4f, 4>,
  gust_b: array<vec4f, 4>,
  // Of each rain of soil: where, m from the origin, its half width and half length, m; its angle, how far it throws (0: it is thrown
  // out from the shape), its age and how long it shows, s; and its number.
  clod: array<vec4f, 8>,
  clod_b: array<vec4f, 8>,
  clod_c: array<vec4f, 8>,
  // Of each pose of the boot: its heading (degrees clockwise from north), where the sole's middle lies in it, px, whether the leg
  // runs off its top; and its box in the atlas, px.
  pose: array<vec4f, 4>,
  pose_box: array<vec4f, 4>,
  // The atlas's size, px, the metres a texel of it takes, and the length of the sole it is baked for, m.
  atlas: vec4f,
  // The clods' and the dust's atlas: its size, px, a cell's side, px and the px a clod's radius takes; the first row of the dust, px, and a puff's side, px.
  clay: vec4f,
  clay_b: vec4f,
  // How deep the lowest point of each clod lies under its middle, in radii: a variant's turns in a row.
  feet: array<vec4f, (CLOD_VARIANTS * CLOD_TUMBLES + 3) / 4>,
}
@group(0) @binding(2) var<uniform> blow: Blow;
// The boot's atlas, straight alpha, in the screen's shares.
@group(0) @binding(3) var boot_tex: texture_2d<f32>;
@group(0) @binding(4) var boot_sampler: sampler;
// The clods' and the dust's atlas, straight alpha, in the screen's shares.
@group(0) @binding(5) var clay_tex: texture_2d<f32>;

const NOISE_K = 1701;
const MAP_VIEW_K = 0.8192;
// A shadow is laid south and east by this many m for each m of height, on each axis (the sun 38 degrees up in the north-west).
const SHADOW_RUN = 0.905;
const SHADOW_DIR = vec2f(0.70711, 0.70711);
const SUN_RGB = vec3f(1.0, 0.96, 0.9); const SKY_RGB = vec3f(0.55, 0.62, 0.75); const SKY_SHARE = 0.35;
const LEAF_RGB = vec3f(0.09, 0.1, 0.03);
// A clod is this wide at most, m, for a blow of 30 m, and this share of it at least; one under `CRUMB_M` (its radius) is mostly a crumb of soil. A shadow is read of the picture with its height squashed by this share.
const THROWN_M = 2.4; const THROWN_LEAST = 0.1; const CRUMB_M = 0.22; const FOOT_SQUASH = 1.1;
// A puff of dust is `DUST_HALF` radii from its middle to the edge of its picture; its density is eroded up to `DUST_ERODE` of its range as it ages, by a ramp `DUST_SOFT` wide, and it covers `DUST_OPAQUE` at most.
const DUST_HALF = 1.5; const DUST_ERODE = 0.7; const DUST_SOFT = 0.45; const DUST_OPAQUE = 0.5;
// The noise a puff's density is broken by: its strength at a third, a ninth and a twenty-seventh of its radius.
const DUST_GRAIN = vec3f(0.3, 0.2, 0.12);
// A splash's ring reaches this many times the body's half length at most.
const SPLASH_RING = 2.5;
const WATER_RGB = vec3f(0.35, 0.42, 0.48);

// The boot's fall: it starts this many soles' lengths up, falls under gravity (the height by the square of the time left), rests
// pressed `REST_S` s and lifts away over `LIFT_S` s, rising `LIFT_SOLES` soles' lengths (accelerating).
const START_SOLES = 0.9; const REST_S = 0.22; const LIFT_S = 0.9; const LIFT_SOLES = 1.8;
const SOLE_WIDTH = 0.3667;
// The leg: its width is this share of the sole's length; its axis stands this far from the sole's middle toward the heel, in soles; its
// shadow runs to this many soles' lengths.
const LEG_WIDTH = 0.34; const LEG_BACK = 0.2; const LEG_SHADOW_SOLES = 3.0;

fn lit(albedo: vec3f, n: vec3f) -> vec3f {
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 2.6);
  return albedo * (SUN_RGB * sun * (1.0 - SKY_SHARE) + SKY_RGB * SKY_SHARE * (0.75 + 0.25 * n.z));
}

fn fbm2(q: vec2f, k: i32, oct: i32) -> vec3f {
  var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
  var s = vec3f(0.0);
  var a = 0.55;
  for (var i = 0; i < rolled(oct); i++) {
    let n = noise(m * q + vec2f(3.1, 1.7) * f32(i), k + i);
    s += vec3f(a * n.x, a * (transpose(m) * n.yz));
    m = mat2x2f(1.6, -1.2, 1.2, 1.6) * m;
    a *= 0.5;
  }
  return s;
}

fn over(top: vec4f, under: vec4f) -> vec4f { return top + (1.0 - top.a) * under; }

fn dir_of(a: f32) -> vec2f { return vec2f(cos(a), sin(a)); }
fn rot(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(v.x * c - v.y * s, v.x * s + v.y * c); }
// `v` in the frame whose first axis points along `a`: along it, and across it (toward the right of the way, seen on the map).
fn frame_of(v: vec2f, a: f32) -> vec2f { let d = dir_of(a); return vec2f(dot(v, d), v.y * d.x - v.x * d.y); }

// A draw 0..1 of a thing `i` of the number `seed` and the stream `k`.
fn pick(seed: i32, i: i32, k: i32) -> f32 { return unit(vec2i(seed, i), k); }

// The signed distance, m, of the point `q` (in the boot's frame: first axis toward the toe) from a sole `len` long: a capsule that is
// narrower at the heel than at the toe.
fn sole_sd(q: vec2f, len: f32) -> f32 {
  let wide = len * SOLE_WIDTH;
  let t = clamp(q.x / len + 0.5, 0.0, 1.0);
  let half = 0.5 * wide * (0.8 + 0.2 * t);
  let reach = 0.5 * len - half;
  let c = vec2f(clamp(q.x, -reach, reach), 0.0);
  return length(vec2f(q.x - c.x, q.y)) - half;
}

// A shadow's share, 0..1, where the signed distance is `d` and its edge is soft by `soft` m.
fn shade_of(d: f32, soft: f32) -> f32 { return 1.0 - ease(-soft, soft, d); }

// The boot's height over the ground at `age` s, m: falling, pressing, lifting.
fn boot_z(age: f32, fall: f32, len: f32) -> f32 {
  let h0 = START_SOLES * len;
  if (age < fall) { let u = age / max(fall, 1e-3); return h0 * (1.0 - u * u); }
  let l = (age - fall - REST_S) / LIFT_S;
  if (l <= 0.0) { return 0.0; }
  return LIFT_SOLES * len * l * l;
}

// What one thing drawn gives a pixel is its cover (premultiplied, linear light).

// The shadow the boot `k` casts on the ground at `rel` (m from its sole's middle): the sole's and the leg's.
fn boot_shadow(rel: vec2f, len: f32, turn: f32, z: f32, aimed: bool, e: f32) -> f32 {
  let toe = dir_of(turn);
  let shift = SHADOW_RUN * z * vec2f(1.0, 1.0);
  let q = frame_of(rel - shift, turn);
  let soft = max(0.012 * len + 0.03 * z, 1.5 * e);
  var a = shade_of(sole_sd(q, len), soft);
  // The leg: a strip along the light's way from the foot's shadow, as wide as the leg, running out and thinning.
  let foot = shift - toe * (LEG_BACK * len);
  let r = rel - foot;
  let along = dot(r, SHADOW_DIR);
  let across = r.x * SHADOW_DIR.y - r.y * SHADOW_DIR.x;
  let top = LEG_SHADOW_SOLES * len * select(1.0, 0.45, aimed);
  let wide = 0.5 * LEG_WIDTH * len;
  let blur = soft + 0.05 * clamp(along, 0.0, top);
  let leg = (1.0 - ease(wide - blur, wide + blur, abs(across))) * ease(-blur, blur, along) * (1.0 - ease(0.4 * top, top, along));
  a = max(a, leg * 0.8);
  return a * select(1.0, 0.45, aimed);
}

// The boot's own picture at the pixel `rel` m from its sole's middle (south, east) when its sole is `z` m up: its colour in the
// screen's shares and its cover, from the pose nearest its heading.
fn boot_sprite(rel: vec2f, len: f32, turn: f32, z: f32) -> vec4f {
  let yaw = degrees(turn) + 90.0;
  var best = 0;
  var gap = 1e9;
  for (var k = 0; k < rolled(i32(blow.more.z)); k++) {
    let d = abs(fract((yaw - blow.pose[k].x) / 360.0 + 0.5) - 0.5) * 360.0;
    if (d < gap) { gap = d; best = k; }
  }
  let p = blow.pose[best];
  let box = blow.pose_box[best];
  let metres = blow.atlas.z * len / blow.atlas.w;
  let sx = p.y + rel.x / metres;
  var sy = p.z + (rel.y + MAP_VIEW_K * z) / metres;
  if (sx < 0.0 || sx >= box.z || sy >= box.w) { return vec4f(0.0); }
  if (sy < 0.0) { if (p.w < 0.5) { return vec4f(0.0); } sy = 0.5; }
  let uv = (box.xy + vec2f(sx, sy)) / blow.atlas.xy;
  let c = textureSampleLevel(boot_tex, boot_sampler, uv, 0.0);
  return vec4f(c.rgb * c.a, c.a);
}

// The dust a boot drives out: from the press, puffs leave the sole's edge all round it, roll out, rise, swell and thin away (`dust_puff`), at `rel` m from the sole's middle.
const BOOT_PUFFS = 44;
const BOOT_DUST_S = 2.2;
fn boot_air(rel: vec2f, len: f32, turn: f32, age: f32, fall: f32, seed: i32, e: f32) -> vec4f {
  var out = vec4f(0.0);
  let t = age - fall;
  if (t <= 0.0 || length(rel) > 1.6 * len) { return out; }
  let wide = len * SOLE_WIDTH;
  for (var j = 0; j < rolled(BOOT_PUFFS); j++) {
    let r1 = pick(seed, j, 41);
    let r2 = pick(seed, j, 42);
    let r3 = pick(seed, j, 43);
    let ts = t - 0.05 * r2;
    if (ts <= 0.0 || ts > BOOT_DUST_S) { continue; }
    // The puff starts on the sole's edge (an ellipse, as long and as wide as the sole) and runs out along its normal.
    let th = 6.2832 * (f32(j) + r1) / f32(BOOT_PUFFS);
    let edge = vec2f(cos(th) * 0.5 * len, sin(th) * 0.5 * wide);
    let out_way = normalize(vec2f(cos(th) * wide, sin(th) * len));
    let travel = len * (0.03 + 0.42 * (1.0 - exp(-ts / 0.6))) * (0.55 + 0.9 * r2 * r3);
    let g = rot(edge + out_way * travel, turn);
    let grow = 1.0 - exp(-ts / 0.8);
    let rad = len * (0.03 + 0.035 * r2 * r1) * (1.0 + 1.2 * grow);
    let z = len * (0.02 + 0.05 * ts) + 0.3 * rad;
    out = over(dust_puff(rel, g, z, rad, ts, BOOT_DUST_S, i32(r3 * f32(DUST_PUFFS)), seed + 31 * j, e), out);
  }
  return out;
}

// The clods and the dust are baked sprites (textures/clods.webp, bake/clods.py): a clod is a lump of torn turf seen by the map's camera and lit by the map's sun, in
// `CLOD_VARIANTS` shapes (the last `CLOD_CRUMBS` crumbs of soil with no turf) each in `CLOD_TUMBLES` turns about the east-west axis (0 grass up, 4 upside down); a puff of
// dust is one of `DUST_PUFFS` billows whose alpha is its density, which the puff's age erodes into wisps. A cell holds a lump with its middle at the cell's middle and
// its radius `blow.clay.w` px; where a lump's picture is read, its mip level is the pixel's size (the atlas holds its levels).
// How coarse a clod's picture is read at most (mip level): its cells' margins keep the neighbours out up to it.
const CLAY_LOD_MOST = f32(CLOD_MIPS - 1);
fn feet_of(v: i32, k: i32) -> f32 { let i = v * CLOD_TUMBLES + k; return blow.feet[i / 4][i % 4]; }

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

// The trees at the pixel drawn (lib/trees_read.wgsl). A thing is hidden by the trees that stand in front of it, the less
// the higher it is over `OVER_CROWNS_M.x` m and not from `.y` m: it is over their crowns.
var<private> trees_here: Trees;
const OVER_CROWNS_M = vec2f(2.0, 12.0);
fn behind_trees(foot_m: f32, z: f32) -> f32 { return 1.0 - trees_hide(trees_here, foot_m) * (1.0 - ease(OVER_CROWNS_M.x, OVER_CROWNS_M.y, z)); }

// What one clod gives a pixel: the shadow it casts on the ground and its picture (premultiplied, the screen's shares).
struct Lump { shadow: f32, look: vec4f }

// The clod `v` in its turn `k` of radius `rc` m, its lowest point `z` m over the ground place `g`, at the pixel `p`. It is seen with its middle `feet_of` radii up the screen from its foot (the map draws a height K up the screen);
// its shadow is its own shape laid on the ground along the sun: the middle's shadow lies `SHADOW_RUN` m on each axis for each m of height, its thickness smears it the same way, and it is softer the higher the clod is.
fn clod_at(p: vec2f, g: vec2f, z: f32, rc: f32, v: i32, k: i32, gone: f32, e: f32) -> Lump {
  let foot = feet_of(v, k);
  let mid = z + foot * rc;
  let rel = p - (g - vec2f(0.0, MAP_VIEW_K * mid));
  let soft = max(e, 0.04 * rc);
  var out = Lump(0.0, clod_look(rel, rc, v, k, e) * gone * behind_trees(g.y - p.y, z));
  let lay = p - g - vec2f(SHADOW_RUN * mid);
  let blur = soft + 0.05 * rc + 0.04 * z;
  let smear = SHADOW_RUN * 0.6 * foot * rc;
  var cover = 0.0;
  for (var j = -1; j <= 1; j++) {
    let l = lay + vec2f(smear * f32(j));
    cover = max(cover, clod_look(vec2f(l.x, l.y * FOOT_SQUASH), rc, v, k, blur).a);
  }
  out.shadow = cover * 0.62 * gone * (1.0 - 0.45 * ease(0.0, 8.0, z));
  return out;
}

// A puff of dust whose middle is `z` m over the ground place `g`, radius `rad` m, at the pixel `p`, `age` s after it rose, gone at `life` s: billow `v` of the atlas (a draw `seed` picks its fine detail), lit from the north-west (bright above,
// dark under), its density broken by noise at three scales (so it has structure at any zoom) and eroded with its age: thin at first, then thick, then wisps that break and are gone, the ground showing through its gaps.
fn dust_puff(p: vec2f, g: vec2f, z: f32, rad: f32, age: f32, life: f32, v: i32, seed: i32, e: f32) -> vec4f {
  let rel = p - (g - vec2f(0.0, MAP_VIEW_K * z));
  let half = DUST_HALF * rad;
  if (abs(rel.x) >= half || abs(rel.y) >= half) { return vec4f(0.0); }
  let side = blow.clay_b.y;
  let uv = (vec2f(f32(v) * side, blow.clay_b.x) + 0.5 * side + rel * (0.5 * side / half)) / blow.clay.xy;
  let c = textureSampleLevel(clay_tex, boot_sampler, uv, clamp(log2(max(e * 0.5 * side / half, 1.0)), 0.0, CLAY_LOD_MOST));
  let q = rel / rad;
  let sd = vec2f(f32(seed % 61) * 0.37, f32(seed % 53) * 0.61);
  let n = DUST_GRAIN.x * noise(q * 3.0 + sd, NOISE_K + 9).x + DUST_GRAIN.y * noise(q * 9.0 + sd, NOISE_K + 10).x + DUST_GRAIN.z * noise(q * 27.0 + sd, NOISE_K + 11).x;
  let dens = c.a + n * ease(0.0, 0.3, c.a);
  let eaten = ease(0.1 * life, 0.95 * life, age) * DUST_ERODE;
  let a = ease(eaten, eaten + DUST_SOFT, dens) * ease(0.0, 0.1, age) * DUST_OPAQUE;
  return vec4f(unsrgb(c.rgb) * (1.0 + 0.5 * n) * a, a);
}

// The clod `i` of the rain `k` at the pixel `p`: where it is at `age` s. It leaves the ground, flies its arc turning (its turn runs through the atlas's turns and slows to the one it lands in) and lies where it fell, a while.
// A rain whose throw is below 0 is a splash: water thrown up, its ring (`splash_ring`), and the drop is a ball of water.
fn lump_at(p: vec2f, k: i32, i: i32, e: f32) -> Lump {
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
  if (t < 0.0) { return Lump(0.0, vec4f(0.0)); }
  let s0 = c.xy + rot(vec2f((2.0 * r1 - 1.0) * hl * 0.9, (2.0 * r2 - 1.0) * hw * 0.9), ang);
  var way = s0 - c.xy;
  if (throwm > 0.0) { way = rot(dir_of(ang), (r3 - 0.5) * 0.9); } else { if (length(way) > 0.01) { way = normalize(way); } else { way = dir_of(6.28 * r3); } }
  let vh = select((2.0 + 9.0 * r3) * scale, (6.0 + 22.0 * r3) * (0.4 + 0.1 * throwm / 80.0) * scale, throwm > 0.0);
  let vz = (3.0 + 9.0 * r4) * scale;
  // The lump leaves the ground, rises and falls; once down it lies where it fell (water falls back into the water).
  let fall = 2.0 * vz / 9.81;
  let tf = min(t, fall);
  let z = max(vz * tf - 4.905 * tf * tf, 0.0);
  let g = s0 + way * vh * (tf - 0.18 * tf * tf / max(fall, 1e-3));
  // Its size: many small ones and few large (the square of a draw), `THROWN_M` m across (the diameter) at most for a blow of 30 m.
  let rc = 0.5 * THROWN_M * mix(THROWN_LEAST, 1.0, r6 * r6) * clamp(sqrt(size / 30.0), 0.6, 1.5) * select(1.0, 0.45, wet);
  let gone = select(1.0 - ease(0.8 * life, life, t), 1.0 - ease(fall * 0.9, fall, t), wet);
  if (gone <= 0.0) { return Lump(0.0, vec4f(0.0)); }
  if (wet) { return water_drop(p, g, z, rc, gone, e); }
  // Which lump: turf, or a crumb of soil for the small ones (and some larger); how it lies (grass up mostly, upside down or on an edge) and how it tumbles.
  let crumb = (rc < CRUMB_M && r7 < 0.75) || r7 > 0.93;
  let v = select(i32(r1 * f32(CLOD_VARIANTS - CLOD_CRUMBS)), CLOD_VARIANTS - CLOD_CRUMBS + i32(r3 * f32(CLOD_CRUMBS)), crumb);
  let rest = select(select(0, 4, r4 < 0.3), select(2, 6, r8 < 0.5), r4 > 0.8);
  let turns = 1.0 + floor(2.5 * r5);
  let left = 1.0 - tf / max(fall, 1e-3);
  let turn = (rest + i32(select(-1.0, 1.0, r8 > 0.5) * round(turns * f32(CLOD_TUMBLES) * left * sqrt(left))) + 8 * CLOD_TUMBLES) % CLOD_TUMBLES;
  return clod_at(p, g, z, rc, v, turn, gone, e);
}

// A drop of water thrown up (a splash): a round lump of water lit by the sun and the sky; its shadow on the ground.
fn water_drop(p: vec2f, g: vec2f, z: f32, rc: f32, gone: f32, e: f32) -> Lump {
  var out = Lump(0.0, vec4f(0.0));
  let sp = p - (g + SHADOW_RUN * z * vec2f(1.0, 1.0));
  out.shadow = (1.0 - ease(0.7, 1.2 + e / rc, length(sp / vec2f(1.15, 0.8)) / (rc * (1.0 + 0.04 * z)))) * 0.17 * gone * (1.0 - 0.5 * ease(0.0, 8.0, z));
  let rel = p - (g - vec2f(0.0, MAP_VIEW_K * z));
  if (length(rel) > 1.2 * rc + 2.0 * e) { return out; }
  let l = rel / rc;
  let rr = length(l);
  let h = sqrt(max(1.0 - rr * rr, 0.02));
  let a = (1.0 - ease(1.0 - 0.8 * e / rc, 1.0 + 0.4 * e / rc, rr)) * gone * 0.7;
  out.look = vec4f(srgb(lit(WATER_RGB, normalize(vec3f(-l * 0.9 / max(h + 0.4, 0.4), 1.0)))) * a, a);
  return out;
}

// The ring a splash sends out over the water at `rel` m from where it fell: a thin ring that widens and fades.
fn splash_ring(rel: vec2f, size: f32, age: f32, e: f32) -> vec4f {
  let r = size * (0.3 + 1.6 * (1.0 - exp(-age / 0.7)));
  let a = exp(-pow((length(rel) - r) / (0.1 * r + 1.5 * e), 2.0)) * exp(-age / 1.1) * 0.5;
  return vec4f(lit(WATER_RGB, vec3f(0.0, 0.0, 1.0)) * a, a);
}

// The flick's gust, in the frame of its strip (first axis along it, from where it begins; `wave_s` is how long the front takes along it):
// a front runs along the strip and, where it passes, the turf is torn up: soil and clods are thrown up and out to both sides, a dust
// rises from them, and leaves and bits of grass stream along behind. Nothing of it stands at a fixed place: each thing has its own
// place, time and way, so the strip has no edge a screen could show.  The soil it leaves lies in the core's mark, which the plates draw.
const SPRAY = 72;
const SPRAY_S = 2.4;
// The gust's dust is this share of a puff's density, and lasts this long (s): the torn turf's dust is thin and settles in a moment.
const SPRAY_DUST = 0.5;
const DUST_S = 1.4;
const LEAVES = 40;
const GUST_WAVE_S = 0.3;
// The spray at the front at the pixel `p`: puffs of dust (returned), and clods (added to `clods`, with their shadows to `shadow`).
fn spray_at(p: vec2f, a0: vec2f, angle: f32, sweep: f32, wide: f32, throwm: f32, age: f32, seed: i32, e: f32, shadow: ptr<function, f32>, clods: ptr<function, vec4f>) -> vec4f {
  var out = vec4f(0.0);
  let d = dir_of(angle);
  let side = vec2f(-d.y, d.x);
  let s = wide / 7.0;
  let f = frame_of(p - a0, angle);
  // (Nothing is farther than the strip's ends plus what a piece can fly.)
  if (f.x < -GUST_BEHIND * s || f.x > sweep + GUST_AHEAD * s + GUST_THROW * throwm || abs(f.y) > GUST_SIDE * s) { return out; }
  for (var i = 0; i < rolled(SPRAY); i++) {
    let r1 = pick(seed, i, 31);
    let r2 = pick(seed, i, 32);
    let r3 = pick(seed, i, 33);
    let r4 = pick(seed, i, 34);
    let r5 = pick(seed, i, 35);
    let r6 = pick(seed, i, 36);
    let t = age - GUST_WAVE_S * r1;
    if (t < 0.0 || t > SPRAY_S) { continue; }
    let sgn = select(-1.0, 1.0, r2 > 0.5);
    let start = a0 + d * (sweep * r1) + side * ((r3 - 0.5) * wide);
    let ease_out = t - 0.35 * t * t;
    let g = start + (side * (sgn * (3.0 + 8.0 * r4) * s) + d * ((5.0 + 0.04 * throwm) * (0.5 + r5))) * ease_out;
    let vz = (3.0 + 9.0 * r6) * s;
    let fall = 2.0 * vz / 9.81;
    let tf = min(t, fall);
    let z = max(vz * tf - 4.905 * tf * tf, 0.0);
    if (i % 3 != 1) {
      let rc = 0.5 * THROWN_M * mix(THROWN_LEAST, 0.7, r6 * r6) * s;
      let gone = 1.0 - ease(0.6 * SPRAY_S, SPRAY_S, t);
      let crumb = (rc < CRUMB_M && r1 < 0.75) || r1 > 0.93;
      let v = select(i32(r2 * f32(CLOD_VARIANTS - CLOD_CRUMBS)), CLOD_VARIANTS - CLOD_CRUMBS + i32(r3 * f32(CLOD_CRUMBS)), crumb);
      let left = 1.0 - tf / max(fall, 1e-3);
      let k = (i32(select(-1.0, 1.0, r4 > 0.5) * round((1.0 + floor(2.5 * r5)) * f32(CLOD_TUMBLES) * left * sqrt(left))) + 8 * CLOD_TUMBLES) % CLOD_TUMBLES;
      let l = clod_at(p, g, z, rc, v, k, gone, e);
      *shadow = max(*shadow, l.shadow);
      *clods = over(l.look, *clods);
    } else {
      if (t > DUST_S) { continue; }
      let rad = 0.5 * s * (1.0 + 2.4 * (1.0 - exp(-t / 0.6))) * (0.6 + 0.8 * r3);
      out = over(SPRAY_DUST * dust_puff(p, g, z + 0.5 * t * s, rad, t, DUST_S, i32(r1 * f32(DUST_PUFFS)), seed + 17 * i, e), out);
    }
  }
  return out;
}

// Leaves and bits of grass torn up and carried behind the front: bunches drawn as a tree body's leaves are (`leaf_bunch`, true size, a speckle under a pixel). Each leaves the strip as the front passes it, is lifted by
// the wind, stops in the air in a moment (`LEAF_DRAG_S`), falls `LEAF_FALL` m/s, drifts with the wind and thins over `LEAF_TRAIL_S`.
fn gust_leaves(p: vec2f, a0: vec2f, angle: f32, sweep: f32, wide: f32, throwm: f32, age: f32, seed: i32, e: f32) -> vec4f {
  var out = vec4f(0.0);
  let d = dir_of(angle);
  let side = vec2f(-d.y, d.x);
  let s = wide / 7.0;
  let f = frame_of(p - a0, angle);
  if (f.x < -6.0 * s || f.x > sweep + 12.0 * s + 0.05 * throwm || abs(f.y) > 18.0 * s) { return out; }
  for (var i = 0; i < rolled(LEAVES); i++) {
    let h = vec4f(pick(seed, i, 11), pick(seed, i, 12), pick(seed, i, 13), pick(seed, i, 14));
    let t = age - GUST_WAVE_S * h.x;
    if (t < 0.0 || t > LEAF_TRAIL_S) { continue; }
    let start = a0 + d * (sweep * h.x) + side * (wide * 2.0 * (h.y - 0.5));
    let z0 = (1.0 + 5.0 * h.z) * s;
    let fell = min(t, z0 / LEAF_FALL);
    let z = max(z0 - LEAF_FALL * t, 0.0);
    let carried = (8.0 + 0.1 * throwm) * (0.5 + h.w) * s * leaf_lag(fell, t);
    let g = start + d * (carried + LEAF_WIND * t) + side * (LEAF_WIND * (h.z - 0.5) * t);
    let bunch = leaf_bunch(p, p - (g - vec2f(0.0, MAP_VIEW_K * z)), h, e, leaf_thin(t), f32(seed), t / LEAF_TRAIL_S, LEAF_RGB);
    out = over(bunch, out);
  }
  return out;
}

// The dust a body that falls raises where it lands (a rain of soil with no length), at `rel` m from where it fell, the rain's half width `half`, its age and its life, s. The puffs are a fraction of the body's width
// (`LANDING_PUFF`: a falling trunk stirs up a patch, not a cloud its own size), thin (`LANDING_DUST` of a puff's density) and reach at most `LANDING_REACH` half widths from the place, the cull of the draw too.
const LANDING_PUFFS = 5;
const LANDING_PUFF = 0.3;
const LANDING_DUST = 0.5;
fn landing_dust(rel: vec2f, half: f32, age: f32, life: f32, seed: i32, e: f32) -> vec4f {
  var out = vec4f(0.0);
  if (age < 0.0 || length(rel) > LANDING_REACH * half) { return out; }
  for (var j = 0; j < rolled(LANDING_PUFFS); j++) {
    let r1 = pick(seed, j, 51);
    let r2 = pick(seed, j, 52);
    let r3 = pick(seed, j, 53);
    let g = dir_of(6.2832 * r1) * half * (0.3 + 1.4 * r2) * (0.4 + 0.6 * (1.0 - exp(-age / 0.5)));
    let rad = LANDING_PUFF * half * (0.5 + 0.5 * r3) * (0.8 + 1.2 * (1.0 - exp(-age / 0.7)));
    out = over(LANDING_DUST * dust_puff(rel, g, 0.3 * rad + 0.4 * half * age, rad, age, 0.8 * life, i32(r3 * f32(DUST_PUFFS)), seed + 13 * j, e), out);
  }
  return out;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = blow.frame.xy;
  pix_local = blow.corner.xy + v.px * blow.frame.z;
  let p = pix_local;
  let e = blow.frame.z;
  trees_here = trees_at(v.px);
  var shadow = 0.0;
  var cover = vec4f(0.0);
  var sprite = vec4f(0.0);
  var flung = vec4f(0.0);
  // Before a blow strikes, only its shadow.
  if (blow.more.y > 0.5) {
    let at = blow.aim.xy;
    let size = blow.aim.z;
    let turn = blow.aim.w;
    if (blow.more.y < 1.5) {
      shadow = max(shadow, boot_shadow(p - at, size, turn, 0.15 * size, true, e));
    } else {
      let rel = p - at;
      let w = size;
      var a = shade_of(length(rel) - 0.5 * w, 0.4 * w) * 0.4;
      if (blow.aim_track.y > 0.5 && blow.aim_track.x > 0.0) {
        let f = frame_of(rel, turn);
        let track = (1.0 - ease(-0.2 * w, 0.4 * w, abs(f.y) - 0.35 * w)) * ease(-0.2 * w, 0.2 * w, f.x) * (1.0 - ease(0.5 * blow.aim_track.x, blow.aim_track.x, f.x));
        a = max(a, 0.3 * track);
      }
      shadow = max(shadow, a);
    }
  }
  for (var k = 0; k < rolled(i32(blow.corner.z)); k++) {
    let b = blow.boot[k];
    let t = blow.boot_time[k];
    if (t.x > t.z) { continue; }
    let z = boot_z(t.x, t.y, b.z);
    let rel = p - b.xy;
    shadow = max(shadow, boot_shadow(rel, b.z, b.w, z, false, e));
    // The dark of the sole against the ground while it is near it.
    let near = 1.0 - ease(0.0, 0.15 * b.z, z);
    shadow = max(shadow, 0.55 * near * shade_of(sole_sd(frame_of(rel, b.w), b.z) - 0.04 * b.z, 0.05 * b.z));
    cover = over(boot_air(rel, b.z, b.w, t.x, t.y, i32(t.w), e), cover);
    let s = boot_sprite(rel, b.z, b.w, z) * behind_trees(max(0.5 * b.z - rel.y, 0.0), z);
    sprite = over(s, sprite);
  }
  for (var k = 0; k < rolled(i32(blow.corner.w)); k++) {
    let g = blow.gust[k];
    let h = blow.gust_b[k];
    let seed = i32(h.w);
    cover = over(gust_leaves(p, g.xy, g.z, g.w, h.x, h.y, h.z, seed, e), cover);
    cover = over(spray_at(p, g.xy, g.z, g.w, h.x, h.y, h.z, seed, e, &shadow, &flung), cover);
  }
  for (var k = 0; k < rolled(i32(blow.more.x)); k++) {
    let c = blow.clod[k];
    let b = blow.clod_b[k];
    let size = max(c.z, c.w) * 2.0;
    let scale = clamp(sqrt(size / BLOW_M), BLOW_SCALE_LEAST, BLOW_SCALE_MOST);
    let reach = max(c.w + c.z + select(SOIL_REACH_M * scale, SOIL_THROWN_M * scale + SOIL_THROWN_SHARE * b.y, b.y > 0.0), LANDING_REACH * c.z);
    if (length(p - c.xy) > reach) { continue; }
    if (b.y < 0.0) { cover = over(splash_ring(p - c.xy, SPLASH_RING * size, b.z, e), cover); }
    let n = select(10, 64, c.w > 0.0);
    for (var i = 0; i < rolled(n); i++) {
      let l = lump_at(p, k, i, e);
      shadow = max(shadow, l.shadow);
      flung = over(l.look, flung);
    }
    // A body that lands (no length to the shape) raises a few puffs of dust where it fell.
    if (c.w <= 0.0 && b.y >= 0.0) { cover = over(landing_dust(p - c.xy, c.z, b.z, b.w, i32(blow.clod_c[k].x), e), cover); }
  }
  // What lies on the ground (the shadows) under what covers it, then the boot's own picture over all.
  let dark = vec4f(0.0, 0.0, 0.0, 0.58 * shadow);
  // (The dust and the leaves lie on the ground, under the trees; the shadows fall on the trees too.)
  cover = over(cover * behind_trees(0.0, 0.0), dark);
  let a = min(cover.a, 0.95);
  let base = srgb(cover.rgb / max(cover.a, 1e-4)) * a;
  // The clods in flight over it (their pictures are in the screen's shares), and the boot's over all.
  var rgb = flung.rgb + (1.0 - flung.a) * base;
  var alpha = flung.a + (1.0 - flung.a) * a;
  rgb = sprite.rgb + (1.0 - sprite.a) * rgb;
  alpha = sprite.a + (1.0 - sprite.a) * alpha;
  if (alpha <= 0.0 && dot(rgb, rgb) <= 0.0) { return vec4f(0.0); }
  return vec4f(rgb, alpha);
}
