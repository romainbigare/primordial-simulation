// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl rock.wgsl wander.wgsl swarm.wgsl animal.wgsl
// The animals of the live map's takers (web/src/creatures.ts), drawn over the map at every frame: far away not at all,
// then each herd a soft patch whose weight is the share of the ground its animals cover, then each animal on its own,
// walking, grazing, in the shadow it casts. Each square holds up to `SLOTS` kinds of takers, each a slot of members
// (web/src/herds.ts). A slot's members are kept in herds of a fixed size (one rank after another fills a herd, so a
// population that grows or shrinks leaves the others where they are), each herd at its own site, a place on a lattice
// of sites `sites` to a square's side (a pure function of the square, the slot and the herd: a lattice walked by a
// stride, so its herds spread evenly and never share a site). A herd drifts about its site with the world's time
// (lib/wander.wgsl `wander_drift`); each of its members walks about its own place in it with the page's real time
// (`wander_walk`), faces where it goes and takes steps as far as it moves. A member is born or dies at its own moment
// between two frames (`member_alive`), as the share of the gap says, and a young member grows to an adult's length as
// the share of young falls. Points are in metres, from the corner of the site cell that holds the pixel, so a place
// far from the map's corner keeps its fine detail.

struct Herds {
  // The metres into its site cell the draw's corner lies (x, y), the metres a pixel of the target takes (z) and the
  // metres a pixel of the screen takes (w), which the detail drawn is chosen by.
  corner: vec4f,
  // The site cell that holds the draw's corner (x, y), and the squares across and down (z, w).
  whole: vec4i,
  // The metres a square takes, the sites on a square's side (a power of two), how many times as steep the map reads the
  // tiles' slope, and how strongly the animals cover the map.
  map: vec4f,
  // The share of the gap between two frames that has passed, the world's time, years, and the page's real time, s.
  time: vec4f,
}
@group(0) @binding(1) var<uniform> herds: Herds;
// Of each square and slot, `SLOT_TEXELS` texels side by side (web/src/herds.ts `slotTable`): its members before and after the
// gap (whole) and the share of them young; the length of an adult and of a young member, m, and the members a herd holds;
// its colour (linear light) and how furred it is; its legs', neck's and tail's lengths and its legs' splay.
@group(0) @binding(2) var slots_tex: texture_2d<f32>;

const SLOTS = 8;
const SLOT_TEXELS = 4;
// The lengths between neighbours in a herd, and how far a member walks from its place in it, in body lengths.
const HERD_SPACING = 2.5;
const MEMBER_REACH = 0.8;
// The stride of a walking animal, in body lengths.
const STRIDE = 0.45;
// A herd's site lies this far from its site cell's middle at most, in site cells, and a herd drifts this far from it.
const SITE_JITTER = 0.15;
const SITE_DRIFT = 0.3;
// A herd spreads no wider than this, in site cells (with the jitter and the drift it stays within one site cell of its
// own, so a pixel looks at the nine site cells about it).
const HERD_RADIUS_MOST = 0.4;
// The most members a herd holds (a loop's bound).
const MEMBERS_MOST = 96;
// A member's moment of birth or death lies this far from the gap's ends, and the share of the gap it takes.
const BIRTH_FROM = 0.04;
const BIRTH_SPAN = 0.12;
// A member grows from young to adult over this share of young (web/src/herds.ts says which are young).
const MATURE_SPAN = 0.04;
// The share of its length an animal is as it is born, and the ground an animal covers, as a share of its length
// squared (its body an ellipse of 0.7 by 0.28 and its legs).
const BORN_SIZE = 0.55;
const BODY_AREA = 0.2;
// An animal hides in liquid this deep, m, from the first and wholly from the second.
const HIDDEN_M = vec2f(0.02, 0.12);
// The most a soft patch covers the ground: a herd far away stays a haze over it.
const PATCH_MOST = 0.75;

