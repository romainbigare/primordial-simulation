// The animals of the live map's takers (web/src/creatures.ts), drawn among the plants' marks (cover.wgsl): each a sprite
// of a real animal (web/src/animal-form.ts picks which, from the kind's genes; web/textures/bake/animals.cjs makes them
// with the plants' camera and light: the animal as the map sees it, from the south and above, in the heading it goes, standing,
// grazing and walking in a cycle of frames), standing on its foot as a plant does, in the shadow it casts as a plant's
// (models.wgsl `cast_of`). Far away they are not drawn at all: an animal shows from `ONE_BY_ONE_PX` pixels long. Each square
// holds up to `SLOTS` kinds of takers, each a slot of members (web/src/herds.ts). A slot's members are kept in herds of a
// fixed size (one rank after another fills a herd, so a population that grows or shrinks leaves the others where they
// are), each herd at its own site, a place on a lattice of sites `sites` to a square's side (a pure function of the
// square, the slot and the herd: a lattice walked by a stride, so its herds spread evenly and never share a site). A herd
// drifts about its site with the world's time (lib/wander.wgsl `wander_drift`); each of its members walks about its own
// place in it with the page's real time (`wander_walk`), faces where it goes and takes steps as far as it moves; one with
// no walk baked stands where it is and turns slowly. A member is born or dies at its own moment between two frames
// (`member_alive`), as the share of the gap says, and a young member grows to an adult's length as the share of young
// falls. Points are in metres, from the corner of the site cell that holds the pixel, so a place far from the map's
// corner keeps its fine detail.

const SLOTS = 8;
// The squares across and down the window of squares whose takers the draw holds (web/src/creatures.ts `WINDOW`): the
// uniforms of a draw hold no more (a view of more squares draws none).
const WINDOW = 6;
// The texels a slot takes in the table, each four numbers (web/src/herds.ts `slotTable`): its members before and after the
// gap (whole) and the share of them young before and after; the body length of an adult and of a young member, m, the
// members a herd holds, and the proportions of the first animal; the animals its members are drawn as (the first, the
// second, the share drawn as the first) and the proportions of the second.
const SLOT_TEXELS = 3;
const SLOT_VEC4S = WINDOW * WINDOW * SLOTS * SLOT_TEXELS;
struct Herds {
  // The metres into its site cell the draw's corner lies (x, y), the metres a pixel of the target takes (z) and the
  // metres a pixel of the screen takes (w), which the detail drawn is chosen by.
  corner: vec4f,
  // The site cell that holds the draw's corner (x, y), and the squares across and down the map (z, w).
  whole: vec4i,
  // The metres a square takes, the sites on a square's side (a power of two), how many times as steep the map reads the
  // tiles' slope, and how strongly the animals cover the map.
  map: vec4f,
  // The share of the gap between two frames that has passed, the world's time, years, and the page's real time, s; and
  // 1 where the animals' sprites are loaded and some stand in view, else 0.
  time: vec4f,
  // The first column and row of the window of squares (x, y).
  window: vec4i,
  // The takers of the window's squares, a square after another row by row, in each its slots, in each its texels.
  slots: array<vec4f, SLOT_VEC4S>,
}
@group(0) @binding(3) var<uniform> herds: Herds;

// The lengths between neighbours in a herd, and how far a member walks from its place in it, in body lengths.
const HERD_SPACING = 2.5;
const MEMBER_REACH = 0.8;
// The ground a walking animal covers in one cycle of its walk's frames, in body lengths (a walk's stride is about as long
// as the animal; Alexander 1976).
const STRIDE = 0.9;
// The seconds a resting animal keeps one pose (grazing, or standing with its head up), and the share of the time it grazes.
const POSE_S = 11.0;
const GRAZE_SHARE = 0.7;
// A walker walks (shows its walk's frames) from this pace on (wander.wgsl `WanderWalk.pace`, 0 at a rest to 1 and more).
const WALKS_FROM = 0.35;
// An animal that does not walk turns about its place by up to this many radians either way, in this many seconds
// (least and most) for a whole turn, by its own draw.
const TURN_MOST = 1.6;
const TURN_S = vec2f(40.0, 90.0);
// An animal's home is tried this many times in its site cell, and a herd's with no dry home is not there.
const HOME_TRIES = 3;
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
// The share of its length an animal is as it is born.
const BORN_SIZE = 0.55;
// An animal hides in liquid this deep, m, from the first and wholly from the second.
const HIDDEN_M = vec2f(0.02, 0.12);
// How far an animal's sprite reaches from its foot, in lengths of its body (its cell's half side at most, and its cell's
// foot over its top), and how far its shadow's tip, at most, from its foot.
const BODY_REACH = 1.2;
const SHADOW_REACH = 2.4;
// The share of an animal's height its shadow is cast from, as a plant's is cast from `STAND` of its height (plant.wgsl).
const ANIMAL_STAND = STAND;
// An animal's shadow blurs over this much of its cell at its foot to this much at its tip, at least a pixel (models.wgsl
// `SHADOW_BLUR`, `SHADOW_SOFT`).
const ANIMAL_SOFT = vec2f(0.03, 0.08);
// The headings baked, around the compass: eight, of which the sprites hold the first five (north, north-east, east,
// south-east, south), the rest the mirror of them.
const HEADINGS = 8;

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

