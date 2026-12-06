// The animals of the live map's takers (web/src/creatures.ts), drawn over the slow picture by the live layer (members.wgsl):
// each a sprite of a real animal (web/src/animal-form.ts picks which, from the kind's genes; web/textures/bake/animals.cjs
// makes them with the plants' camera and light: the animal as the map sees it, from the south and above, in the heading it
// goes, standing, grazing and walking in a cycle of frames), standing on its foot as a plant does, in the shadow it casts as
// a plant's (models.wgsl `cast_of`). Far away they are not drawn at all: an animal shows from `ONE_BY_ONE_PX` pixels long.
// Each square holds up to `SLOTS` kinds of takers, each a slot of members (web/src/herds.ts). A slot's members are kept in
// herds of a fixed size (one rank after another fills a herd, so a population that grows or shrinks leaves the others where
// they are), each herd with its home at its own site, a place on a lattice of sites `sites` to a square's side (a pure
// function of the square, the slot and the herd: a lattice walked by a stride, so its homes spread evenly and never share a
// site). From its home a herd goes its way over its home range (lib/herd_way.wgsl `way_at`): the ground it uses shifts with
// the world's time, and on the page's real time it walks to new ground, grazes on and rests, at real speeds. Its members
// follow it, the farther back in the herd the later on its way, each about its own place in the herd, and a member whose
// animal has a walk baked also walks about that place (`wander_walk`); each faces where it goes and takes steps as far as it
// goes (`Gait`: what a member does, for the pose drawn). A member is born or dies at its own moment between two frames
// (`member_alive`), as the share of the gap says, and a young member grows to an adult's length as the share of young
// falls. Points are in metres, from the corner of the site cell the draw's corner lies in, so a place far from the map's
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

// The herds the draw lists at most (web/src/herds.ts `HERDS_LISTED`).
const HERDS_LISTED = 1536;
// The page's real clock the herds' ways run on and what each slot's ways are made of (web/src/creatures.ts), then the herds
// in view the draw lists, one instance for each of their members.
struct Roams {
  // The real clock: its day, counted whole, and the seconds into it (x, y).
  clock: vec4f,
  // The herds listed (x) and their members (y).
  head: vec4u,
  // Each slot of the window's squares, in the order of `Herds.slots`: the radius of its home range, m, the walking speed of
  // an adult, m/s, and the day range of a mammal of its mass, m (lib/herd_way.wgsl `way_at`).
  slots: array<vec4f, WINDOW * WINDOW * SLOTS>,
  // The herds listed, from the north (their middles at this moment), four to a vector: each its square of the window, slot
  // and rank (`square | slot << 5 | rank << 8`), and the first instance of its members.
  refs: array<vec4u, HERDS_LISTED / 4>,
  starts: array<vec4u, HERDS_LISTED / 4>,
}
@group(0) @binding(6) var<uniform> roams: Roams;

// The numbers of the ways of slot `x` of square `sq` (`Roams.slots`): its range's radius, m, its walking speed, m/s, and
// its day range, m (none outside the window).
fn roam_of(sq: vec2i, x: i32) -> vec3f {
  let w = sq - herds.window.xy;
  if (any(w < vec2i(0)) || any(w >= vec2i(WINDOW))) { return vec3f(0.0); }
  return roams.slots[(w.y * WINDOW + w.x) * SLOTS + x].xyz;
}

// The lengths between neighbours in a herd, how far a member walks from its place in it, and how far behind its herd's way
// each member after the first goes, in body lengths (a herd on the move strings out).
const HERD_SPACING = 2.5;
const MEMBER_REACH = 0.8;
const FOLLOW_LENGTHS = 1.0;
// The ground a walking animal covers in one cycle of its walk's frames, in body lengths (a walk's stride is about as long
// as the animal; Alexander 1976).
const STRIDE = 0.9;
// The seconds a grazing animal keeps one pose (grazing, or standing with its head up), and the share of the time it grazes.
const POSE_S = 11.0;
const GRAZE_SHARE = 0.7;
// An animal shows its walk's frames from this speed on, body lengths a second (slower, it stands or grazes, stepping as
// its strides say).
const WALK_SHOWN = 0.03;
// The way it faces is where it goes, drawn to the way its herd faces by this speed, body lengths a second: so at a rest it
// keeps facing along its herd's way, and nothing spins as a slow walk turns.
const FACING_PULL = 0.05;
// An animal's home is tried this many times in its site cell, and a herd's with no dry home is not there.
const HOME_TRIES = 3;
// A herd's home lies this far from its site cell's middle at most, in site cells.
const SITE_JITTER = 0.15;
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

// A herd: its square, its slot and its rank among the slot's herds.
struct HerdPlace { sq: vec2i, slot: i32, rank: i32 }

