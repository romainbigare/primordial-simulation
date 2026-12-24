// The look of a body an edit killed (the cause of its key, web/src/body-types.ts), drawn by lying.wgsl: from the
// animals' own sprites in their dead pose (the animal lying on its side, web/textures/bake/animals.cjs), with the sprites' shade,
// shadow and hiding by the trees' depth (lib/herd_marks.wgsl, `hit_over`). A body that a blast broke lies thrown
// down, a little dusty. One that burnt is charred (dark, with soot about it) and glows as embers do for a while after its fire's
// front reached it (the Fire look's heat, web/src/burns.ts `HOT_COOL_H`). One that drowned floats on the flood's sheet (the Flood
// look's depth, lib/rock_flows.wgsl `flood_at`, land_state.wgsl `flood_over`): it rides on the water, its lower part under the
// liquid, bobbing, and where the water is too shallow to carry it, it lies on wet ground. One a boot crushed is burst: a pressed mat of fur and blood,
// with its flesh scattered about it and its own big dark splash (`crushed_seen`). A body that bled (a blast's or a boot's) lies on a dark
// stain of its blood, restrained: near-black where it lies thick, matte, browning as it ages (`stain_of`). All of them decay by the world's
// own clock (`decay`, 0 whole, 1 gone): they sink and go flat, dull and brown, and fade. A thrown body is in the air (`Air`): lifted up the
// screen, turning, its shadow on the ground (lib/body_tree.wgsl draws a tree's look of it).

// A drowned body floats from this depth of liquid under it (m) to wholly afloat at the second; afloat, this share of its thickness is
// under the liquid at most; it bobs this far (m, of a body up to two metres long) in this many seconds (least, most, by its draw).
const AFLOAT_M = vec2f(0.03, 0.30);
const SUBMERGED_SHARE = 0.55;
const BOB_M = 0.012;
const BOB_S = vec2f(3.0, 5.5);
// The lowest edge of a body partly under liquid (`sunk_sprite`) is looked for with this many reads below a texel; the cover
// below it (0..1, the share of those reads that are cover) over which the texel goes from hidden (the first) to shown (the
// second); and how much darker the wet fur just over the cut is.
const SUNK_TAPS = 4;
const SUNK_EDGE = vec2f(0.5, 0.95);
const SUNK_WET = 0.35;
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
// What a body that bled lies on (linear, matte): its blood near-black where it lies thick, dark red where it is thin and soaked in, and the brown it dries to
// (as the body decays); the stain's two half axes under a body that was broken (in lengths: along it, across it), the share of the stain's edge the noise breaks and
// how opaque it is at most.
const BLOOD_THICK = vec3f(0.0030, 0.0002, 0.0002);
const BLOOD_THIN = vec3f(0.012, 0.0007, 0.0007);
const BLOOD_BROWN = vec3f(0.036, 0.020, 0.010);
const STAIN_AXES = vec2f(0.52, 0.36);
const STAIN_RAGGED = 0.30;
const STAIN_OPAQUE = 0.97;
// A body a boot crushed has no outline left: a pressed mat of its own fur and blood, `CRUSH_MAT` lengths along it and across (half axes), mottled `CRUSH_FUR` of the way to
// fur, its fur this much darkened. Its splash reaches this many lengths from its foot at most, in lobes the share `SPLASH_LOBES` makes of it, with
// `SPLASH_DROPS` drops past its edge; the torn flesh about it is `TORN_N` pieces from `TORN_NEAR` to `TORN_FAR` lengths out, each `TORN_SIZE` lengths across at
// most (the least a quarter of it), of three kinds: flesh, hide and fat, in these colours.
const CRUSH_MAT = vec2f(0.8, 0.42);
const CRUSH_FUR = 0.5;
const CRUSH_DARK = 0.09;
const SPLASH_REACH = 0.92;
const SPLASH_LOBES = 0.30;
const SPLASH_DROPS = 3;
const TORN_N = 6;
const TORN_NEAR = 0.12;
const TORN_FAR = 0.55;
const TORN_SIZE = 0.085;
const TORN_FLESH = vec3f(0.030, 0.0045, 0.0035);
const TORN_HIDE = vec3f(0.022, 0.015, 0.011);
// The stream of the noise of the stain and of the torn flesh.
const STAIN_STREAM = 91;
// A decaying body: how flat it goes at most (the share of its height left), the colour its hide dries to (linear) and how much of
// it shows by the end, and the part of the decay (0..1) over which it fades to nothing.
const FLAT_LEFT = 0.3;
const DRIED_COLOUR = vec3f(0.17, 0.13, 0.09);
const DRIED_SHARE = 0.6;
const GONE_BY = vec2f(0.5, 0.97);