struct HerdPlace { sq: vec2i, slot: i32, rank: i32 }
// The herd the site cell `c` hosts: of each square the sites are walked by a stride and a start of the square's own, so
// the herds of its slots, the first `sites² / SLOTS` places to each slot, each rank at a site of its own.
fn herd_at(c: vec2i) -> HerdPlace {
  let m = i32(herds.map.y);
  let sq = vec2i(floor(vec2f(c) / f32(m)));
  let local = c - sq * m;
  let h = lowbias(sq, 51);
  let stride = i32((h & 2047u) * 2u + 1u);
  let start = i32((h >> 11u) & 4095u);
  let g = (stride * (local.x + m * local.y) + start) & (m * m - 1);
  let each = m * m / SLOTS;
  return HerdPlace(sq, g / each, g % each);
}

struct Slot { counts: vec4f, sizes: vec4f, look: vec4f, plan: vec4f }
fn slot_of(sq: vec2i, x: i32) -> Slot {
  let at = vec2i(sq.x * SLOT_TEXELS, sq.y * SLOTS + x);
  return Slot(textureLoad(slots_tex, at, 0), textureLoad(slots_tex, at + vec2i(1, 0), 0), textureLoad(slots_tex, at + vec2i(2, 0), 0), textureLoad(slots_tex, at + vec2i(3, 0), 0));
}

// How much of member `rank` of a slot that held `before` members and holds `after` stands at share `share` of the
// gap: one that is in both stays; one in only one is born or dies at a moment of its own, over `BIRTH_SPAN`.
fn member_alive(before: f32, after: f32, rank: i32, share: f32, seed: vec2i) -> f32 {
  let r = f32(rank);
  let was = r < floor(before);
  let is = r < floor(after);
  if (was == is) { return select(0.0, 1.0, was); }
  let when = BIRTH_FROM + (1.0 - BIRTH_SPAN - 2.0 * BIRTH_FROM) * unit(seed, 8);
  let past = smoothstep(when, when + BIRTH_SPAN, share);
  return select(1.0 - past, past, is);
}

// What the pixel has seen of the herds so far: the animals' colour (linear light, premultiplied) and cover, the shadows'
// depth, and the patches' colour (premultiplied by their weight) and weight.
struct Tally { rgb: vec3f, a: f32, shade: f32, haze: vec3f, weight: f32 }

fn kind_of(s: Slot) -> Kind { return Kind(s.look.rgb, s.look.a, s.plan.x, s.plan.y, s.plan.z, s.plan.w); }

// The light the sun and sky give ground of slope `slope`, as the map's plants take it (style.wgsl `relief_tint`).
fn light_on(slope: vec2f) -> vec3f { return relief_tint(vec3f(1.0), relief_light(hill_shade(slope, EXAGGERATE * herds.map.z))); }