struct Slot { counts: vec4f, sizes: vec4f, pick: vec4f, shapes: vec2f }
// Slot `x` of square `sq` (none outside the window).
fn slot_of(sq: vec2i, x: i32) -> Slot {
  let w = sq - herds.window.xy;
  if (any(w < vec2i(0)) || any(w >= vec2i(WINDOW))) { return Slot(vec4f(0.0), vec4f(0.0), vec4f(-1.0, -1.0, 1.0, 0.0), vec2f(1.0)); }
  let at = ((w.y * WINDOW + w.x) * SLOTS + x) * SLOT_TEXELS;
  let a = herds.slots[at];
  let b = herds.slots[at + 1];
  let c = herds.slots[at + 2];
  return Slot(a, vec4f(b.xyz, 0.0), c, vec2f(b.w, c.w));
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

// How dry the tile's ground `g` is: 1 dry, 0 under a pond's liquid an animal hides in (the ponds' level over the ground, as a
// plant's foot reads it, land.wgsl `state_on`; the rivers' and floods' are not read).
fn dry_of(g: Tiled) -> f32 {
  let depth = select(0.0, max(g.water.x - g.h, 0.0) * g.water.y, g.water.x > -NO_LIQUID_M);
  return 1.0 - ease(HIDDEN_M.x, HIDDEN_M.y, depth);
}

// The animals drawn at the pixel so far, nearest the north first (the order plants are drawn in, cover.wgsl `lattice`):
// the foot's place down the draw, m, the animal's colour (linear light, before the ground's light) and cover, and how deep
// its shadow lies on the ground (0..1).
struct AnimalHit { foot_y: f32, rgb: vec3f, a: f32, shade: f32, lit: vec3f }
const HITS_MOST = 4;
var<private> hits: array<AnimalHit, HITS_MOST>;
var<private> hits_n: i32 = 0;
var<private> hits_laid: i32 = 0;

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

// The light the sun and sky give ground of slope `slope`, as the map's plants take it (style.wgsl `relief_tint`).
fn light_on(slope: vec2f) -> vec3f { return relief_tint(vec3f(1.0), relief_light(hill_shade(slope, EXAGGERATE * herds.map.z))); }

// The cell of animal `ent` that shows its pose `pose` (0 standing, 1 grazing where it grazes, then the frames of its walk)
// heading along `h` (east, south), and whether it is mirrored: the sprites hold the headings from the north through the east
// to the south, the others are those turned the other way about.
struct Cell { k: i32, mirror: bool }
fn cell_of(ent: i32, pose: i32, h: vec2f) -> Cell {
  var s = i32(round(atan2(h.x, -h.y) * f32(HEADINGS) / WANDER_TAU));
  if (s < 0) { s += HEADINGS; }
  let mirror = s > HEADINGS / 2;
  return Cell(pose * ANIMAL_HEADINGS + select(s, HEADINGS - s, mirror), mirror);
}

// The texel of cell `k` of animal `ent` at `uv` (0..1 across it, y down), at `g` of the cell a pixel: its colour (linear, straight)
// and cover. A layer holds the animal's cells `grid` by `grid` (its cells follow each other from its first cell, layer after
// layer): a texel's coarse reads never reach another cell (its cover fades out at half a pixel of the cell's edge).
fn animal_texel(ent: i32, k: i32, uv: vec2f, g: f32) -> vec4f {
  let grid = animal_grid(ent);
  let at = animal_cell0(ent) + k;
  let c = at % (grid * grid);
  let quarter = vec2f(f32(c % grid), f32(c / grid));
  let step = 1.0 / f32(grid);
  let t = textureSampleGrad(detail_tex, detail_sampler, (quarter + uv) * step, ANIMALS_FROM + animal_layer0(ent) + at / (grid * grid), vec2f(step * g, 0.0), vec2f(0.0, step * g));
  let inside = vec4f(uv, 1.0 - uv) / max(0.5 * g, 1e-6);
  return vec4f(exposed(t.rgb), t.a * smoothstep(0.0, 1.0, min(min(inside.x, inside.y), min(inside.z, inside.w))));
}

// The animal `ent` drawn `len` m long, in cell `cell`, seen at `q` m east and south of its foot, `e` m a pixel: its colour
// and cover, and the depth of its shadow there. Its cell stands on its foot as a plant's sprite does, the map's angled
// view (water.wgsl `MAP_VIEW`); its shadow is the cell's cover cast on the ground away from the sun as a plant's is
// (models.wgsl `cast_of`, `cast_uv`), from `ANIMAL_STAND` of the animal's height.
struct AnimalSeen { rgb: vec3f, a: f32, shade: f32 }
fn animal_seen(q: vec2f, len: f32, e: f32, ent: i32, cell: Cell) -> AnimalSeen {
  let scale = len / animal_len(ent);
  let side = animal_side(ent) * scale;
  let foot = animal_foot(ent);
  let g = e / side;
  var seen = AnimalSeen(vec3f(0.0), 0.0, 0.0);
  let flip = select(1.0, -1.0, cell.mirror);
  let uv = vec2f(flip * q.x / side + 0.5, foot + q.y / side);
  if (all(uv > vec2f(0.0)) && all(uv < vec2f(1.0))) {
    let t = animal_texel(ent, cell.k, uv, g);
    seen.rgb = t.rgb;
    seen.a = t.a;
  }
  // Its shadow: the cover of the cell at the height its ground point stands at, laid along the sun's way.
  let high = animal_high(ent) * scale;
  let c = cast_of(ANIMAL_STAND * high, side, 0.0, SHADOW_REACH * len);
  let lay = cast_uv(c, q, 0.0);
  if (all(lay >= vec2f(0.0)) && all(lay <= vec2f(1.0))) {
    // (The cast reads the sprite's rows from its top, which the cell's foot lies below: `up` of its height from the foot.)
    let up = 1.0 - lay.y;
    let at = vec2f(flip * (lay.x - 0.5) + 0.5, foot - up * high * MAP_VIEW.y / side);
    if (all(at > vec2f(0.0)) && all(at < vec2f(1.0))) {
      let soft = max(e / side, mix(ANIMAL_SOFT.x, ANIMAL_SOFT.y, up));
      seen.shade = CROWN_SHADOW * layered_cover(animal_texel(ent, cell.k, at, soft).a, SHADOW_LAYERS.x);
    }
  }
  return seen;
}

// The herd `place` hosts, whose site cell lies `d` cells from the pixel's, seen at the pixel `loc` m from its site cell's
// corner (`at`: the pixel's place on the map, `p` its place down the draw), `e` m a pixel.
fn herd_seen(place: HerdPlace, d: vec2i, loc: vec2f, at: vec2f, p: vec2f, e: f32) {
  if (place.sq.x < 0 || place.sq.y < 0 || place.sq.x >= herds.whole.z || place.sq.y >= herds.whole.w) { return; }
  let s = slot_of(place.sq, place.slot);
  let most = floor(max(s.counts.x, s.counts.y));
  let size = s.sizes.z;
  if (most < 1.0 || f32(place.rank) * size >= most) { return; }
  let sp = herds.map.x / herds.map.y;
  let first = place.rank * i32(size);
  let count = min(i32(size), i32(most) - first);
  let seed = vec2i(i32(lowbias(place.sq, 60 + place.slot) & 0x7fffffffu), place.rank);
  let adult = s.sizes.x;
  let young = s.sizes.y;
  let spread = HERD_SPACING * adult * 0.5641896;
  let radius = min(spread * sqrt(f32(count)), HERD_RADIUS_MOST * sp);
  let single = on_its_own(adult, e);
  if (single <= 0.0) { return; }
  // The herd's place: the first of its tries in its site cell (the first near the cell's middle) that is dry ground.
  var home = (vec2f(d) + 0.5) * sp + (vec2f(unit(seed, 1), unit(seed, 2)) - 0.5) * 2.0 * SITE_JITTER * sp;
  if (length(loc - home) > radius + (BODY_REACH + SHADOW_REACH) * adult + SITE_DRIFT * sp) { return; }
  var dry = dry_of(tile_at(at - (loc - home)));
  for (var k = 1; k < HOME_TRIES && dry <= 0.0; k++) {
    home = (vec2f(d) + vec2f(unit(seed, 20 + k), unit(seed, 30 + k))) * sp;
    dry = dry_of(tile_at(at - (loc - home)));
  }
  if (dry <= 0.0) { return; }
  let centre = home + wander_drift(seed, herds.time.y) * SITE_DRIFT * sp;
  let to = loc - centre;
  if (length(to) > radius + (BODY_REACH + SHADOW_REACH) * adult) { return; }
  let sm = i32(lowbias(place.sq, 70 + place.slot) & 0x7fffffffu);
  let young_share = mix(s.counts.z, s.counts.w, herds.time.x);
  for (var j = 0; j < MEMBERS_MOST; j++) {
    if (j >= count) { break; }
    let rank = first + j;
    let seed_m = vec2i(sm, rank);
    let alive = member_alive(s.counts.x, s.counts.y, rank, herds.time.x, seed_m);
    if (alive <= 0.0) { continue; }
    // Its animal, of the kind's two (`pickOf`), and how young it is: it grows up as the share of young falls below its own draw.
    let first_of = unit(seed_m, 11) < s.pick.z;
    let ent = i32(select(s.pick.y, s.pick.x, first_of));
    if (ent < 0 || ent >= ANIMALS_N) { continue; }
    let youth = 1.0 - smoothstep(young_share - MATURE_SPAN, young_share + MATURE_SPAN, MATURE_SPAN + (1.0 - MATURE_SPAN) * unit(seed_m, 7));
    let len = mix(adult, young, youth) * select(s.shapes.y, s.shapes.x, first_of) * mix(BORN_SIZE, 1.0, alive);
    let angle = 2.399963 * f32(j) + WANDER_TAU * unit(seed, 3);
    let own = spread * sqrt(f32(j) + 0.5) * vec2f(cos(angle), sin(angle)) + (vec2f(unit(seed_m, 5), unit(seed_m, 6)) - 0.5) * 0.5 * spread;
    let walk = wander_walk(seed_m, herds.time.z, MEMBER_REACH * len, STRIDE * len);
    let walker = animal_walk(ent) > 0;
    // (An animal with no walk baked stands where it is.)
    let q = loc - (centre + own + select(vec2f(0.0), walk.at, walker));
    if (dot(q, q) > SHADOW_REACH * SHADOW_REACH * len * len) { continue; }
    // Its pose and heading: a walker walks as its pace says and heads where it goes; one that does not walk turns about
    // slowly, as its own draws say, and grazes or stands.
    let grazing = animal_graze(ent) && fract(herds.time.z / POSE_S + unit(seed_m, 12)) < GRAZE_SHARE;
    var pose = select(0, 1, grazing);
    var heading = walk.heading;
    if (walker) {
      if (walk.pace >= WALKS_FROM) { pose = select(1, 2, animal_graze(ent)) + i32(floor(fract(walk.steps) * f32(animal_walk(ent)))) % animal_walk(ent); }
    } else {
      let turn = TURN_MOST * sin(WANDER_TAU * (herds.time.z / mix(TURN_S.x, TURN_S.y, unit(seed_m, 13)) + unit(seed_m, 14))) + WANDER_TAU * unit(seed_m, 15);
      heading = vec2f(sin(turn), -cos(turn));
    }
    let seen = animal_seen(q, len, e, ent, cell_of(ent, pose, heading));
    if (seen.a <= 0.0 && seen.shade <= 0.0) { continue; }
    // It stands where it stands: not in liquid, in the ground's light there.
    let ground = tile_at(at - q);
    let wet = dry_of(ground) * alive * single * herds.map.w;
    hit_keep(AnimalHit(p.y - q.y, seen.rgb, seen.a * wet, seen.shade * wet, light_on(ground.slope)));
  }
}

// Find the animals that cover the pixel `p` m from the draw's corner (`e` m a pixel), into `hits` (none where the sprites are
// not loaded or no animal stands in view).
fn animals_decide(p: vec2f, e: f32) {
  hits_n = 0;
  hits_laid = 0;
  if (herds.time.w < 0.5) { return; }
  let sp = herds.map.x / herds.map.y;
  let into = herds.corner.xy + p;
  let cell = floor(into / sp);
  let loc = into - cell * sp;
  let c0 = herds.whole.xy + vec2i(cell);
  let at = vec2f(c0) * sp + loc;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      herd_seen(herd_at(c0 + vec2i(i, j)), vec2i(i, j), loc, at, p, e);
    }
  }
}