// A body fades in over this many seconds from the moment it appears (no body pops into the picture).
const APPEAR_S = 0.8;

// A body in the air is lifted its height times `MAP_VIEW.y` up the screen and its picture rolls about its middle (half its thickness up from its foot); its
// shadow stays on the ground, shifted along the sun by its height times `shadow_run()` and its edge as soft as the sun's disc makes it, this many metres
// wide a metre of height (a texel `z` m up blurs its shadow over about 0.036 z under a 15 degree sun: models.wgsl).
const AIR_SOFT = 0.036;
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
  let bob = BOB_M * min(len, 2.0) * afloat * sin(WANDER_TAU * (view_now() / mix(BOB_S.x, BOB_S.y, draw) + draw * 7.0));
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

// The box that holds the boxes `a` and `b`.
fn fill_union(a: Fill, b: Fill) -> Fill { return Fill(min(a.lo, b.lo), max(a.hi, b.hi)); }

// The box a body of cause `cause` fills with what it lies on, m from its foot: its stain's or its splash's reach about its foot.
fn stain_fill(len: f32, cause: i32) -> Fill {
  let reach = len * select(STAIN_AXES.x * 1.9, select(0.0, 1.5 * SPLASH_REACH * (1.0 + SPLASH_LOBES) * 1.3, cause == CAUSE_CRUSHED), cause != CAUSE_BROKEN);
  return Fill(vec2f(-reach), vec2f(reach));
}

// How thick a body of animal `ent` and length `len` lies, m.
fn dead_thick(ent: i32, len: f32) -> f32 { return animal_dead_high(ent) * len / animal_len(ent); }

// The body of animal `ent`, `len` m long, lying `angle`, in the air `air`: its box over its foot, m: the rolled picture (a circle about its middle, lifted) and
// its shadow (the box it fills on the ground, shifted along the sun).
fn dead_fill_air(ent: i32, len: f32, angle: f32, cause: i32, air: Air) -> Fill {
  var rest = fill_union(dead_fill(ent, len, angle), stain_fill(len, cause));
  if (air.z <= 0.0 && air.roll == 0.0) { return rest; }
  let mid = vec2f(0.0, -(0.5 * dead_thick(ent, len) + air.z) * MAP_VIEW.y);
  let r = 1.42 * max(max(abs(rest.lo.x), abs(rest.hi.x)), max(abs(rest.lo.y), abs(rest.hi.y)));
  let shift = vec2f(shadow_run() * air.z);
  return fill_union(Fill(mid - vec2f(r), mid + vec2f(r)), Fill(rest.lo + shift, rest.hi + shift));
}

// The sprite of an animal whose lowest `sunk` m lie under liquid, seen at `q` m east and south of its foot: its cover is cut
// that far up from the lowest edge of its silhouette (the liquid's own colour, already on the screen, shows through), the wet fur
// above the cut a little darker.
fn sunk_sprite(q: vec2f, len: f32, e: f32, ent: i32, cell: Cell, sunk: f32) -> vec4f {
  let s = sprite_at(q, len, ent, cell);
  var seen = sprite_of(s, e);
  if (sunk > 0.0 && seen.a > 0.0) {
    // The silhouette's lowest edge below this texel: how far down (in the sprite's view) its cover goes on.
    let down = sunk * MAP_VIEW.y / s.side;
    var below = 0.0;
    for (var k = 1; k <= SUNK_TAPS; k++) {
      let at = vec2f(s.uv.x, min(s.uv.y + down * f32(k) / f32(SUNK_TAPS), 1.0));
      below += animal_texel(s.box, at, e / s.side, false).a / f32(SUNK_TAPS);
    }
    let under = 1.0 - ease(SUNK_EDGE.x, SUNK_EDGE.y, below);
    seen.a *= 1.0 - under;
    seen = vec4f(seen.rgb * (1.0 - SUNK_WET * ease(0.0, 1.0, 1.0 - below)), seen.a);
  }
  return seen;
}