// The herd `place` hosts, whose site cell lies `d` cells from the pixel's, seen at the pixel `loc` m from its site cell's
// corner (`at`: the pixel's place in the world), `e` m a pixel.
fn herd_seen(acc: ptr<function, Tally>, place: HerdPlace, d: vec2i, loc: vec2f, at: vec2f, e: f32) {
  if (place.sq.x < 0 || place.sq.y < 0 || place.sq.x >= herds.whole.z || place.sq.y >= herds.whole.w) { return; }
  let s = slot_of(place.sq, place.slot);
  let most = floor(max(s.counts.x, s.counts.y));
  let size = s.sizes.z;
  if (most < 1.0 || f32(place.rank) * size >= most) { return; }
  let sp = herds.map.x / herds.map.y;
  let first = place.rank * i32(size);
  let count = min(i32(size), i32(most) - first);
  let seed = vec2i(i32(lowbias(place.sq, 60 + place.slot) & 0x7fffffffu), place.rank);
  let jitter = (vec2f(unit(seed, 1), unit(seed, 2)) - 0.5) * 2.0 * SITE_JITTER * sp;
  let centre = (vec2f(d) + 0.5) * sp + jitter + wander_drift(seed, herds.time.y) * SITE_DRIFT * sp;
  let adult = s.sizes.x;
  let young = s.sizes.y;
  let spread = HERD_SPACING * adult * 0.5641896;
  let radius = min(spread * sqrt(f32(count)), HERD_RADIUS_MOST * sp);
  let single = on_its_own(adult, e);
  let to = loc - centre;
  // The patch: the herd's animals as a share of the ground, where they melt into one.
  let now = mix(s.counts.x, s.counts.y, herds.time.x);
  let weight = (1.0 - single) * patch_cover(to, 0.5 * radius, f32(count) * now / max(most, 1.0), BODY_AREA * adult * adult, e);
  if (weight > 0.0) {
    (*acc).haze = (*acc).haze + s.look.rgb * weight;
    (*acc).weight = (*acc).weight + weight;
  }
  // The animals: those whose body or shadow may reach the pixel.
  if (single <= 0.0 || length(to) > radius + (MEMBER_REACH + SHADOW_REACH + BODY_REACH) * adult) { return; }
  let kind = kind_of(s);
  let sm = i32(lowbias(place.sq, 70 + place.slot) & 0x7fffffffu);
  let young_share = mix(s.counts.z, s.counts.w, herds.time.x);
  for (var j = 0; j < MEMBERS_MOST; j++) {
    if (j >= count) { break; }
    let rank = first + j;
    let seed_m = vec2i(sm, rank);
    let alive = member_alive(s.counts.x, s.counts.y, rank, herds.time.x, seed_m);
    if (alive <= 0.0) { continue; }
    // How young it is: a member grows up as the share of young falls below its own draw.
    let youth = 1.0 - smoothstep(young_share - MATURE_SPAN, young_share + MATURE_SPAN, MATURE_SPAN + (1.0 - MATURE_SPAN) * unit(seed_m, 7));
    let len = mix(adult, young, youth) * mix(BORN_SIZE, 1.0, alive);
    let angle = 2.399963 * f32(j) + WANDER_TAU * unit(seed, 3);
    let home = spread * sqrt(f32(j) + 0.5) * vec2f(cos(angle), sin(angle)) + (vec2f(unit(seed_m, 5), unit(seed_m, 6)) - 0.5) * 0.5 * spread;
    let walk = wander_walk(seed_m, herds.time.z, MEMBER_REACH * len, STRIDE * len);
    let q = loc - (centre + home + walk.at);
    if (dot(q, q) > SHADOW_REACH * SHADOW_REACH * len * len) { continue; }
    let turn = sin(WANDER_TAU * (herds.time.z / 3.1 + unit(seed_m, 9)));
    let bob = sin(WANDER_TAU * (herds.time.z / 1.7 + unit(seed_m, 10)));
    let seen = animal_seen(q, len, e, kind, Pose(walk.steps, walk.pace, (1.0 - walk.pace) * 0.85, turn, bob, walk.heading));
    if (seen.body <= 0.0 && seen.shade <= 0.0) { continue; }
    // It stands where it stands: not in liquid, in the ground's light there.
    let foot = at - q;
    let g = ground_at(foot, false);
    let depth = state_at(foot, g, corners(foot / land.map.x)).depth;
    let dry = alive * single * (1.0 - ease(HIDDEN_M.x, HIDDEN_M.y, depth));
    let a = seen.body * dry;
    (*acc).rgb = seen.rgb * light_on(g.slope) * a + (*acc).rgb * (1.0 - a);
    (*acc).a = a + (*acc).a * (1.0 - a);
    (*acc).shade = max((*acc).shade, seen.shade * dry);
  }
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let e = herds.corner.w;
  let sp = herds.map.x / herds.map.y;
  let into = herds.corner.xy + (v.px - draw.rect.xy) * herds.corner.z;
  let cell = floor(into / sp);
  let loc = into - cell * sp;
  let c0 = herds.whole.xy + vec2i(cell);
  let at = vec2f(c0) * sp + loc;
  var acc = Tally(vec3f(0.0), 0.0, 0.0, vec3f(0.0), 0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      herd_seen(&acc, herd_at(c0 + vec2i(i, j)), vec2i(i, j), loc, at, e);
    }
  }
  var out = vec4f(0.0, 0.0, 0.0, acc.shade);
  if (acc.weight > 0.0) {
    let a = min(1.0 - exp(-acc.weight), PATCH_MOST);
    let rgb = painted(srgb(acc.haze / acc.weight * light_on(ground_at(at, false).slope)));
    out = vec4f(rgb * a, a) + out * (1.0 - a);
  }
  if (acc.a > 0.0) {
    let rgb = painted(srgb(acc.rgb / acc.a));
    out = vec4f(rgb * acc.a, acc.a) + out * (1.0 - acc.a);
  }
  return out * herds.map.w;
}
