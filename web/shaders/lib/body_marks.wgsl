// The bodies of the takers that edits killed (web/src/bodies.ts), drawn from the animals' own sprites in their dead pose (the
// animal lying on its side, web/textures/bake/animals.cjs), with the sprites' shade, shadow and hiding by the trees' depth
// (lib/herd_marks.wgsl `animal_seen_in`, `hits_over`): a body lies where its animal stood (web/src/body-places.ts) and shows by how
// it died. A body that a blast broke lies thrown down, a little dusty. One that burnt is charred (dark, with soot about it) and
// glows as embers do for a while after its fire's front reached it (the Fire look's heat, web/src/burns.ts `HOT_COOL_H`). One that
// drowned floats on the flood's sheet (the Flood look's depth, lib/rock.wgsl `flood_at`, land.wgsl `flood_over`): it rides on the water,
// its lower part under the liquid, bobbing, and where the water is too shallow to carry it, it lies on wet ground. All of them
// decay by the world's own clock (`decay`, 0 whole, 1 gone): they sink and go flat, dull and brown, and fade.

// The bodies the draw holds at most (web/src/bodies.ts `BODIES_IN_VIEW`), and its uniforms: the count (x), then for each body three
// four-wide members: its place m down the draw (x, y), its length, m, and its animal; its place m from the map's corner (x, y), the
// way it lies (radians clockwise from north) and how it died (`BROKEN`, `FLAME` or `DROWNED`); how far its decay has gone (0..1),
// the seconds since it appeared, the share of its drift to the shore it has made (0..1) and a draw of its own (0..1).
const BODIES_MOST = 48;
struct Bodies { head: vec4f, items: array<vec4f, 144> }
@group(0) @binding(4) var<uniform> bodies: Bodies;

const BROKEN = 0;
const FLAME = 1;
const DROWNED = 2;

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

// The bodies drawn at the pixel so far, nearest the north first (the order plants are drawn in, cover.wgsl `lattice`).
const HITS_MOST = 4;
var<private> hits: array<AnimalHit, HITS_MOST>;
var<private> hits_n: i32 = 0;

// Keep `hit` among those of the pixel in the order of their feet (one of the farthest south is left out where all are full).
fn hit_keep(hit: AnimalHit) {
  var at = hits_n;
  while (at > 0 && hits[at - 1].foot_y > hit.foot_y) { at--; }
  if (at >= HITS_MOST) { return; }
  var k = min(hits_n, HITS_MOST - 1);
  while (k > at) { hits[k] = hits[k - 1]; k--; }
  hits[at] = hit;
  hits_n = min(hits_n + 1, HITS_MOST);
}

// The bodies of `hits` laid over the pixel `px` of the target (`p` its place down the draw), premultiplied, from the north in the
// order their feet lie, each hidden by the trees in front of it.
fn hits_over(p: vec2f, px: vec2f) -> vec4f {
  let trees = trees_at(px);
  var dst = vec4f(0.0);
  var shade = trees.shade;
  for (var k = 0; k < hits_n; k++) { hit_lay(&dst, &shade, hits[k], trees, p); }
  return hits_paint(dst, trees);
}

// The cell of animal `ent` lying (its last pose) heading `angle` (radians clockwise from north).
fn dead_cell(ent: i32, angle: f32) -> Cell { return cell_of(ent, animal_dead_k(ent) / ANIMAL_HEADINGS, vec2f(sin(angle), -cos(angle))); }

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

// Body `i` of the draw at the pixel `p` m from the draw's corner, `e` m a pixel: kept among the hits of the pixel (herd_marks.wgsl).
fn body_seen(i: i32, p: vec2f, e: f32) {
  let a = bodies.items[3 * i];
  let b = bodies.items[3 * i + 1];
  let c = bodies.items[3 * i + 2];
  let len = a.z;
  let ent = i32(a.w);
  let q = p - a.xy;
  if (dot(q, q) > SHADOW_REACH * SHADOW_REACH * len * len) { return; }
  let single = on_its_own(len, e);
  if (single <= 0.0) { return; }
  let kind = i32(b.w);
  let ground = tile_at(b.xy);
  let scale = len / animal_len(ent);
  let thick = animal_dead_high(ent) * scale;
  // The liquid under it (a flood's sheet: the depth, m) and how afloat it is, its lower part under the liquid.
  var depth = 0.0;
  var afloat = 0.0;
  if (kind == DROWNED) {
    depth = max(flood_over(b.xy, ground.h, length(ground.slope), FLOOD_PLANT_E), 0.0);
    afloat = ease(AFLOAT_M.x, AFLOAT_M.y, depth);
  }
  let sunk = min(depth, SUBMERGED_SHARE * thick);
  let bob = BOB_M * min(len, 2.0) * afloat * sin(WANDER_TAU * (herds.time.z / mix(BOB_S.x, BOB_S.y, c.w) + c.w * 7.0));
  // Its decay: it sinks flat about its foot.
  let flat = 1.0 - (1.0 - FLAT_LEFT) * c.x * c.x;
  let seen_at = vec2f(q.x, (q.y + bob * MAP_VIEW.y) / flat);
  var seen = body_look(seen_at, len, e, ent, b.z, sunk, kind == DROWNED && afloat > 0.0);
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return; }
  var rgb = seen.rgb;
  let luma = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  var shade = seen.shade;
  if (kind == BROKEN) { rgb = mix(rgb, DUST_COLOUR * (0.5 + luma), DUST_SHARE); }
  if (kind == FLAME) {
    let ember = exp(-max(c.y, 0.0) / EMBER_S);
    rgb = CHAR_COLOUR * (CHAR_FORM.x + CHAR_FORM.y * luma);
    rgb += EMBER_COLOUR * EMBER_GAIN * ember * ember * smoothstep(0.02, 0.2, luma) * (0.5 + 0.5 * sin(WANDER_TAU * (herds.time.z * 0.7 + luma * 9.0 + c.w * 5.0)));
    let r = length(vec2f(q.x, q.y * 2.0)) / len;
    shade = max(shade, SOOT_SHADE * (1.0 - ease(SOOT_LENGTHS.x, SOOT_LENGTHS.y, r)));
  }
  if (kind == DROWNED) {
    let wet = ease(-0.02, 0.1, depth + 0.02);
    rgb = mix(rgb * (1.0 - WET_DARK * wet), SILT_COLOUR * (0.5 + luma), SILT_STAIN * wet);
    shade *= mix(1.0, AFLOAT_SHADOW, afloat);
  }
  rgb = mix(rgb, DRIED_COLOUR * (0.5 + luma), DRIED_SHARE * ease(0.15, 0.8, c.x));
  let gone = 1.0 - ease(GONE_BY.x, GONE_BY.y, c.x);
  let wet = single * herds.map.w * gone * ease(0.0, APPEAR_S, c.y);
  hit_keep(AnimalHit(a.y, rgb, seen.a * wet, shade * wet, light_on(ground.slope)));
}

// Find the bodies that cover the pixel `p` m from the draw's corner (`e` m a pixel), into `hits`.
fn bodies_decide(p: vec2f, e: f32) {
  hits_n = 0;
  if (herds.time.w < 0.5) { return; }
  for (var i = 0; i < BODIES_MOST; i++) {
    if (f32(i) >= bodies.head.x) { break; }
    body_seen(i, p, e);
  }
}
