// One animal seen from above, as the map's plants are: a body, a head on a neck, ears, a tail and four legs that walk,
// lit by the map's low sun from the north-west and casting a shadow away from it, drawn from a few numbers of its kind
// (web/src/body.ts) and of its moment (its gait, its pace, whether it grazes). Lengths are in body lengths (nose to
// rump) in the animal's own frame: x forward, y to its right. Under a few pixels long it is a blurred body; legs, head
// and ears come in as it grows past that; its fur and its eyes from tens of pixels.

// What a kind looks like (web/src/body.ts `bodyOf`): its colour (linear light), how furred it is (0: bare skin or scales,
// 1: a full coat), its legs' length, its neck's, its tail's, and how far its legs splay out (all in body lengths).
struct Kind { colour: vec3f, fur: f32, legs: f32, neck: f32, tail: f32, splay: f32 }
// What an animal does now: its strides (cycles, never wrapped), how much it moves (0..1), how much it grazes (its head
// down and forward, 0..1), its head's turn and bob (-1..1), and the unit vector (east, south) it heads along.
struct Pose { steps: f32, pace: f32, graze: f32, turn: f32, bob: f32, heading: vec2f }
// What is seen of an animal at a point: how much its body covers (0..1), its colour (linear light, before the ground's
// light), and how deep its shadow lies on the ground (0..1).
struct AnimalSeen { body: f32, rgb: vec3f, shade: f32 }

// How far an animal's body reaches from its middle, in body lengths: its nose and tail (and its shadow's tip, which
// reaches farther: `SHADOW_REACH`).
const BODY_REACH = 0.62;
const SHADOW_REACH = 1.9;
// The shadow's darkness at the animal's foot, as a crown's (draw.wgsl `CROWN_SHADOW`), and the share of the body's
// height its shadow is cast from (its back is lower than its head).
const ANIMAL_SHADOW = 0.38;
const SHADOW_HEIGHT = 0.75;

