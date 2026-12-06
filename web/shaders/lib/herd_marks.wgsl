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
const WINDOW = 5;
// The texels a slot takes in the table, each four numbers (web/src/herds.ts `slotTable`): its members before and after the
// gap (whole) and the share of them young before and after; the body length of an adult and of a young member, m, the
// members a herd holds, and the proportions of the first animal; the animals its members are drawn as (the first, the
// second, the share drawn as the first) and the proportions of the second; the members that walked in over an edge and out
// over one, and the codes of those edges (`edge_point`); the members killed in the square, the members that hunt in it and the
// place in the list of kills of the first hunter's kill (web/src/kills.ts).
const SLOT_TEXELS = 5;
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

// The kills of the window (web/src/herds.ts `windowOf`): the walkers listed (x) and the kills (y), then the words of each kill: its
// square of the window, its prey's row in the table and its hunter's (`square | prey << 5 | hunter << 8`), the rank of the prey and of
// the hunter in the square, and 1 where the prey is young (a member of the slot's young group). The kills listed are those of the slot's hunters: a hunter of rank k in a square holds the kill at
// `Slot.kill.z` + k.
const KILLS_MOST = 256;
struct Kills { head: vec4u, items: array<vec4u, KILLS_MOST> }
@group(0) @binding(5) var<uniform> kills: Kills;

// The lengths between neighbours in a herd, and how far a member walks from its place in it, in body lengths.
const HERD_SPACING = 2.5;
const MEMBER_REACH = 0.8;
// The ground a walking animal covers in one cycle of its walk's frames, in body lengths (a walk's stride is about as long
// as the animal; Alexander 1976).
const STRIDE = 0.9;
// The seconds a resting animal keeps one choice of pose (head down, or head up), and the share of its choices that put its
// head down where its animal grazes.
const POSE_S = 11.0;
const GRAZE_SHARE = 0.7;
// A walker walks (shows its walk's frames) from this pace on (wander.wgsl `WanderWalk.pace`, 0 at a rest to 1 and more), and
// puts its head down (grazes, drinks) below this pace, in the slow steps of a grazer.
const WALKS_FROM = 0.35;
const DOWN_BELOW = 0.25;
// An animal drinks when liquid lies this far ahead of it, in its lengths (its head reaches there), and a drinker drinks in
// this share of its choices of pose.
const DRINK_AHEAD = 0.7;
const DRINK_SHARE = 0.8;
// An animal that does not walk faces one way for this many seconds (least and most), then turns slowly over `TURN_S` to
// another way within `TURN_MOST` radians either side of its first, by its own draws.
const HOLD_S = vec2f(60.0, 180.0);
const TURN_S = 4.0;
const TURN_MOST = 0.9;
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
// A member that walks over a cell's edge in the gap starts this far into it (least, most, as a share of the gap) and walks
// for this long (least, most); the first and last `WALK_EASE` of its time it speeds up and slows down, between them it walks
// at one pace.
const WALK_FROM = vec2f(0.02, 0.52);
const WALK_FOR = vec2f(0.3, 0.46);
const WALK_EASE = 0.2;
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

// The site cell that hosts herd `place` (the inverse of `herd_at`: the stride is odd, so it has an inverse in the integers
// modulo a power of two, found by Newton's steps, each doubling the bits it is right in).
fn site_of(place: HerdPlace) -> vec2i {
  let m = i32(herds.map.y);
  let h = lowbias(place.sq, 51);
  let stride = (h & 2047u) * 2u + 1u;
  let start = (h >> 11u) & 4095u;
  var inverse = stride;
  for (var k = 0; k < 5; k++) { inverse *= 2u - stride * inverse; }
  let g = u32(place.slot * (m * m / SLOTS) + place.rank);
  let at = i32((inverse * (g - start)) & u32(m * m - 1));
  return place.sq * m + vec2i(at % m, at / m);
}

struct Slot { counts: vec4f, sizes: vec4f, pick: vec4f, shapes: vec2f, walk: vec4f, kill: vec4f }
// Slot `x` of square `sq` (none outside the window).
fn slot_of(sq: vec2i, x: i32) -> Slot {
  let w = sq - herds.window.xy;
  if (any(w < vec2i(0)) || any(w >= vec2i(WINDOW))) { return Slot(vec4f(0.0), vec4f(0.0), vec4f(-1.0, -1.0, 1.0, 0.0), vec2f(1.0), vec4f(0.0), vec4f(0.0)); }
  let at = ((w.y * WINDOW + w.x) * SLOTS + x) * SLOT_TEXELS;
  let a = herds.slots[at];
  let b = herds.slots[at + 1];
  let c = herds.slots[at + 2];
  return Slot(a, vec4f(b.xyz, 0.0), c, vec2f(b.w, c.w), herds.slots[at + 3], herds.slots[at + 4]);
}