// The body of animal `ent` as seen at `q` m east and south of its foot, lying `angle`: its colour, cover and shade, the two nearest
// headings baked blended by how near the angle is to each where `blend` (a body that turns). Its picture is read at `qs` and its shadow at `qh`
// (the same place where it is on the ground), the shadow's edge at least `soft` m wide.
fn body_look(qs: vec2f, qh: vec2f, soft: f32, len: f32, e: f32, ent: i32, angle: f32, sunk: f32, blend: bool) -> AnimalSeen {
  let step = WANDER_TAU / f32(HEADINGS);
  let at = angle / step;
  let near = select(round(at), floor(at), blend);
  let ca = dead_cell(ent, near * step);
  let sa = sunk_sprite(qs, len, e, ent, ca, sunk);
  let ha = animal_shadow(qh, len, e, ent, ca, soft);
  if (!blend) { return AnimalSeen(sa.rgb, sa.a, ha); }
  let share = at - near;
  if (share <= 0.0) { return AnimalSeen(sa.rgb, sa.a, ha); }
  let cb = dead_cell(ent, (near + 1.0) * step);
  let sb = sunk_sprite(qs, len, e, ent, cb, sunk);
  let hb = animal_shadow(qh, len, e, ent, cb, soft);
  let wa = sa.a * (1.0 - share);
  let wb = sb.a * share;
  return AnimalSeen((sa.rgb * wa + sb.rgb * wb) / max(wa + wb, 1e-6), mix(sa.a, sb.a, share), mix(ha, hb, share));
}

// The share of a body that shows by its decay `decay` (0..1) and the seconds `age` since it appeared (no body pops into the picture).
fn dead_shows(decay: f32, age: f32) -> f32 { return (1.0 - ease(GONE_BY.x, GONE_BY.y, decay)) * ease(0.0, APPEAR_S, age); }

// The colour `rgb` of a body of luminance `luma` that has decayed `decay` of the way to gone: its hide dried dark and brown.
fn dried(rgb: vec3f, luma: f32, decay: f32) -> vec3f { return mix(rgb, DRIED_COLOUR * (0.5 + luma), DRIED_SHARE * ease(0.15, 0.8, decay)); }

// The blood's colour (linear) at thickness `thick` (0..1) of a stain that has decayed `decay` of the way to gone: it dries to brown first where it lies thin.
fn blood_of(thick: f32, decay: f32) -> vec3f {
  let wet = mix(BLOOD_THIN, BLOOD_THICK, thick);
  return mix(wet, BLOOD_BROWN, ease(0.0, 0.9, decay) * (1.0 - 0.6 * thick));
}

// The noise of the stain and the torn flesh at the point `p` (in lengths), `draw` and a stream: 0 about, -1..1.
fn stain_noise(p: vec2f, draw: f32, k: i32) -> f32 { return noise(p + vec2f(draw * 61.0, draw * 17.0), STAIN_STREAM + k).x; }

