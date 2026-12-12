// The look of a body an edit killed (the cause of its key, web/src/body-types.ts), drawn by members.wgsl as every body is: from the
// animals' own sprites in their dead pose (the animal lying on its side, web/textures/bake/animals.cjs), with the sprites' shade,
// shadow and hiding by the trees' depth (lib/herd_marks.wgsl `animal_seen_in`, `hit_over`). A body that a blast broke lies thrown
// down, a little dusty. One that burnt is charred (dark, with soot about it) and glows as embers do for a while after its fire's
// front reached it (the Fire look's heat, web/src/burns.ts `HOT_COOL_H`). One that drowned floats on the flood's sheet (the Flood
// look's depth, lib/rock_flows.wgsl `flood_at`, land_state.wgsl `flood_over`): it rides on the water, its lower part under the
// liquid, bobbing, and where the water is too shallow to carry it, it lies on wet ground. All of them decay by the world's own clock
// (`decay`, 0 whole, 1 gone): they sink and go flat, dull and brown, and fade.

// A drowned body floats from this depth of liquid under it (m) to wholly afloat at the second; afloat, this share of its thickness is
// under the liquid at most; it bobs this far (m, of a body up to two metres long) in this many seconds (least, most, by its draw).
const AFLOAT_M = vec2f(0.03, 0.30);
const SUBMERGED_SHARE = 0.55;
const BOB_M = 0.012;
const BOB_S = vec2f(3.0, 5.5);
// Wet fur is darker, and the silt of a flood browner, by these shares of the colour, on a body in or just out of the flood.
const WET_DARK = 0.30;
const SILT_STAIN = 0.22;
const SILT_COLOUR = vec3f(0.12, 0.085, 0.05);
// What a blast leaves on a body: the share of the ground's dust, and its colour (linear).
const DUST_SHARE = 0.18;
const DUST_COLOUR = vec3f(0.20, 0.17, 0.13);
// A burnt body's colour (linear, a charred hide), how its brightness follows the hide's own (base, gain: no fur colour is left, the form shows), the glow of
// its embers (colour, strength at first, and the seconds they dim over: e^-1 at the second) and the ground's soot about it (the
// shade at its darkest and the lengths of the body it reaches from its middle: full, none).
const CHAR_COLOUR = vec3f(0.020, 0.018, 0.016);
const CHAR_FORM = vec2f(0.55, 2.6);
const EMBER_COLOUR = vec3f(1.0, 0.30, 0.05);
const EMBER_GAIN = 0.9;
const EMBER_S = 9.0;
const SOOT_SHADE = 0.5;
const SOOT_LENGTHS = vec2f(0.25, 0.9);
// A decaying body: how flat it goes at most (the share of its height left), the colour its hide dries to (linear) and how much of
// it shows by the end, and the part of the decay (0..1) over which it fades to nothing.
const FLAT_LEFT = 0.3;
const DRIED_COLOUR = vec3f(0.17, 0.13, 0.09);
const DRIED_SHARE = 0.6;
const GONE_BY = vec2f(0.5, 0.97);

// A body fades in over this many seconds from the moment it appears (no body pops into the picture).
const APPEAR_S = 0.8;

// A body that lies in the liquid carries its shadow dimly. The share of its shadow that stays on the water.
const AFLOAT_SHADOW = 0.35;


// The cell of animal `ent` lying (its last pose) heading `angle` (radians clockwise from north).
fn dead_cell(ent: i32, angle: f32) -> Cell { return pose_cell(ent, POSE_DEAD, 0, vec2f(sin(angle), -cos(angle))); }

// What a body lies in, as the vertex stage finds it at its foot: the liquid's depth under it (m), how afloat it is (0..1), how much
// of its lower part lies under the liquid (m) and how far it bobs now (m).
struct Lying { depth: f32, afloat: f32, sunk: f32, bob: f32 }

// What the body of animal `ent` (`len` m long, a draw `draw` of its own) of cause `cause` lies in at the place `at` (m from the
// map's corner) of ground `ground`.
fn lying_at(at: vec2f, ground: Tiled, cause: i32, len: f32, ent: i32, draw: f32) -> Lying {
  var depth = 0.0;
  var afloat = 0.0;
  if (cause == CAUSE_DROWNED) {
    depth = max(flood_over(at, ground.h, length(ground.slope), FLOOD_PLANT_E), 0.0);
    afloat = ease(AFLOAT_M.x, AFLOAT_M.y, depth);
  }
  let thick = animal_dead_high(ent) * len / animal_len(ent);
  let bob = BOB_M * min(len, 2.0) * afloat * sin(WANDER_TAU * (herds.time.x / mix(BOB_S.x, BOB_S.y, draw) + draw * 7.0));
  return Lying(depth, afloat, min(depth, SUBMERGED_SHARE * thick), bob);
}