// What the gap holds of member `rank`'s walk over a cell's edge: `kind` 0 none, 1 it walks in (one of the first that are
// born), 2 it walks out (one of the first to die); the shares of the gap its walk starts and ends at; the edge's code. The
// walk's own moments are its rank's draws.
struct Walk { kind: i32, start: f32, end: f32, edge: f32 }
fn walk_of(s: Slot, rank: i32, seed: vec2i) -> Walk {
  var w = Walk(0, 0.0, 0.0, 0.0);
  let was = i32(floor(s.counts.x));
  let is = i32(floor(s.counts.y));
  if (rank >= was && rank < was + i32(s.walk.x)) {
    w = Walk(1, 0.0, 0.0, s.walk.z);
  } else if (rank >= is && rank < min(is + i32(s.walk.y), was)) {
    w = Walk(2, 0.0, 0.0, s.walk.w);
  }
  w.start = mix(WALK_FROM.x, WALK_FROM.y, unit(seed, 16));
  w.end = w.start + mix(WALK_FOR.x, WALK_FOR.y, unit(seed, 17));
  return w;
}

// Whether the member whose walk is `w` is on its way at share `share` of the gap: it stands before and after.
fn walking_now(w: Walk, share: f32) -> bool { return w.kind != 0 && share > w.start && share < w.end; }

// A kill's scene, in shares of the gap, each time seeded by the prey's seed (`kill_times`): it starts this far into the gap (least,
// most) when the hunter walks in from where it stands near the prey; the hunter walks to the prey for this long; the prey runs
// for this long. The hunter then stays at the kill until the gap ends. The longest of them from the latest start is under the whole gap.
const KILL_START = vec2f(0.02, 0.18);
const KILL_APPROACH = vec2f(0.14, 0.22);
const KILL_RUN = vec2f(0.05, 0.08);
// The moments of a kill: the hunter starts to walk in, the prey starts to run, the prey is taken.
struct KillTimes { start: f32, run: f32, taken: f32 }
fn kill_times(seed: vec2i) -> KillTimes {
  var t: KillTimes;
  t.start = mix(KILL_START.x, KILL_START.y, unit(seed, 51));
  t.run = t.start + mix(KILL_APPROACH.x, KILL_APPROACH.y, unit(seed, 52));
  t.taken = t.run + mix(KILL_RUN.x, KILL_RUN.y, unit(seed, 53));
  return t;
}

// Whether member `rank` of slot `s` is a prey that is killed in the gap (the ranks that vanish after those that walk away, web/src/herds.ts),
// and the kill the hunter of rank `rank` holds (-1: it hunts none).
fn prey_killed(s: Slot, rank: i32) -> bool {
  let first = i32(floor(s.counts.y)) + i32(s.walk.y);
  return rank >= first && rank < first + i32(s.kill.x);
}
// Whether the prey that is killed at rank `rank` is young (the first `Slot.kill.w` of the killed are, web/src/kills.ts): it is drawn at a
// young member's length from the start, as the scene of its kill draws it.
fn prey_young(s: Slot, rank: i32) -> bool { return rank < i32(floor(s.counts.y)) + i32(s.walk.y) + i32(s.kill.w); }
fn hunter_kill(s: Slot, rank: i32) -> i32 { return select(-1, i32(s.kill.z) + rank, rank < i32(s.kill.y)); }


// How far along its way a walker is at share `u` of its walk (x, 0..1) and how fast it goes (y, 1 at its steady pace): it
// speeds up over the first `WALK_EASE` of its time, walks at one pace, and slows down over the last.
fn walk_along(u: f32) -> vec2f {
  let r = WALK_EASE;
  var x = 0.5 * r + (u - r);
  if (u < r) { x = 0.5 * u * u / r; }
  if (u > 1.0 - r) { x = (1.0 - r) - 0.5 * (1.0 - u) * (1.0 - u) / r; }
  return vec2f(x / (1.0 - r), min(min(u / r, (1.0 - u) / r), 1.0));
}