// What a body that bled lies on, at `q` m east and south of its foot: its blood's colour and cover. A broken body lies on an irregular pool under it, a little
// longer than it is wide along the way it lies (`angle`, radians clockwise from north); a crushed one on its own big splash (`splash_of`). Restrained: dark, matte,
// the ground's texture through it, no rays and no gloss.
fn stain_of(q: vec2f, len: f32, angle: f32, cause: i32, decay: f32, draw: f32) -> vec4f {
  let p = q / len;
  var thick = 0.0;
  var cover = 0.0;
  if (cause == CAUSE_BROKEN) {
    // (A pool that grows out from under the body: its outline warped by two scales of noise, its edge uneven, darker at the middle.)
    let way = vec2f(sin(angle), -cos(angle));
    let warp = p + 0.12 * vec2f(stain_noise(2.5 * p, draw, 6), stain_noise(2.5 * p + 7.0, draw, 7));
    let r = length(vec2f(dot(warp, way) / STAIN_AXES.x, dot(warp, vec2f(-way.y, way.x)) / STAIN_AXES.y)) * (1.0 - STAIN_RAGGED * (0.65 * stain_noise(3.0 * p, draw, 0) + 0.35 * stain_noise(9.0 * p, draw, 8)));
    cover = 1.0 - smoothstep(0.55, 1.0, r);
    thick = 1.0 - smoothstep(0.0, 0.8, r);
  } else if (cause == CAUSE_CRUSHED) {
    let s = splash_of(p, angle, draw);
    cover = s.x; thick = s.y;
  }
  if (cover <= 0.0) { return vec4f(0.0); }
  // (Clots: where it lies thickest it is darker still and uneven, as it soaks in.)
  thick = clamp(thick * (0.9 + 0.2 * stain_noise(4.0 * p, draw, 2)), 0.0, 1.0);
  return vec4f(blood_of(thick, decay), cover * STAIN_OPAQUE * (1.0 - 0.45 * ease(0.3, 1.0, decay)) * mix(0.88, 1.0, thick));
}

// The splash of a crushed body at `p` (in lengths from its foot) whose body lies `angle`: its cover and how thick it lies, 0..1. The sole squeezes the blood out
// across the body: a dense middle that flows into two to four wide, uneven lobes, their edges blotched where the ground drinks it, a few short broken runs off the
// lobes' sides and a few drops gathered near their ends. Each body's own draw sets the lobes, so no two are alike.
fn splash_of(p: vec2f, angle: f32, draw: f32) -> vec2f {
  let way = vec2f(sin(angle), -cos(angle));
  let across = vec2f(-way.y, way.x);
  let seed = i32(floor(draw * 4096.0)) * 32;
  let r = length(p + 0.10 * vec2f(stain_noise(3.0 * p, draw, 4), stain_noise(3.0 * p + 5.0, draw, 9))) / (0.36 * SPLASH_REACH * (1.0 + 0.3 * stain_noise(2.0 * p, draw, 3)));
  var cover = 1.0 - smoothstep(0.7, 1.0, r);
  var thick = 1.0 - smoothstep(0.25, 1.0, r);
  let lobes = 2 + i32(3.0 * unit(vec2i(seed, 1), STAIN_STREAM));
  var side = select(-1.0, 1.0, unit(vec2i(seed, 2), STAIN_STREAM) > 0.5);
  for (var i = 0; i < lobes; i++) {
    let h = vec4f(unit(vec2i(seed + i, 3), STAIN_STREAM), unit(vec2i(seed + i, 5), STAIN_STREAM), unit(vec2i(seed + i, 7), STAIN_STREAM), unit(vec2i(seed + i, 9), STAIN_STREAM));
    // (Mostly across the body, to one side or the other, turned by up to 40 degrees; the length uneven.)
    let turn = (h.x - 0.5) * 1.4;
    let dir = normalize(across * side * cos(turn) + way * sin(turn));
    let reach = SPLASH_REACH * (0.5 + 0.5 * h.y);
    let bent = vec2f(-dir.y, dir.x) * (h.z - 0.5) * 0.3;
    side = select(-side, side, h.w > 0.75);
    // (The lobe: wide, a little narrower toward its end, its edge broken by two scales of noise.)
    let s = clamp(dot(p, dir) / reach, 0.0, 1.0);
    let off = length(p - dir * reach * s - bent * reach * s * s) / (1.0 + 0.45 * stain_noise(5.0 * p, draw, 10 + i) + 0.2 * stain_noise(13.0 * p, draw, 20 + i));
    let width = (0.17 + 0.10 * h.w) * (1.0 - 0.45 * s);
    cover = max(cover, 1.0 - smoothstep(0.6 * width, width, off));
    thick = max(thick, (1.0 - smoothstep(0.0, 0.7 * width, off)) * (1.0 - 0.75 * s));
    // (Short broken runs off its side, and drops near its end.)
    for (var k = 0; k < 2; k++) {
      let g = vec3f(unit(vec2i(seed + i * 4 + k, 11), STAIN_STREAM), unit(vec2i(seed + i * 4 + k, 13), STAIN_STREAM), unit(vec2i(seed + i * 4 + k, 15), STAIN_STREAM));
      let root = (dir * reach + bent * reach) * (0.45 + 0.4 * g.x);
      let ang = (g.y - 0.5) * 2.2;
      let run = normalize(vec2f(dir.x * cos(ang) - dir.y * sin(ang), dir.x * sin(ang) + dir.y * cos(ang)));
      let rl = 0.10 + 0.10 * g.z;
      let t = clamp(dot(p - root, run) / rl, 0.0, 1.0);
      let ro = length(p - root - run * rl * t);
      let rw = 0.032 * (1.0 - 0.7 * t) * (1.0 + 0.4 * stain_noise(9.0 * p, draw, 30 + k));
      cover = max(cover, 1.0 - smoothstep(0.6 * rw, rw, ro));
      let at = dir * reach * (1.05 + 0.25 * g.x) + bent * reach + vec2f(-dir.y, dir.x) * (g.y - 0.5) * 0.22;
      let size = 0.012 + 0.016 * g.z;
      cover = max(cover, 1.0 - smoothstep(0.75 * size, size, length(p - at)));
    }
  }
  for (var i = 0; i < SPLASH_DROPS; i++) {
    let h = vec3f(unit(vec2i(seed + i, 17), STAIN_STREAM), unit(vec2i(seed + i, 19), STAIN_STREAM), unit(vec2i(seed + i, 21), STAIN_STREAM));
    let at = (0.5 + 0.3 * h.y) * SPLASH_REACH * (across * side * (h.x - 0.3) * 2.0 + way * (h.z - 0.5));
    let size = 0.010 + 0.012 * h.z;
    cover = max(cover, 1.0 - smoothstep(0.75 * size, size, length(p - at)));
  }
  return vec2f(cover, thick);
}

