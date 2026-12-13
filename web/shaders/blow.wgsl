// uses: draw.wgsl
// The two small tools of god mode, Stomp and Flick (web/src/brush-blow.ts, blow.ts), over the map as a camera in the air sees it,
// drawn on the effects' canvas while a blow is aimed, falls or shows what it threw. All of it is made here from noise and the boot's
// atlas, fixed to the world (its places in m), so nothing slides as the view moves. Light is the map's own (`LIGHT`, the sun in the
// north-west): a lump of earth is lit on its north-west side, a shadow falls to the south-east. The map's angled view draws a point
// z m above the ground `MAP_VIEW_K` z up the screen (the cosine of the camera's 35 degrees) and its shadow `SHADOW_RUN` z south and
// east. Colours of what covers are linear light, premultiplied; of the boot, the screen's (its atlas is baked lit).
// - A boot comes down fast and flat, presses the ground and lifts away: the sprite baked from a 3D model (web/textures/bake/boot.py),
//   its shadow on the ground (the sole's, sharper as it nears, and the long streak of the leg), a dark contact under the sole; the air
//   it drives out runs over the grass as a ring of pale sheen, and a ring of dust rolls out from the sole's edge and rises.
// - The finger is never seen: a wave of wind runs along the strip it sweeps and on, turning the grass pale along streaks, with dust
//   and leaves carried in it.
// - Soil thrown up (`clods`): lumps of earth with turf, each flying its own arc, spinning, its shadow on the ground, landing and lying
//   a while; the same for the small puff where a thrown body lands.
// - Before a blow, only a shadow: the sole's soft shadow where the boot will land, the fingertip's and, while the hand moves, its
//   track.

struct Blow {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), the metres a pixel takes, the time, s.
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
}
@group(0) @binding(2) var<uniform> blow: Blow;
// The boot's atlas, straight alpha, in the screen's shares.
@group(0) @binding(3) var boot_tex: texture_2d<f32>;
@group(0) @binding(4) var boot_sampler: sampler;

const NOISE_K = 1701;
const MAP_VIEW_K = 0.8192;
// A shadow is laid south and east by this many m for each m of height, on each axis (the sun 38 degrees up in the north-west).
const SHADOW_RUN = 0.905;
const SHADOW_DIR = vec2f(0.70711, 0.70711);
const SUN_RGB = vec3f(1.0, 0.96, 0.9); const SKY_RGB = vec3f(0.55, 0.62, 0.75); const SKY_SHARE = 0.35;
const SOIL_RGB = vec3f(0.075, 0.052, 0.036); const TURF_RGB = vec3f(0.045, 0.085, 0.02); const DUST_RGB = vec3f(0.2, 0.16, 0.12);
const LEAF_RGB = vec3f(0.09, 0.1, 0.03); const DRY_LEAF_RGB = vec3f(0.17, 0.11, 0.05);
// A clod's radius is this many times that of a lump of turf a boot's size throws, so it shows against the boot at the views that hold the boot whole.
const CLOD_SCALE = 3.0;
const SHEEN_RGB = vec3f(0.1, 0.12, 0.07);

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

// What one thing drawn gives a pixel: its light (linear, added) and what it covers (premultiplied, linear).
struct Seen { light: vec3f, cover: vec4f }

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