// The site cell that hosts herd `place`'s home: of each square the sites are walked by a stride and a start of the square's
// own, the first `sites² / SLOTS` of the walk to the first slot, each rank at a site of its own, so this is the walk turned
// back (the stride is odd, so it has an inverse in the integers modulo a power of two, found by Newton's steps, each
// doubling the bits it is right in; web/src/herd-places.ts `siteOf`).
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

// An animal over a pixel: its foot's place down the draw, m, its colour (linear light, before the ground's light) and
// cover, how deep its shadow lies on the ground (0..1), and the ground's light on it.
struct AnimalHit { foot_y: f32, rgb: vec3f, a: f32, shade: f32, lit: vec3f }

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
// the herd about its middle, and the share of its members young at this moment.
struct Herd { s: Slot, first: i32, count: i32, seed: vec2i, sm: i32, adult: f32, young: f32, spread: f32, young_share: f32 }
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
// length, where it stands in its herd (m from the herd's middle) and whether its animal walks (one with no walk baked
// does not walk about its place: it goes with its herd).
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

// What a member does and how it goes, the signal the pose drawn follows (`member_cell`): how fast it goes over the ground,
// m/s, and that over its kind's walking speed (`pace`, 1 at its walk); the strides it has taken (cycles); the unit vector it
// faces (east, south); and what its herd does, one of them 1: walks to new ground (`travel`), grazes (`graze`) or rests
// (`rest`). No member seeks water yet.
struct Gait { speed: f32, pace: f32, steps: f32, heading: vec2f, travel: f32, graze: f32, rest: f32 }

// Where member `m` (the `j`th) of herd `h` at `place` stands now, m down the draw: with its walk about its place (`foot`) and
// without it (`base`), and how it goes (`gait`); `ok` where it stands at all (its herd has a dry home).
struct Stand { ok: bool, foot: vec2f, base: vec2f, gait: Gait }
fn member_stands(place: HerdPlace, h: Herd, m: Member, j: i32) -> Stand {
  var st: Stand;
  let c = site_of(place);
  let home = herd_home(c, h.seed);
  st.ok = home.z > 0.0;
  let sites = i32(herds.map.y);
  let sp = herds.map.x / herds.map.y;
  let roam = roam_of(place.sq, place.slot);
  // It goes its herd's way the later the farther back in the herd it is.
  let behind = FOLLOW_LENGTHS * h.adult * f32(j) / max(roam.y, 1e-3);
  let way = way_at(h.seed, vec2f(c - place.sq * sites) * sp + home.xy, herds.map.x, roam.x, roam.y, roam.z, herds.time.y, roams.clock.x, roams.clock.y - behind);
  let wander = member_walk(m);
  st.base = vec2f(place.sq * sites - herds.whole.xy) * sp - herds.corner.xy + way.at + m.own;
  st.foot = st.base + select(vec2f(0.0), wander.at, m.walker);
  let vel = way.vel + select(vec2f(0.0), wander.heading * wander.speed, m.walker);
  let speed = length(vel);
  let steps = way.along / (STRIDE * m.len) + select(0.0, wander.steps, m.walker);
  st.gait = Gait(speed, speed / max(roam.y, 1e-3), steps, normalize(vel + FACING_PULL * m.len * way.facing), way.travel, way.graze, way.rest);
  return st;
}

// The cell of member `m` as it goes by `gait`: a walker shows its walk's frames as fast as it goes; else, while its herd
// grazes, it grazes (where its animal has the pose) or looks up, by turns of its own; else it stands. It faces where it goes.
fn member_cell(m: Member, gait: Gait) -> Cell {
  let grazing = gait.graze > 0.5 && animal_graze(m.ent) && fract(herds.time.z / POSE_S + unit(m.seed, 12)) < GRAZE_SHARE;
  var pose = select(0, 1, grazing);
  if (m.walker && gait.speed >= WALK_SHOWN * m.len) {
    pose = select(1, 2, animal_graze(m.ent)) + i32(floor(fract(gait.steps) * f32(animal_walk(m.ent)))) % animal_walk(m.ent);
  }
  return cell_of(m.ent, pose, gait.heading);
}

// The animal `hit` laid over the pixel `px` of the target (`p` its place down the draw), premultiplied, hidden by the trees in
// front of it (lib/trees_read.wgsl), its shadow merged with theirs.
fn hit_over(hit: AnimalHit, p: vec2f, px: vec2f) -> vec4f {
  let trees = trees_at(px);
  var dst = vec4f(0.0);
  var shade = trees.shade;
  let seen = 1.0 - trees_hide(trees, hit.foot_y - p.y);
  shadow(&dst, &shade, hit.shade * seen);
  if (hit.a > 0.0) { over(&dst, hit.rgb * hit.lit, hit.a * seen); }
  if (dst.a <= 0.0) { return vec4f(0.0); }
  let a = dst.a * mix(trees_read.look.x, 1.0, trees.cover);
  return vec4f(painted(srgb(dst.rgb / dst.a)), 1.0) * a;
}