// The point of the cell's edge `code` (web/src/herds.ts `edgeCode`: the side, west, north, east or south, then four times
// its place in squares) that is nearest the point `at`, m from the corner of the site cell `c`, in the same frame.
fn edge_point(code: f32, at: vec2f, c: vec2i) -> vec2f {
  let side = i32(code) & 3;
  let place = i32(code) >> 2u;
  let column = side % 2 == 0;
  let off = f32(place * i32(herds.map.y) - select(c.y, c.x, column)) * (herds.map.x / herds.map.y);
  return select(vec2f(at.x, off), vec2f(off, at.y), column);
}

// How much of member `rank` of a slot that held `before` members and holds `after` stands at share `share` of the
// gap: one that is in both stays; one in only one is born or dies at a moment of its own, over `BIRTH_SPAN`; one that
// walks over an edge is there where it does not walk (after its walk in, before its walk out).
fn member_alive(before: f32, after: f32, rank: i32, share: f32, seed: vec2i, walk: Walk) -> f32 {
  if (walk.kind == 1) { return select(0.0, 1.0, share >= walk.end); }
  if (walk.kind == 2) { return select(0.0, 1.0, share <= walk.start); }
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

// A herd as the draw holds it: its slot, its members' ranks (`first`, `count`; none where `count` is 0), the draws that tell
// its place and its members, and what its members share: the body length of an adult and of a young one, the spread of
// the herd about its home, and the share of its members young at this moment.
struct Herd { s: Slot, first: i32, count: i32, seed: vec2i, sm: i32, adult: f32, young: f32, spread: f32, radius: f32, young_share: f32 }
fn herd_of(place: HerdPlace) -> Herd {
  var h: Herd;
  h.count = 0;
  if (place.sq.x < 0 || place.sq.y < 0 || place.sq.x >= herds.whole.z || place.sq.y >= herds.whole.w) { return h; }
  h.s = slot_of(place.sq, place.slot);
  let most = floor(max(h.s.counts.x, h.s.counts.y));
  let size = h.s.sizes.z;
  if (most < 1.0 || f32(place.rank) * size >= most) { return h; }
  h.first = place.rank * i32(size);
  h.count = min(i32(size), i32(most) - h.first);
  h.seed = vec2i(i32(lowbias(place.sq, 60 + place.slot) & 0x7fffffffu), place.rank);
  h.sm = i32(lowbias(place.sq, 70 + place.slot) & 0x7fffffffu);
  h.adult = h.s.sizes.x;
  h.young = h.s.sizes.y;
  h.spread = HERD_SPACING * h.adult * 0.5641896;
  h.radius = min(h.spread * sqrt(f32(h.count)), HERD_RADIUS_MOST * herds.map.x / herds.map.y);
  h.young_share = mix(h.s.counts.z, h.s.counts.w, herds.time.x);
  return h;
}

// Where in its site cell (m from its corner) a herd's home is at its `k`th try: the first near the cell's middle.
fn home_try(seed: vec2i, k: i32) -> vec2f {
  let sp = herds.map.x / herds.map.y;
  if (k == 0) { return (vec2f(0.5) + (vec2f(unit(seed, 1), unit(seed, 2)) - 0.5) * 2.0 * SITE_JITTER) * sp; }
  return vec2f(unit(seed, 20 + k), unit(seed, 30 + k)) * sp;
}

// A herd's home in its site cell `c`, m from the cell's corner (x, y), and how dry it is (z): the first of its tries that
// is dry ground; a herd with no dry home is not there.
fn herd_home(c: vec2i, seed: vec2i) -> vec3f {
  let corner = vec2f(c) * (herds.map.x / herds.map.y);
  var home = home_try(seed, 0);
  var dry = dry_of(tile_at(corner + home));
  for (var k = 1; k < HOME_TRIES && dry <= 0.0; k++) {
    home = home_try(seed, k);
    dry = dry_of(tile_at(corner + home));
  }
  return vec3f(home, dry);
}

// Member `j` of herd `h`, drawn `alive` grown (0..1, a birth's size): its draws, the animal it is (`ent`, none: -1) and its
// length, where it stands in its herd (m from the herd's centre) and whether its animal walks (one with no walk baked
// stands where it is).
struct Member { seed: vec2i, ent: i32, len: f32, own: vec2f, walker: bool }
fn member_of(h: Herd, j: i32, alive: f32, young: bool) -> Member {
  let seed_m = vec2i(h.sm, h.first + j);
  // Its animal, of the kind's two (`pickOf`), and how young it is: it grows up as the share of young falls below its own draw.
  let first_of = unit(seed_m, 11) < h.s.pick.z;
  let ent = i32(select(h.s.pick.y, h.s.pick.x, first_of));
  var m = Member(seed_m, -1, 0.0, vec2f(0.0), false);
  if (ent < 0 || ent >= ANIMALS_N) { return m; }
  let grown = 1.0 - smoothstep(h.young_share - MATURE_SPAN, h.young_share + MATURE_SPAN, MATURE_SPAN + (1.0 - MATURE_SPAN) * unit(seed_m, 7));
  let youth = select(grown, 1.0, young);
  let angle = 2.399963 * f32(j) + WANDER_TAU * unit(h.seed, 3);
  m.ent = ent;
  m.len = mix(h.adult, h.young, youth) * select(h.s.shapes.y, h.s.shapes.x, first_of) * mix(BORN_SIZE, 1.0, alive);
  m.own = h.spread * sqrt(f32(j) + 0.5) * vec2f(cos(angle), sin(angle)) + (vec2f(unit(seed_m, 5), unit(seed_m, 6)) - 0.5) * 0.5 * h.spread;
  m.walker = animal_walk(ent) > 0;
  return m;
}

// The walk of member `m` about its place, at the page's real time.
fn member_walk(m: Member) -> WanderWalk { return wander_walk(m.seed, herds.time.z, MEMBER_REACH * m.len, STRIDE * m.len); }

// How a member goes: its pace (0 at a rest, 1 and more), the strides it has taken (cycles) and the unit vector it heads along.
struct Gait { pace: f32, steps: f32, heading: vec2f }
fn gait_of(walk: WanderWalk) -> Gait { return Gait(walk.pace, walk.steps, walk.heading); }

// The way a member that does not walk faces at `seconds`: it holds one way, then turns slowly to another not far from the
// first (`HOLD_S`, `TURN_S`, `TURN_MOST`), so it stands about as an animal does, never swinging to and fro.
fn calm_heading(seed: vec2i, seconds: f32) -> vec2f {
  let hold = mix(HOLD_S.x, HOLD_S.y, unit(seed, 13));
  let clock = seconds / hold + unit(seed, 14);
  let k = i32(floor(clock));
  let first = WANDER_TAU * unit(seed, 15);
  let before = first + TURN_MOST * (2.0 * unit(vec2i(seed.x, seed.y + 977 * (k - 1)), 15) - 1.0);
  let now = first + TURN_MOST * (2.0 * unit(vec2i(seed.x, seed.y + 977 * k), 15) - 1.0);
  let turn = mix(before, now, smoothstep(0.0, TURN_S, fract(clock) * hold));
  return vec2f(sin(turn), -cos(turn));
}

// The pose of animal `ent` on its walk at `steps` strides: the frame of its walk the strides are at.
fn walk_pose(ent: i32, steps: f32) -> i32 { return animal_walk0(ent) + i32(floor(fract(steps) * f32(animal_walk(ent)))) % animal_walk(ent); }

// The pose of member `m` that is not on its way, at `at` (m, in the frame of `tile_at`) facing `heading`, moving at `pace`: where
// liquid lies ahead of it and its animal puts its head down, it drinks; else it grazes (head down) or stands (head up) by its own
// draws in each `POSE_S`.
fn rest_pose(m: Member, pace: f32, at: vec2f, heading: vec2f) -> i32 {
  let down = animal_down(m.ent);
  if (down < 0 || pace >= DOWN_BELOW) { return 0; }
  let draw = unit(vec2i(m.seed.x, m.seed.y + 131 * i32(floor(herds.time.z / POSE_S + unit(m.seed, 12)))), 19);
  let drinks = draw < DRINK_SHARE && dry_of(tile_at(at + heading * DRINK_AHEAD * m.len)) < 0.5;
  return select(0, down, drinks || (animal_grazes(m.ent) && draw < GRAZE_SHARE));
}

// The cell of member `m` standing at `at` (m, in the frame of `tile_at`) as it goes by `gait`: a walker on its way shows its walk as
// its pace says and heads where it goes; any other rests (`rest_pose`), a walker facing where it goes, one that does not walk facing
// as it holds (`calm_heading`).
fn member_cell(m: Member, gait: Gait, at: vec2f) -> Cell {
  if (m.walker && gait.pace >= WALKS_FROM) { return cell_of(m.ent, walk_pose(m.ent, gait.steps), gait.heading); }
  let heading = select(calm_heading(m.seed, herds.time.z), gait.heading, m.walker);
  return cell_of(m.ent, rest_pose(m, select(0.0, gait.pace, m.walker), at, heading), heading);
}

// The animal a member of the herd is, in the pixel's light: it stands in the ground's light there, not in liquid.
fn member_hit(foot_y: f32, seen: AnimalSeen, ground: Tiled, alive: f32, single: f32) -> AnimalHit {
  let wet = dry_of(ground) * alive * single * herds.map.w;
  return AnimalHit(foot_y, seen.rgb, seen.a * wet, seen.shade * wet, light_on(ground.slope));
}

// The herd `place` hosts, whose site cell `c` lies `d` cells from the pixel's, seen at the pixel `loc` m from its site cell's
// corner (`p` its place down the draw), `e` m a pixel.
fn herd_seen(place: HerdPlace, c: vec2i, d: vec2i, loc: vec2f, p: vec2f, e: f32) {
  let h = herd_of(place);
  if (h.count < 1) { return; }
  let sp = herds.map.x / herds.map.y;
  let single = on_its_own(h.adult, e);
  if (single <= 0.0) { return; }
  // The herd's place: its home in its site cell, and the drift about it.
  if (length(loc - (vec2f(d) * sp + home_try(h.seed, 0))) > h.radius + (BODY_REACH + SHADOW_REACH) * h.adult + SITE_DRIFT * sp) { return; }
  let home = herd_home(c, h.seed);
  if (home.z <= 0.0) { return; }
  let centre = vec2f(d) * sp + home.xy + wander_drift(h.seed, herds.time.y) * SITE_DRIFT * sp;
  if (length(loc - centre) > h.radius + (BODY_REACH + SHADOW_REACH) * h.adult) { return; }
  for (var j = 0; j < MEMBERS_MOST; j++) {
    if (j >= h.count) { break; }
    let rank = h.first + j;
    let walk = walk_of(h.s, rank, vec2i(h.sm, rank));
    // (A member on its way over an edge, and a hunter and a prey in the scene of a kill, are drawn by lib/walkers.wgsl.)
    if (walking_now(walk, herds.time.x)) { continue; }
    let hunt = hunter_kill(h.s, rank);
    if (hunt >= 0 && hunt < i32(kills.head.y)) { continue; }
    var alive = member_alive(h.s.counts.x, h.s.counts.y, rank, herds.time.x, vec2i(h.sm, rank), walk);
    if (prey_killed(h.s, rank)) { alive = select(0.0, 1.0, herds.time.x <= kill_times(vec2i(h.sm, rank)).run); }
    if (alive <= 0.0) { continue; }
    let m = member_of(h, j, alive, prey_killed(h.s, rank) && prey_young(h.s, rank));
    if (m.ent < 0) { continue; }
    let wander = member_walk(m);
    let at = centre + m.own + select(vec2f(0.0), wander.at, m.walker);
    let q = loc - at;
    if (dot(q, q) > SHADOW_REACH * SHADOW_REACH * m.len * m.len) { continue; }
    let on = vec2f(c - d) * sp + at;
    let seen = animal_seen(q, m.len, e, m.ent, member_cell(m, gait_of(wander), on));
    if (seen.a <= 0.0 && seen.shade <= 0.0) { continue; }
    hit_keep(member_hit(p.y - q.y, seen, tile_at(on), alive, single));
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
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      herd_seen(herd_at(c0 + vec2i(i, j)), c0 + vec2i(i, j), vec2i(i, j), loc, p, e);
    }
  }
}

// The animals of `hits` laid over the pixel `px` of the target (`p` its place down the draw), premultiplied, from the north in
// the order their feet lie, each hidden by the trees in front of it (lib/trees_read.wgsl).
fn hits_over(p: vec2f, px: vec2f) -> vec4f {
  let trees = trees_at(px);
  var dst = vec4f(0.0);
  var shade = trees.shade;
  for (var k = 0; k < hits_n; k++) {
    let hit = hits[k];
    let seen = 1.0 - trees_hide(trees, hit.foot_y - p.y);
    shadow(&dst, &shade, hit.shade * seen);
    if (hit.a > 0.0) { over(&dst, hit.rgb * hit.lit, hit.a * seen); }
  }
  if (dst.a <= 0.0) { return vec4f(0.0); }
  let a = dst.a * mix(trees_read.look.x, 1.0, trees.cover);
  return vec4f(painted(srgb(dst.rgb / dst.a)), 1.0) * a;
}