// The ring of wind a boot drives over the grass, and the dust that rolls out from its sole's edge, at `rel` from its middle.
fn boot_air(rel: vec2f, len: f32, turn: f32, age: f32, fall: f32, seed: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let near = age - 0.4 * fall;
  if (near < 0.0) { return out; }
  let q = frame_of(rel, turn);
  let sd = sole_sd(q, len);
  let ang = atan2(rel.y, rel.x);
  // The wind: a band of pale sheen running out from the sole's edge, streaked along its way, strongest as the boot meets the ground.
  let front = len * (0.1 + 1.7 * (1.0 - exp(-near / 0.55)));
  let wind = exp(-pow((sd - front) / (0.2 * len + 0.2 * front), 2.0)) * exp(-near / 0.9) * ease(0.0, 0.6 * fall, near);
  if (wind > 0.003) {
    let st = noise(vec2f(ang * 14.0 + f32(seed), sd / (0.12 * len) - near * 2.0), NOISE_K + 1).x;
    out.light += SHEEN_RGB * wind * clamp(0.5 + 0.9 * st, 0.0, 1.4) * 1.5;
  }
  // The dust: it leaves the sole's edge at the press, rises and thins.
  let t = age - fall;
  if (t > 0.0) {
    let spread = len * (0.15 + 0.7 * (1.0 - exp(-t / 0.6)));
    let rise = len * (0.05 + 0.12 * t);
    let at = rel - vec2f(0.0, -MAP_VIEW_K * rise);
    let sdd = sole_sd(frame_of(at, turn), len);
    let cell = 0.3 * len;
    let n = fbm2(at / cell + vec2f(f32(seed) * 0.37, 0.0), NOISE_K + 2, 4);
    let shell = exp(-pow((sdd - 0.45 * spread) / (0.5 * spread + 0.5), 2.0));
    let dens = shell * clamp(0.55 + 0.85 * n.x, 0.0, 1.5) * exp(-t / 1.7) * ease(0.0, 0.08, t);
    if (dens > 0.004) {
      let a = (1.0 - exp(-1.8 * dens)) * 0.6;
      out.cover = vec4f(lit(DUST_RGB, normalize(vec3f(-0.3 * n.yz, 1.0))) * a, a);
    }
  }
  return out;
}

// The fingertip's wind along a strip: at `rel` m from where the strip begins.
fn gust_air(rel: vec2f, angle: f32, sweep: f32, wide: f32, throwm: f32, age: f32, seed: i32, e: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let f = frame_of(rel, angle);
  let wave_s = 0.3;
  // The front runs along the strip in `wave_s`, then on past its end as the wind goes on.
  let front = sweep * clamp(age / wave_s, 0.0, 1.0) + 0.6 * throwm * clamp((age - wave_s) / 1.2, 0.0, 1.0);
  let behind = front - f.x;
  if (behind < 0.0) { return out; }
  let spread = wide * (1.5 + 3.0 * clamp(age / 1.5, 0.0, 1.0));
  let across = exp(-pow(f.y / spread, 2.0));
  let strength = exp(-age / 1.3) * across * ease(-2.0 * wide, 0.5 * wide, f.x) * ease(0.0, 0.1 * sweep + 2.0, behind) * exp(-behind / (0.5 * sweep + 15.0));
  if (strength < 0.003) { return out; }
  let st = noise(vec2f(f.y / (0.7 * wide), (f.x - 40.0 * age) / (5.0 * wide)) + vec2f(f32(seed), 0.0), NOISE_K + 3).x;
  out.light += SHEEN_RGB * strength * clamp(0.55 + 0.9 * st, 0.0, 1.5) * 1.7;
  let n = fbm2(vec2f(f.x - 30.0 * age, f.y) / (3.0 * wide) + vec2f(f32(seed), 3.0), NOISE_K + 4, 3);
  let dens = strength * clamp(0.5 + 0.9 * n.x, 0.0, 1.5);
  if (dens > 0.01) {
    let a = (1.0 - exp(-1.6 * dens)) * 0.42;
    out.cover = vec4f(lit(DUST_RGB, normalize(vec3f(-0.3 * n.yz, 1.0))) * a, a);
  }
  return out;
}