// The box a body lying `angle` (radians clockwise from north) fills, m from its foot: the two nearest headings baked, as it may turn
// from one to the other, and a little over for its bob.
fn dead_fill(ent: i32, len: f32, angle: f32) -> Fill {
  let step = WANDER_TAU / f32(HEADINGS);
  let near = floor(angle / step);
  let a = dead_cell(ent, near * step);
  let b = dead_cell(ent, (near + 1.0) * step);
  let fa = animal_fill(ent, a.k, a.mirror, len);
  let fb = animal_fill(ent, b.k, b.mirror, len);
  let bob = vec2f(0.0, BOB_M * 2.0 * MAP_VIEW.y);
  return Fill(min(fa.lo, fb.lo) - bob, max(fa.hi, fb.hi) + bob);
}

// The body of animal `ent` as seen at `q` m east and south of its foot, lying `angle`: its colour, cover and shade, the two nearest
// headings baked blended by how near the angle is to each where `blend` (a body that turns).
fn body_look(q: vec2f, len: f32, e: f32, ent: i32, angle: f32, sunk: f32, blend: bool) -> AnimalSeen {
  let step = WANDER_TAU / f32(HEADINGS);
  let at = angle / step;
  let near = select(round(at), floor(at), blend);
  let a = animal_seen_in(q, len, e, ent, dead_cell(ent, near * step), sunk);
  if (!blend) { return a; }
  let share = at - near;
  if (share <= 0.0) { return a; }
  let b = animal_seen_in(q, len, e, ent, dead_cell(ent, (near + 1.0) * step), sunk);
  let wa = a.a * (1.0 - share);
  let wb = b.a * share;
  return AnimalSeen((a.rgb * wa + b.rgb * wb) / max(wa + wb, 1e-6), mix(a.a, b.a, share), mix(a.shade, b.shade, share));
}

// The share of a body that shows by its decay `decay` (0..1) and the seconds `age` since it appeared (no body pops into the picture).
fn dead_shows(decay: f32, age: f32) -> f32 { return (1.0 - ease(GONE_BY.x, GONE_BY.y, decay)) * ease(0.0, APPEAR_S, age); }

// The body of animal `ent`, `len` m long, of cause `cause` lying `angle`, seen at `q` m east and south of its foot, `e` m a pixel, in
// `lying`, `decay` of the way to gone, `age` s after it appeared, a draw `draw` of its own: its colour, cover and shade.
fn dead_seen(q: vec2f, len: f32, e: f32, ent: i32, angle: f32, cause: i32, lying: Lying, decay: f32, age: f32, draw: f32) -> AnimalSeen {
  // Its decay: it sinks flat about its foot.
  let flat = 1.0 - (1.0 - FLAT_LEFT) * decay * decay;
  let at = vec2f(q.x, (q.y + lying.bob * MAP_VIEW.y) / flat);
  var seen = body_look(at, len, e, ent, angle, lying.sunk, cause == CAUSE_DROWNED && lying.afloat > 0.0);
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return seen; }
  var rgb = seen.rgb;
  let luma = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  var shade = seen.shade;
  if (cause == CAUSE_BROKEN) { rgb = mix(rgb, DUST_COLOUR * (0.5 + luma), DUST_SHARE); }
  if (cause == CAUSE_FLAME) {
    let ember = exp(-max(age, 0.0) / EMBER_S);
    rgb = CHAR_COLOUR * (CHAR_FORM.x + CHAR_FORM.y * luma);
    rgb += EMBER_COLOUR * EMBER_GAIN * ember * ember * smoothstep(0.02, 0.2, luma) * (0.5 + 0.5 * sin(WANDER_TAU * (herds.time.x * 0.7 + luma * 9.0 + draw * 5.0)));
    let r = length(vec2f(q.x, q.y * 2.0)) / len;
    shade = max(shade, SOOT_SHADE * (1.0 - ease(SOOT_LENGTHS.x, SOOT_LENGTHS.y, r)));
  }
  if (cause == CAUSE_DROWNED) {
    let wet = ease(-0.02, 0.1, lying.depth + 0.02);
    rgb = mix(rgb * (1.0 - WET_DARK * wet), SILT_COLOUR * (0.5 + luma), SILT_STAIN * wet);
    shade *= mix(1.0, AFLOAT_SHADOW, lying.afloat);
  }
  rgb = mix(rgb, DRIED_COLOUR * (0.5 + luma), DRIED_SHARE * ease(0.15, 0.8, decay));
  return AnimalSeen(rgb, seen.a, shade);
}