// The torn flesh of a crushed body at `q` m east and south of its foot (`len` m long, `e` m a pixel): `TORN_N` pieces scattered about it, each an irregular lump of flesh, hide or fat, matte, lit
// from the north-west a little by its own bump. Its colour (linear) and cover.
fn torn_flesh(q: vec2f, len: f32, e: f32, draw: f32, decay: f32) -> vec4f {
  var got = vec4f(0.0);
  for (var i = 0; i < TORN_N; i++) {
    let h = vec4f(unit(vec2i(i, 11), STAIN_STREAM), unit(vec2i(i, 13), STAIN_STREAM), unit(vec2i(i, 17), STAIN_STREAM), unit(vec2i(i, 19), STAIN_STREAM));
    let turn = 6.2832 * fract(h.x + draw * 3.1);
    let far = len * mix(TORN_NEAR, TORN_FAR, sqrt(fract(h.y + draw * 5.3)));
    let at = far * vec2f(cos(turn), sin(turn));
    let size = max(len * TORN_SIZE * mix(0.25, 1.0, h.z * h.z), 0.9 * e);
    let across = 0.5 + 0.5 * h.w;
    let spin = 6.2832 * fract(h.z * 7.7 + h.w);
    let v = q - at;
    let u = vec2f(v.x * cos(spin) + v.y * sin(spin), -v.x * sin(spin) + v.y * cos(spin)) / vec2f(size, size * across);
    let rough = 0.28 * stain_noise(0.9 * len * v / size + h.x * 40.0, draw, 5);
    let d = length(u) * (1.0 + rough);
    let cover = 1.0 - smoothstep(0.75, 1.0, d);
    if (cover <= 0.0) { continue; }
    let kind = fract(h.w * 5.3 + h.z);
    let base = select(TORN_FLESH, TORN_HIDE, kind > 0.7);
    // (Its own bump: lit on its north-west side, darker on the other.)
    let lit = clamp(1.0 + 0.9 * (dome_lambert(clamp(-v / size, vec2f(-0.9), vec2f(0.9)) * 0.7) / LIGHT.z - 1.0) * 0.25, 0.6, 1.45);
    // (Wet: a small bright spot on its north-west shoulder.)
    let glint = 0.10 * smoothstep(0.6, 0.95, dot(-v / size, vec2f(0.7071))) * smoothstep(0.5, 0.0, d);
    let rgb = mix(base * lit, BLOOD_BROWN * lit, ease(0.0, 0.9, decay) * 0.8) * (1.0 - 0.0) + vec3f(glint) * (1.0 - ease(0.0, 0.9, decay));
    got += vec4f(rgb * cover, cover) * (1.0 - got.a);
  }
  return vec4f(got.rgb / max(got.a, 1e-6), got.a);
}