// Leaves and litter carried in the wind of a gust: a few score along the strip, each lifted, turning and carried downwind.
const LEAVES = 40;
fn gust_leaves(p: vec2f, a0: vec2f, angle: f32, sweep: f32, wide: f32, throwm: f32, age: f32, seed: i32, e: f32) -> vec4f {
  var out = vec4f(0.0);
  let d = dir_of(angle);
  let side = vec2f(-d.y, d.x);
  for (var i = 0; i < rolled(LEAVES); i++) {
    let r1 = pick(seed, i, 11);
    let r2 = pick(seed, i, 12);
    let r3 = pick(seed, i, 13);
    let r4 = pick(seed, i, 14);
    let born = 0.3 * r1;
    let t = age - born - 0.3 * r1;
    if (t < 0.0 || t > 2.6) { continue; }
    let start = a0 + d * (sweep * r1) + side * (wide * 2.0 * (r2 - 0.5));
    let z = (1.0 + 5.0 * r3) * sin(3.14159 * clamp(t / 2.6, 0.0, 1.0));
    let g = start + d * ((10.0 + 0.1 * throwm) * (0.5 + r4) * t) + side * (2.0 * sin(t * 3.0 + r3 * 6.0));
    let q = g - vec2f(0.0, MAP_VIEW_K * z);
    let size = 0.25 + 0.35 * r3;
    let ang = 6.28 * r2 + t * (4.0 + 6.0 * r4);
    let l = frame_of(p - q, ang);
    let ell = length(vec2f(l.x / (size * (0.45 + 0.55 * abs(cos(t * 5.0 + r1 * 6.0)))), l.y / (size * 0.5)));
    let w = max(size, 1.5 * e);
    let cover = (1.0 - ease(0.8, 1.0 + 0.5 * e / size, ell)) * (1.0 - ease(1.8, 2.6, t));
    if (cover > 0.0) {
      let rgb = mix(LEAF_RGB, DRY_LEAF_RGB, r4) * (0.7 + 0.6 * r3);
      out = over(vec4f(rgb * cover, cover), out);
    }
  }
  return out;
}