fn sd_ellipse(p: vec2f, r: vec2f) -> f32 { return (length(p / r) - 1.0) * min(r.x, r.y); }
fn sd_capsule(p: vec2f, a: vec2f, b: vec2f, r: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-9), 0.0, 1.0)) - r;
}
fn smooth_min(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
// How much of a pixel a shape whose distance is `d` (negative inside) covers, blurred over `edge` either side.
fn covers(d: f32, edge: f32) -> f32 { return 1.0 - smoothstep(-edge, edge, d); }

// The torso: a chest and a haunch, joined.
fn torso_sd(u: vec2f) -> f32 {
  return smooth_min(sd_ellipse(u - vec2f(0.02, 0.0), vec2f(0.19, 0.145)), sd_ellipse(u - vec2f(-0.27, 0.0), vec2f(0.20, 0.125)), 0.12);
}

// The whole silhouette at `u`, for the shadow (no legs): the torso, its neck and head. Its head sits `reach` forward.
fn cast_sd(u: vec2f, reach: f32) -> f32 {
  return smooth_min(torso_sd(u), sd_ellipse(u - vec2f(0.31 + reach, 0.0), vec2f(0.17, 0.07)), 0.08);
}

// The animal of kind `k` in pose `pose` at `q` m from its middle (east, south), `len` m long, `e` m a pixel.
fn animal_seen(q: vec2f, len: f32, e: f32, k: Kind, pose: Pose) -> AnimalSeen {
  let px = len / e;
  let h = pose.heading;
  // (The point in the animal's frame, in body lengths.)
  let u = vec2f(dot(q, h), dot(q, vec2f(-h.y, h.x))) / len;
  let aa = 0.7 * e / len;
  let edge = aa + 0.012 * k.fur * ease(20.0, 60.0, px);
  let jointed = ease(3.0, 8.0, px);
  let neck_reach = k.neck + 0.05 * pose.graze;

  // The shadow first: the torso and head swept from the foot toward the shade side, the farther part the lighter.
  let stand = 0.16 + 0.55 * k.legs;
  let run = vec2f(MODEL_SHADOW_RUN * SHADOW_HEIGHT * stand);
  let shift = vec2f(dot(run, h), dot(run, vec2f(-h.y, h.x)));
  let blur = aa + 0.03 + 0.04 * stand;
  var shade = 0.0;
  for (var i = 1; i <= 3; i++) {
    let t = f32(i) / 3.0;
    shade = max(shade, covers(cast_sd(u - shift * t, neck_reach), blur * (0.6 + t)) * (1.0 - 0.55 * t));
  }
  shade = shade * ANIMAL_SHADOW;

  // The blurred body (a few pixels): one ellipse as long as the animal.
  let blob = sd_ellipse(u - vec2f(0.03, 0.0), vec2f(0.5, 0.15));

  // The parts.
  let torso = torso_sd(u);
  let head_c = vec2f(0.31 + neck_reach, 0.05 * pose.turn);
  let hs = 1.0 - 0.15 * pose.graze;
  let nose = u - head_c - vec2f(0.075 * hs, 0.0);
  let neck = sd_capsule(u, vec2f(0.12, 0.0), head_c, 0.06);
  let head = smooth_min(sd_ellipse(u - head_c, vec2f(0.095, 0.072) * hs), sd_ellipse(nose, vec2f(0.075, 0.048) * hs), 0.05);
  let ears_on = smoothstep(0.0, 0.2, k.fur);
  let ear_r = vec2f(0.032, 0.02) * (0.4 + 0.6 * ears_on);
  let ear_at = head_c + vec2f(-0.045 * hs, 0.078 * hs);
  let ears = min(sd_ellipse(u - ear_at, ear_r), sd_ellipse(u - vec2f(ear_at.x, 2.0 * head_c.y - ear_at.y), ear_r));
  // The tail swings with the strides.
  let wag = 0.07 * sin(WANDER_TAU * pose.steps * 0.5) * pose.pace + 0.03 * pose.turn;
  let tail_end = vec2f(-0.46 - k.tail, wag);
  let tail_mid = mix(vec2f(-0.45, 0.0), tail_end, 0.5) + vec2f(0.0, 0.4 * wag);
  let tail = min(sd_capsule(u, vec2f(-0.44, 0.0), tail_mid, 0.034), sd_capsule(u, tail_mid, tail_end, 0.017 + 0.02 * ears_on));
  var legs = 1.0;
  for (var i = 0; i < 4; i++) {
    let fore = i < 2;
    let side = select(1.0, -1.0, (i & 1) == 0);
    let hip = vec2f(select(-0.30, 0.05, fore), side * 0.09);
    let stride = (0.04 + 0.1 * k.legs) * pose.pace;
    let foot = hip + vec2f(stride * sin(WANDER_TAU * (pose.steps + select(0.0, 0.5, i == 0 || i == 3))), side * (0.045 + k.splay));
    legs = min(legs, sd_capsule(u, hip, foot, 0.026 + 0.012 * (1.0 - ears_on)));
  }
  let joint = min(min(smooth_min(torso, neck, 0.05), head), min(ears, tail));
  let shape = mix(blob, joint, jointed);
  let leg_sd = legs + (1.0 - jointed) * 1.0;

  let a_shape = covers(shape, edge);
  let a_leg = covers(leg_sd, edge) * jointed;
  let body = a_shape + a_leg * (1.0 - a_shape);
  if (body <= 0.0) { return AnimalSeen(0.0, vec3f(0.0), shade); }

  // Its colour: darker toward the body's edge and underneath, lit as a dome by the sun (draw.wgsl `dome_lambert`), the
  // fur's streaks along the body, the muzzle dark, the feet darker.
  let inner = smoothstep(0.0, 0.1, -torso);
  let dome = vec2f(clamp((u.x - 0.0) / 0.3, -1.0, 1.0), clamp(u.y / 0.145, -1.0, 1.0));
  let dome_world = h * dome.x + vec2f(-h.y, h.x) * dome.y;
  let sun = mix(1.0, clamp(dome_lambert(dome_world * 0.9) / LIGHT.z, 0.55, 1.6), 0.45);
  var tone = (0.6 + 0.4 * inner) * sun;
  if (px > 20.0) {
    let streak = noise(vec2f(u.x * 26.0, u.y * 110.0), 77).x;
    let speck = noise(vec2f(u.x * 60.0, u.y * 60.0), 78).x;
    tone = tone * (1.0 + ease(20.0, 50.0, px) * (0.16 * k.fur * streak + 0.1 * (1.0 - k.fur) * speck));
  }
  var rgb = k.colour * tone;
  rgb = mix(rgb, rgb * 0.45, smoothstep(0.05, 0.0, length(nose / vec2f(0.075, 0.048))) * jointed * 0.7);
  rgb = mix(rgb, rgb * 0.8, smoothstep(0.0, 0.03, -ears) * ears_on * jointed);
  if (px > 40.0) {
    let eyes = min(length(u - head_c - vec2f(0.035 * hs, 0.045 * hs)), length(u - head_c - vec2f(0.035 * hs, -0.045 * hs)));
    rgb = mix(rgb, vec3f(0.02), smoothstep(0.016, 0.01, eyes) * ease(40.0, 80.0, px));
  }
  let leg_rgb = k.colour * 0.62 * (0.8 + 0.2 * sun);
  return AnimalSeen(body, (rgb * a_shape + leg_rgb * a_leg * (1.0 - a_shape)) / max(body, 1e-6), shade);
}