// The pressed mat of a crushed body at `q` m east and south of its foot, lying `angle`: its colour (linear) and cover. An irregular patch about its middle, mostly blood
// with its own fur, sampled from the middle of its sprite, in torn patches, no outline and no hard edge.
fn crushed_mat(q: vec2f, len: f32, e: f32, ent: i32, angle: f32, decay: f32, draw: f32) -> vec4f {
  let p = q / len;
  let way = vec2f(sin(angle), -cos(angle));
  let across = vec2f(-way.y, way.x);
  let warp = p + 0.10 * vec2f(stain_noise(3.0 * p, draw, 11), stain_noise(3.0 * p + 3.0, draw, 12));
  let d = length(vec2f(dot(warp, way), dot(warp, across)) / CRUSH_MAT) * (1.0 + 0.35 * stain_noise(5.0 * p, draw, 13));
  let cover = 1.0 - smoothstep(0.45, 1.05, d);
  if (cover <= 0.0) { return vec4f(0.0); }
  // (The fur: three taps of the sprite's middle, moved about by the noise, so the mat's texture is the animal's own.)
  let step = WANDER_TAU / f32(HEADINGS);
  let cell = dead_cell(ent, round(angle / step) * step);
  let mid = vec2f(0.0, -0.5 * dead_thick(ent, len) * MAP_VIEW.y);
  var fur = vec4f(0.0);
  for (var i = 0; i < 3; i++) {
    let at = mid + len * (way * (0.12 * (f32(i) - 1.0) + 0.05 * stain_noise(7.0 * p, draw, 14 + i)) + across * 0.03 * stain_noise(11.0 * p, draw, 17 + i));
    let tap = animal_sprite(at + 0.02 * len * vec2f(stain_noise(23.0 * p, draw, 20 + i), stain_noise(23.0 * p + 9.0, draw, 23 + i)), len, e, ent, cell);
    fur += vec4f(tap.rgb * tap.a, tap.a);
  }
  let hide = select(TORN_HIDE, fur.rgb / max(fur.a, 1e-6), fur.a > 0.1) * CRUSH_DARK * 4.0;
  let furry = CRUSH_FUR * smoothstep(-0.4, 0.5, stain_noise(6.0 * p, draw, 1)) * (1.0 - smoothstep(0.35, 0.95, d));
  let wet = blood_of(1.0 - 0.5 * smoothstep(0.0, 1.0, d), decay);
  let rgb = dried(mix(wet * 1.4, hide, furry), 0.5, decay);
  return vec4f(rgb, cover);
}

// A body a boot crushed, seen at `q` m east and south of its foot: its splash and the torn flesh, and on them its pressed mat, no shade (it casts none). Its colour, cover and shade.
fn crushed_seen(q: vec2f, len: f32, e: f32, ent: i32, angle: f32, decay: f32, draw: f32) -> AnimalSeen {
  var under = stain_of(q, len, angle, CAUSE_CRUSHED, decay, draw);
  let torn = torn_flesh(q, len, e, draw, decay);
  under = vec4f(mix(under.rgb, torn.rgb, torn.a), under.a + torn.a * (1.0 - under.a));
  let mat = crushed_mat(q, len, e, ent, angle, decay, draw);
  let a = mat.a + under.a * (1.0 - mat.a);
  return AnimalSeen((mat.rgb * mat.a + under.rgb * under.a * (1.0 - mat.a)) / max(a, 1e-6), a, 0.0);
}