// The shadow and the lump of one clod `i` of the rain `k` at the pixel `p`: where it is at `age` s, drawn up the screen by its
// height, shaded by the sun; its shadow on the ground beside.
struct Lump { shadow: f32, cover: vec4f }
fn lump_at(p: vec2f, k: i32, i: i32, e: f32) -> Lump {
  var out = Lump(0.0, vec4f(0.0));
  let c = blow.clod[k];
  let b = blow.clod_b[k];
  let seed = i32(blow.clod_c[k].x);
  let hw = c.z;
  let hl = c.w;
  let ang = b.x;
  let throwm = b.y;
  let age = b.z;
  let life = b.w;
  let size = max(hl, hw) * 2.0;
  let scale = clamp(sqrt(size / 30.0), 0.3, 1.8);
  let r1 = pick(seed, i, 21);
  let r2 = pick(seed, i, 22);
  let r3 = pick(seed, i, 23);
  let r4 = pick(seed, i, 24);
  let r5 = pick(seed, i, 25);
  let r6 = pick(seed, i, 26);
  let t = age - 0.06 * r5;
  if (t < 0.0) { return out; }
  let s0 = c.xy + rot(vec2f((2.0 * r1 - 1.0) * hl * 0.9, (2.0 * r2 - 1.0) * hw * 0.9), ang);
  var way = s0 - c.xy;
  if (throwm > 0.0) { way = rot(dir_of(ang), (r3 - 0.5) * 0.9); } else { if (length(way) > 0.01) { way = normalize(way); } else { way = dir_of(6.28 * r3); } }
  let vh = select((2.0 + 9.0 * r3) * scale, (6.0 + 22.0 * r3) * (0.4 + 0.1 * throwm / 80.0) * scale, throwm > 0.0);
  let vz = (3.0 + 9.0 * r4) * scale;
  // The lump leaves the ground, rises and falls; once down it lies where it fell.
  let fall = 2.0 * vz / 9.81;
  let tf = min(t, fall);
  let z = max(vz * tf - 4.905 * tf * tf, 0.0);
  let g = s0 + way * vh * (tf - 0.18 * tf * tf / max(fall, 1e-3));
  let rc = CLOD_SCALE * (0.12 + 0.5 * r6 * r6 + 0.16 * r2) * scale;
  let gone = 1.0 - ease(0.8 * life, life, t);
  if (gone <= 0.0) { return out; }
  // Its shadow: on the ground, laid south-east by its height.
  let sp = p - (g + SHADOW_RUN * z * vec2f(1.0, 1.0));
  let sh = length(sp / vec2f(1.15, 0.8)) / (rc * (1.0 + 0.04 * z));
  out.shadow = (1.0 - ease(0.7, 1.2 + e / rc, sh)) * 0.55 * gone * (1.0 - 0.5 * ease(0.0, 8.0, z));
  // The lump: a rough ball, turning.
  let q = g - vec2f(0.0, MAP_VIEW_K * z);
  let rel = p - q;
  if (length(rel) > 1.7 * rc + 2.0 * e) { return out; }
  let spin = 6.28 * r1 + t * (3.0 + 7.0 * r5) * select(1.0, 0.0, t > fall);
  let l = rot(rel, -spin) / rc;
  let phi = atan2(l.y, l.x);
  let shape = 1.0 + 0.22 * sin(3.0 * phi + 6.0 * r2) + 0.14 * sin(5.0 * phi + 9.0 * r3) + 0.08 * sin(9.0 * phi + 4.0 * r4);
  let rr = length(l) / shape;
  if (rr > 1.0 + e / rc) { return out; }
  let nz = noise(l * 3.0 + vec2f(f32(seed % 31), f32(i)), NOISE_K + 5);
  let h = sqrt(max(1.0 - rr * rr, 0.02)) + 0.18 * nz.x;
  let nrm = normalize(vec3f(-rot(l, spin) / max(h + 0.4, 0.4) * 0.9 - 0.25 * rot(nz.yz, spin), 1.0));
  let turf = step(r2, 0.35) * ease(-0.2, 0.6, nrm.y * -1.0 + 0.3 * nz.x);
  let albedo = mix(SOIL_RGB * (0.75 + 0.5 * (0.5 + 0.5 * nz.x)), TURF_RGB * (0.8 + 0.5 * nz.x), turf);
  let a = (1.0 - ease(1.0 - 0.8 * e / rc, 1.0 + 0.4 * e / rc, rr)) * gone;
  out.cover = vec4f(lit(albedo, nrm) * a, a);
  return out;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = blow.frame.xy;
  pix_local = blow.corner.xy + v.px * blow.frame.z;
  let p = pix_local;
  let e = blow.frame.z;
  let time = blow.frame.w;
  var shadow = 0.0;
  var light = vec3f(0.0);
  var cover = vec4f(0.0);
  var sprite = vec4f(0.0);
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
    let air = boot_air(rel, b.z, b.w, t.x, t.y, i32(t.w), e, time);
    light += air.light;
    cover = over(air.cover, cover);
    let s = boot_sprite(rel, b.z, b.w, z);
    sprite = over(s, sprite);
  }
  for (var k = 0; k < rolled(i32(blow.corner.w)); k++) {
    let g = blow.gust[k];
    let h = blow.gust_b[k];
    let seed = i32(h.w);
    let air = gust_air(p - g.xy, g.z, g.w, h.x, h.y, h.z, seed, e);
    light += air.light;
    cover = over(air.cover, cover);
    cover = over(gust_leaves(p, g.xy, g.z, g.w, h.x, h.y, h.z, seed, e), cover);
  }
  for (var k = 0; k < rolled(i32(blow.more.x)); k++) {
    let c = blow.clod[k];
    let b = blow.clod_b[k];
    let size = max(c.z, c.w) * 2.0;
    let scale = clamp(sqrt(size / 30.0), 0.3, 1.8);
    let reach = c.w + c.z + select(34.0 * scale, 90.0 * scale + 0.3 * b.y, b.y > 0.0);
    if (length(p - c.xy) > reach) { continue; }
    let n = select(10, 48, c.w > 0.0);
    for (var i = 0; i < rolled(n); i++) {
      let l = lump_at(p, k, i, e);
      shadow = max(shadow, l.shadow);
      cover = over(l.cover, cover);
    }
  }
  // What lies on the ground (the shadows) under what covers it, then the light added, then the boot's own picture over all.
  let dark = vec4f(0.0, 0.0, 0.0, 0.58 * shadow);
  cover = over(cover, dark);
  let a = min(cover.a, 0.95);
  let base = srgb(cover.rgb / max(cover.a, 1e-4)) * a;
  let glow = min(srgb(light), vec3f(0.95));
  let shine = min(max(glow.r, max(glow.g, glow.b)), 1.0);
  var alpha = min(a + (1.0 - a) * shine * 0.9, 0.95);
  var rgb = min(base * (1.0 - shine) + glow, vec3f(1.0));
  rgb = sprite.rgb + (1.0 - sprite.a) * rgb;
  alpha = sprite.a + (1.0 - sprite.a) * alpha;
  if (alpha <= 0.0 && dot(rgb, rgb) <= 0.0) { return vec4f(0.0); }
  return vec4f(rgb, alpha);
}
