// The boot's fall, its sole and the shadows it and a blow not yet struck cast: what its picture (blow_boot.wgsl) and its
// shadows (blow_boot_shadow.wgsl) share. A boot comes down fast and flat, presses the ground and lifts away; its shadow is
// the sole's, sharper as it nears, and the long streak of the leg, with a dark contact under the sole.

const SHADOW_DIR = vec2f(0.70711, 0.70711);
// The boot's fall: it starts this many soles' lengths up, falls under gravity (the height by the square of the time left), rests
// pressed `REST_S` s and lifts away over `LIFT_S` s, rising `LIFT_SOLES` soles' lengths (accelerating).
const START_SOLES = 0.9; const REST_S = 0.22; const LIFT_S = 0.9; const LIFT_SOLES = 1.8;
const SOLE_WIDTH = 0.3667;
// The leg: its width is this share of the sole's length; its axis stands this far from the sole's middle toward the heel, in soles; its
// shadow runs to this many soles' lengths.
const LEG_WIDTH = 0.34; const LEG_BACK = 0.2; const LEG_SHADOW_SOLES = 3.0;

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

// The soft edge of the sole's shadow, m, with the boot `z` m up.
fn shadow_soft(len: f32, z: f32) -> f32 { return max(0.012 * len + 0.03 * z, 1.5 * blow.frame.z); }

// The shadow the boot casts on the ground at `rel` (m from its sole's middle): the sole's and the leg's.
fn boot_shadow(rel: vec2f, len: f32, turn: f32, z: f32, aimed: bool) -> f32 {
  let toe = dir_of(turn);
  let shift = SHADOW_RUN * z * vec2f(1.0, 1.0);
  let q = frame_of(rel - shift, turn);
  let soft = shadow_soft(len, z);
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

// The box, m from the sole's middle, that `boot_shadow` and the contact shadow reach (lo, hi).
fn boot_shadow_box(len: f32, turn: f32, z: f32, aimed: bool) -> vec4f {
  let soft = shadow_soft(len, z);
  let shift = SHADOW_RUN * z * vec2f(1.0, 1.0);
  let top = LEG_SHADOW_SOLES * len * select(1.0, 0.45, aimed);
  let foot = shift - dir_of(turn) * (LEG_BACK * len);
  let leg = 0.5 * LEG_WIDTH * len + soft + 0.05 * top;
  let end = foot + SHADOW_DIR * top;
  let sole = 0.5 * len + soft;
  let near = 0.6 * len;
  return vec4f(min(min(shift - sole, min(foot, end) - leg), vec2f(-near)), max(max(shift + sole, max(foot, end) + leg), vec2f(near)));
}

// The shadow before a blow strikes, at `p`.
fn aim_shadow(p: vec2f) -> f32 {
  let at = blow.aim.xy;
  let size = blow.aim.z;
  let turn = blow.aim.w;
  if (blow.more.y < 1.5) { return boot_shadow(p - at, size, turn, 0.15 * size, true); }
  let rel = p - at;
  let w = size;
  var a = shade_of(length(rel) - 0.5 * w, 0.4 * w) * 0.4;
  if (blow.aim_track.y > 0.5 && blow.aim_track.x > 0.0) {
    let f = frame_of(rel, turn);
    let track = (1.0 - ease(-0.2 * w, 0.4 * w, abs(f.y) - 0.35 * w)) * ease(-0.2 * w, 0.2 * w, f.x) * (1.0 - ease(0.5 * blow.aim_track.x, blow.aim_track.x, f.x));
    a = max(a, 0.3 * track);
  }
  return a;
}

// The box of `aim_shadow`, m from the origin.
fn aim_box() -> vec4f {
  let at = blow.aim.xy;
  let size = blow.aim.z;
  if (blow.more.y < 1.5) { return boot_shadow_box(size, blow.aim.w, 0.15 * size, true) + vec4f(at, at); }
  var lo = at - 0.9 * size;
  var hi = at + 0.9 * size;
  if (blow.aim_track.y > 0.5 && blow.aim_track.x > 0.0) {
    let way = dir_of(blow.aim.w) * blow.aim_track.x;
    lo = min(lo, at + min(way, vec2f(0.0)) - 0.75 * size);
    hi = max(hi, at + max(way, vec2f(0.0)) + 0.75 * size);
  }
  return vec4f(lo, hi);
}