// The body of animal `ent`, `len` m long, of cause `cause` lying `angle`, seen at `q` m east and south of its foot, `e` m a pixel, in
// `lying`, `decay` of the way to gone, `age` s after it appeared, a draw `draw` of its own, in the air `air`: its colour, cover and shade.
fn dead_seen(q: vec2f, len: f32, e: f32, ent: i32, angle: f32, cause: i32, lying: Lying, decay: f32, age: f32, draw: f32, air: Air) -> AnimalSeen {
  if (cause == CAUSE_CRUSHED) { return crushed_seen(q, len, e, ent, angle, decay, draw); }
  // Its decay: it sinks flat about its foot.
  let flat = 1.0 - (1.0 - FLAT_LEFT) * decay * decay;
  var qs = vec2f(q.x, (q.y + lying.bob * MAP_VIEW.y) / flat);
  var qh = qs;
  var soft = 0.0;
  if (air.z > 0.0 || air.roll != 0.0) {
    // In the air: its picture is read where it is lifted and rolled about its middle, its shadow where the sun puts it.
    let mid = vec2f(0.0, -0.5 * dead_thick(ent, len) * MAP_VIEW.y);
    let r = q - (mid - vec2f(0.0, air.z * MAP_VIEW.y));
    qs = mid + vec2f(r.x * cos(air.roll) + r.y * sin(air.roll), -r.x * sin(air.roll) + r.y * cos(air.roll));
    qh = vec2f(q.x, q.y / flat) - vec2f(shadow_run() * air.z);
    soft = AIR_SOFT * air.z;
  }
  var seen = body_look(qs, qh, soft, len, e, ent, angle, lying.sunk, cause == CAUSE_DROWNED && lying.afloat > 0.0);
  var rgb = seen.rgb;
  let luma = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  var shade = seen.shade;
  if (seen.a > 0.0) {
    if (cause == CAUSE_BROKEN) { rgb = mix(rgb, DUST_COLOUR * (0.5 + luma), DUST_SHARE); }
    if (cause == CAUSE_FLAME) {
      let ember = exp(-max(age, 0.0) / EMBER_S);
      rgb = CHAR_COLOUR * (CHAR_FORM.x + CHAR_FORM.y * luma);
      rgb += EMBER_COLOUR * EMBER_GAIN * ember * ember * smoothstep(0.02, 0.2, luma) * (0.5 + 0.5 * sin(WANDER_TAU * (view_now() * 0.7 + luma * 9.0 + draw * 5.0)));
    }
    if (cause == CAUSE_DROWNED) {
      let wet = ease(-0.02, 0.1, lying.depth + 0.02);
      rgb = mix(rgb * (1.0 - WET_DARK * wet), SILT_COLOUR * (0.5 + luma), SILT_STAIN * wet);
    }
    rgb = dried(rgb, luma, decay);
  }
  if (cause == CAUSE_FLAME) {
    let r = length(vec2f(q.x, q.y * 2.0)) / len;
    shade = max(shade, SOOT_SHADE * (1.0 - ease(SOOT_LENGTHS.x, SOOT_LENGTHS.y, r)));
  }
  if (cause == CAUSE_DROWNED) { shade *= mix(1.0, AFLOAT_SHADOW, lying.afloat); }
  var body = vec4f(rgb, seen.a);
  // What it lies on and, burst, the flesh torn from it: under it and about it, on the ground, not in the air.
  if (air.z <= 0.0 && cause == CAUSE_BROKEN) {
    var under = stain_of(q, len, angle, cause, decay, draw);
    let a = body.a + under.a * (1.0 - body.a);
    body = vec4f((body.rgb * body.a + under.rgb * under.a * (1.0 - body.a)) / max(a, 1e-6), a);
  }
  return AnimalSeen(body.rgb, body.a, shade);
}
