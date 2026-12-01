// The dead trees fire left standing (the core's dead walls standing, `FireAt.snag`, kg/m²): marks of the plant cover's
// trees' lattice decided where no living plant stands, by the living marks' rules of the ground (mark.wgsl
// `dead_decided`), and drawn with them in one order (cover.wgsl `lattice`), so a living crown nearer the eye hides a
// dead trunk behind it. Each is a charred trunk broken off or
// a charred stump (web/textures/snags.png), or a whole tree of the map's own forms with its
// leaves gone (its bare twin, models.png) weathered grey: a fresh burn's are mostly charred, older ones more often grey,
// bare or broken to stumps, and leaning. Each is mirrored, sized, leaned and tinted by its own draw. Colours linear.

// A dead stem breaks down as the years pass: it stands whole, its twigs and branches gone (a bare tree of the map's own
// forms, models.png), then broken off to a trunk (snags.png: `TRUNK_SHARE` of its height), then to a stump
// (`STUMP_SHARE`, no taller than `STUMP_MOST_M`). Each does so at its own time: its stage is the years since it died over
// `BREAK_YEARS` (dead trees lose their crowns within years and break within one or two decades: from memory), moved by
// up to `BREAK_DRAW` by its own draw; whole below `BROKEN_FROM`, a stump from `STUMP_FROM_STAGE`. So a dead tree only
// ever breaks further, never stands again. A dead stem under `SHRUB_M` (a shrub's) stays whole till it falls.
const BREAK_YEARS = 8.0; const BREAK_DRAW = 0.6; const BROKEN_FROM = 0.6; const STUMP_FROM_STAGE = 1.3;
const TRUNK_SHARE = 0.5; const STUMP_SHARE = 0.15; const STUMP_MOST_M = 1.4; const SHRUB_M = 4.0;
// The kinds: bare whole trees and shrubs, charred trunks and charred stumps (snags.png, snag_sprites.wgsl: each stands
// on its foot, the row where its trunk meets the ground); each one's height `SNAG_VARY` either way of its share of the
// stem's, no taller and no wider than its lattice lets a mark reach (`snag_of`).
const KIND_TRUNK = 0; const KIND_STUMP = 1; const KIND_BARE = 2; const KIND_FELLED = 3;
const KIND_FROM: array<i32, 2> = array<i32, 2>(TRUNK_FROM, STUMP_FROM);
const KIND_N: array<i32, 2> = array<i32, 2>(TRUNK_N, STUMP_N);
const SNAG_VARY = 0.2;
// A charred trunk or stump is as thick as the stem that stood there, its root flare with it: twice a stem's reach
// (models.wgsl `STEM_REACH`) of the tree's height across. Its sprite is a scan of a thick old trunk: it is drawn
// narrower to that width by up to `SQUEEZE_MOST` times, and past that lower, so it keeps the stem's width.
const SQUEEZE_MOST = 2.0;
// The older (`old`, its stage over `STUMP_FROM_STAGE`, at most 1), the more a dead tree leans, by up to `LEAN_MOST`
// radians, more on the broken than on the whole.
const LEAN_MOST = 0.6;
// A fresh whole dead tree that a burn killed (`burnt`, 0..1: the share of it) is charred: its bark drawn `CHARRED` of the way to char at once, as light as `CHAR_OF_WOOD`
// of its grey wood where the light falls on it (charcoal reflects 4 to 6 % of the light, weathered wood 20 to 30 %:
// from memory), weathering grey over `GREY_YEARS` (charcoal flakes off within a few years: from memory), drawn
// `GREYED` of the way to its own grey, lit to `GREY_LIGHT` times as light. Each dead tree's tone is moved by up to
// `TINT` either way, warmer or cooler, by its own draw.
const CHARRED = 0.8; const CHAR_OF_WOOD = 0.2; const GREY_YEARS = 4.0; const GREYED = 0.65; const GREY_LIGHT = 1.35; const TINT = 0.12;
// A charred trunk's or stump's sprite is all stem, its base about `SNAG_STEM` of its width from its foot (its contact
// shade's reach, models.wgsl `contact_shade`).
const SNAG_STEM = 0.4;
// The charred sprites' scans read a little blue: burnt bark in the sun is charcoal to grey-brown, so they are drawn
// warmer by `CHAR_TONE`.
const CHAR_TONE = vec3f(1.1, 1.0, 0.85);
// The trees whose bare twins (sprites.wgsl `bare_of`) stand as dead trees: all with one but the baobabs (a swollen
// trunk reads as a heap, not a tree), a side of an island tree and of an island tree's second model whose branches are cut by
// their frame, and a horse chestnut whose fine twigs blur into a haze.
const BARE_TREES_N = 21;
const BARE_TREES: array<i32, 21> = array<i32, 21>(0, 1, 2, 4, 6, 7, 8, 10, 11, 12, 13, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28);

// A dead tree: its kind (-1: none) and sprite (of snags.png, or the tree whose bare twin it is), its height and width,
// m, its lean, radians, whether it is mirrored (-1) or not (1), its tint, and how charred it is (0..1, a whole tree's).
// A felled tree (`KIND_FELLED`) lies along `fell`, the unit vector (east, south) from its foot to its top: its length is `h`,
// its girth `w`.
struct Snag { kind: i32, s: i32, h: f32, w: f32, lean: f32, mirror: f32, tint: vec3f, char: f32, fell: vec2f, id: vec2i }

// The dead tree of the cell `id` (fixed in the world), dead for `years`, of plants `tall` m tall, on a
// lattice whose marks reach `side` m east, west and south of their foot and `north` m north: its kind by how far it
// has broken down (`BREAK_YEARS`), whether a burn killed it (`burnt`), its sprite, its height, its width (a trunk's or a stump's its stem's,
// `SQUEEZE_MOST`) and its lean within that box; a felled one within `far` m (`felled_of`).
fn snag_of(id: vec2i, years: f32, tall: f32, side: f32, north: f32, far: f32, burnt: f32, fell: vec2f) -> Snag {
  var q: Snag;
  q.fell = vec2f(0.0);
  // (A blast's felled trunks lie along the way it threw them, as many of the dead as the share its mean says lies.)
  let lying = length(fell);
  if (lying > FELL_LEAST && unit(id, 51) < lying) { return felled_of(id, years, tall, far, burnt, fell / lying); }
  let stage = select(years / BREAK_YEARS + BREAK_DRAW * unit(id, 42), 0.0, tall < SHRUB_M);
  let old = min(stage / STUMP_FROM_STAGE, 1.0);
  let r = unit(id, 43);
  var share = 1.0;
  if (stage < BROKEN_FROM) {
    q.kind = KIND_BARE;
    q.s = BARE_TREES[min(i32(r * f32(BARE_TREES_N)), BARE_TREES_N - 1)];
  } else {
    q.kind = select(KIND_TRUNK, KIND_STUMP, stage >= STUMP_FROM_STAGE);
    q.s = KIND_FROM[q.kind] + min(i32(r * f32(KIND_N[q.kind])), KIND_N[q.kind] - 1);
    share = select(TRUNK_SHARE, STUMP_SHARE, q.kind == KIND_STUMP);
  }
  q.lean = LEAN_MOST * old * (2.0 * unit(id, 47) - 1.0) * select(1.0, 0.5, q.kind == KIND_BARE);
  let size = snag_size(q);
  let aspect = size.x / size.y;
  var h = tall * share * mix(1.0 - SNAG_VARY, 1.0 + SNAG_VARY, unit(id, 44));
  if (q.kind == KIND_STUMP) { h = min(h, STUMP_MOST_M); }
  var w = aspect * h;
  if (q.kind != KIND_BARE) {
    let stem = 2.0 * STEM_REACH * tall;
    h = min(h, SQUEEZE_MOST * stem / aspect);
    w = min(aspect * h, stem);
  }
  // (Within the box, smaller as a whole.)
  let fit = min(1.0, min(north / (MAP_VIEW.y * h), side / (0.5 * w + abs(sin(q.lean)) * h)));
  q.h = h * fit;
  q.w = w * fit;
  q.mirror = select(1.0, -1.0, unit(id, 49) < 0.5);
  q.tint = 1.0 + TINT * (2.0 * unit(id, 50) - 1.0) * vec3f(1.0, 0.4, -0.6);
  q.char = CHARRED * burnt * exp(-years / GREY_YEARS);
  return q;
}

// A felled trunk is this share of the tree's height long at the least, and up to its whole height (the top breaks off),
// as thick as `FELL_GIRTH` of its length (a stem of a tall tree is a fortieth of its height thick), no thinner than
// `FELL_THIN_M`; it lies `FELL_SPREAD` radians either way of the blast's way. With fewer than `FELL_LEAST` of the dead
// lying, none lie. It tapers to `FELL_TAPER` of its girth at its top and flares to `FELL_FLARE` times it over `FELL_ROOT` of
// its length at its foot (the root collar). The trunk is drawn no longer than its lattice's felled reach holds, with its crown
// about its top (`FELL_CROWN` of its length to each side).
const FELL_LEAST = 0.05; const FELL_SHARE = 0.55; const FELL_GIRTH = 0.04; const FELL_THIN_M = 0.04; const FELL_SPREAD = 0.35;
const FELL_TAPER = 0.55; const FELL_FLARE = 0.5; const FELL_ROOT = 0.03; const FELL_CROWN = 0.3; const NOISE_TRUNK = 330;
// A felled tree's crown lies broken about its top: `CROWN_BRANCHES` boughs from the top fifth of the trunk, each `BOUGH_LONG`
// (least, most) of the trunk's length, thick `BOUGH_GIRTH` of the trunk's girth, spread `BOUGH_FAN` radians either way of the
// trunk's line (they break off along it, away from the blast), and carrying leaves, dead and brown, in clumps about them
// as far as `FELLED_LEAF_REACH` of their length. The wood and the leaves are linear colours.
// A tree's boughs fan about its own turn of up to `BOUGH_LEAN` radians either way, `BOUGH_KEPT` of them held (the rest broke off), its
// leaves thick by its own draw from `LEAF_THICK`.x to `.y` (a level of its leaf noise).
const BOUGH_LEAN = 0.5; const BOUGH_KEPT = 0.75; const LEAF_THICK = vec2f(0.5, 1.1);
const CROWN_BRANCHES = 8; const BOUGH_LONG = vec2f(0.1, 0.32); const BOUGH_GIRTH = 0.5; const BOUGH_FAN = vec2f(0.2, 1.1);
const FELLED_LEAF_REACH = 0.45; const FELLED_LEAF_BROWN = vec3f(0.11, 0.075, 0.035); const FELLED_LEAF_GREEN = vec3f(0.07, 0.09, 0.03); const FELLED_LEAF_STREAM = 340;
// Where the tree stood its root plate lies turned up, dark soil and roots, `ROOT_PLATE` of the trunk's girth across, `ROOT_SOIL`.
const ROOT_PLATE = 1.6; const ROOT_SOIL = vec3f(0.06, 0.042, 0.03);
// The tree `tall` m tall of cell `id`, dead `years`, lying along the unit vector `way` (east, south): a trunk drawn as a
// bar of bark from its foot to where its top broke off, its crown at the top, within `far` m of its foot.
fn felled_of(id: vec2i, years: f32, tall: f32, far: f32, burnt: f32, way: vec2f) -> Snag {
  var q: Snag;
  q.kind = KIND_FELLED;
  q.id = id;
  let turn = FELL_SPREAD * (2.0 * unit(id, 52) - 1.0);
  q.fell = vec2f(cos(turn) * way.x - sin(turn) * way.y, sin(turn) * way.x + cos(turn) * way.y);
  var len = tall * mix(FELL_SHARE, 1.0, unit(id, 53));
  len = min(len, far / (1.0 + FELL_CROWN + FELL_GIRTH));
  q.h = len;
  q.w = max(FELL_GIRTH * len, FELL_THIN_M);
  q.mirror = 1.0;
  q.tint = 1.0 + TINT * (2.0 * unit(id, 50) - 1.0) * vec3f(1.0, 0.4, -0.6);
  q.char = CHARRED * burnt * exp(-years / GREY_YEARS);
  return q;
}

// The distance from point `d` to the segment from `a` along the unit vector `u` for `len`, and how far along it the
// nearest point lies (0..1).
fn segment_dist(d: vec2f, a: vec2f, u: vec2f, len: f32) -> vec2f {
  let t = clamp(dot(d - a, u) / max(len, 1e-4), 0.0, 1.0);
  return vec2f(length(d - a - u * (t * len)), t);
}

struct SnagSeen { shadow: f32, rgba: vec4f }

// A felled trunk q seen at `d` m (east, south) from its foot, `e` m a pixel: a rounded bar tapering to its top, flaring at its
// foot, its bark grooved along it and ragged across it, lit as a cylinder by the sun (`LIGHT`), charred or weathered grey as
// a standing dead tree's is; its crown's boughs and leaves broken about its top (`CROWN_BRANCHES`); and the shadow of the trunk
// on the ground beside it, thrown away from the sun, soft. Its coverage is eased over the pixel's width at its edge (rgba:
// linear, cover; shadow: 0..1).
fn felled_seen(q: Snag, d: vec2f, e: f32) -> SnagSeen {
  var out = SnagSeen(0.0, vec4f(0.0));
  let way = q.fell;
  let side = vec2f(-way.y, way.x);
  let along = dot(d, way);
  let across = dot(d, side);
  let t = clamp(along / q.h, 0.0, 1.0);
  let r = 0.5 * q.w * mix(1.0, FELL_TAPER, t) * (1.0 + FELL_FLARE * (1.0 - smoothstep(0.0, FELL_ROOT, t)));
  let away = -normalize(LIGHT.xy) * 0.6 * r;
  let ts = clamp(dot(d - away, way) / q.h, 0.0, 1.0);
  let ds = length(d - away - way * q.h * ts);
  out.shadow = 0.5 * (1.0 - smoothstep(0.7 * r, 1.6 * r + e, ds));
  let wood = mix(vec3f(0.17, 0.14, 0.11), vec3f(0.30, 0.28, 0.25), GREYED) * q.tint;
  var rgb = vec3f(0.0);
  var cover = 0.0;
  // The crown first, under the trunk: boughs from the top fifth, with their leaves.
  // (Each tree's crown is its own: its top breaks at its own height, it keeps its own number of boughs, they fan to its own side,
  // and its leaves are as thick as its own draw.)
  let top = q.h * (1.0 - 0.2 * unit(q.id, 54));
  let lean = BOUGH_LEAN * (2.0 * unit(q.id, 55) - 1.0);
  let leafy = mix(LEAF_THICK.x, LEAF_THICK.y, unit(q.id, 56));
  for (var i = 0; i < CROWN_BRANCHES; i++) {
    let k = 60 + 4 * i;
    if (unit(q.id, k + 3) > BOUGH_KEPT) { continue; }
    let start = top - q.h * 0.25 * unit(q.id, k);
    let turn = lean + mix(BOUGH_FAN.x, BOUGH_FAN.y, unit(q.id, k + 1)) * select(1.0, -1.0, (i & 1) == 1);
    let u = vec2f(cos(turn) * way.x - sin(turn) * way.y, sin(turn) * way.x + cos(turn) * way.y);
    let long = q.h * mix(BOUGH_LONG.x, BOUGH_LONG.y, unit(q.id, k + 2)) * (0.6 + 0.4 * (start / q.h));
    let g = segment_dist(d, way * start, u, long);
    let thick = 0.5 * BOUGH_GIRTH * q.w * (1.0 - 0.7 * g.y);
    let bough = smoothstep(-e, e, max(thick, 0.5 * e) - g.x);
    // Leaves cling in clumps about the bough, thinning along it to its tip and ragged at their edge.
    let reach = FELLED_LEAF_REACH * long;
    let clump = noise(d / max(0.18 * reach, 2.0 * e), FELLED_LEAF_STREAM + i).x;
    let leaf = smoothstep(-0.2, 0.3, 0.9 * clump + leafy - g.x / max(reach, 1e-3) - 0.5 * g.y) * (1.0 - smoothstep(0.7 * reach, reach + e, g.x));
    let shade = 0.55 + 0.45 * noise(d / max(0.05 * reach, e), FELLED_LEAF_STREAM + 20 + i).x;
    let leaves = mix(FELLED_LEAF_BROWN, FELLED_LEAF_GREEN, unit(q.id, k + 2)) * q.tint * shade * mix(1.0, CHAR_OF_WOOD * 2.0, q.char);
    let branch_rgb = wood * 0.8 * mix(1.0, CHAR_OF_WOOD, q.char);
    let c1 = leaf * 0.9;
    rgb = leaves * c1 + rgb * (1.0 - c1);
    cover = c1 + cover * (1.0 - c1);
    rgb = branch_rgb * bough + rgb * (1.0 - bough);
    cover = bough + cover * (1.0 - bough);
  }
  // The root plate, under the trunk: ragged about its edge.
  let plate_r = max(ROOT_PLATE * q.w, 0.3);
  let plate = 1.0 - smoothstep(0.6 * plate_r, plate_r + e, length(d + way * 0.3 * plate_r) + 0.4 * plate_r * noise(d / max(0.35 * plate_r, 2.0 * e), NOISE_TRUNK + 2).x);
  let soil = ROOT_SOIL * (0.6 + 0.8 * noise(d / max(0.1 * plate_r, e), NOISE_TRUNK + 3).x);
  rgb = soil * plate + rgb * (1.0 - plate);
  cover = plate + cover * (1.0 - plate);
  // (Its top is ragged: the trunk broke.)
  let rough = noise(vec2f(across, along) / max(0.12 * q.w, 2.0 * e), NOISE_TRUNK).x;
  let end = q.h * (1.0 + 0.04 * rough) - along;
  let edge = min(r - abs(across), end);
  let on = smoothstep(-e, e, edge) * smoothstep(-e, e, along + r);
  if (on > 0.0) {
    let s = clamp(across / max(r, 1e-4), -1.0, 1.0);
    let n = normalize(vec3f(side * s, sqrt(max(1.0 - s * s, 0.05))));
    let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 2.0);
    let grain = 0.7 + 0.5 * noise(vec2f(along / max(0.4 * q.w, 4.0 * e), across / max(0.06 * q.w, 2.0 * e)), NOISE_TRUNK + 1).x;
    let bark = mix(wood, wood * CHAR_OF_WOOD, q.char) * grain;
    rgb = bark * (0.35 + 0.65 * sun) * on + rgb * (1.0 - on);
    cover = on + cover * (1.0 - on);
  }
  out.rgba = vec4f(rgb, cover);
  return out;
}

// Snag q's content box: its width and its height over its foot as shares of its sprite's side.
fn snag_size(q: Snag) -> vec2f {
  if (q.kind == KIND_BARE) { return vec2f(model_w(bare_of(q.s)), model_h(bare_of(q.s))); }
  return vec2f(SNAG_W[q.s], SNAG_H[q.s]);
}

// Snag q at `uv` in its content (0..1, y down; outside: none), `g` of its content a pixel along each of its axes:
// linear, and cover. (Its mip is chosen by its size on the screen.)
fn snag_texel(q: Snag, uv: vec2f, g: vec2f) -> vec4f {
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec4f(0.0); }
  if (q.kind == KIND_BARE) {
    let t = model_texel(bare_of(q.s), uv, max(g.x, g.y));
    let grey = mix(t.rgb, vec3f(dot(t.rgb, LUMA)), GREYED) * GREY_LIGHT * q.tint;
    return vec4f(mix(grey, grey * CHAR_OF_WOOD, q.char), t.a);
  }
  let size = snag_size(q);
  // Its cell: a whole layer, or a quarter of one.
  let k = SNAG_QUARTER[q.s];
  let scale = select(0.5, 1.0, k < 0);
  let origin = select(vec2f(f32(k % 2), f32(k / 2)) * 0.5, vec2f(0.0), k < 0);
  let at = origin + scale * (vec2f(0.5 - 0.5 * size.x, 1.0 - SNAG_F[q.s] - size.y) + uv * size);
  let t = textureSampleGrad(detail_tex, detail_sampler, at, SNAGS_FROM + SNAG_LAYER[q.s], vec2f(scale * g.x * size.x, 0.0), vec2f(0.0, scale * g.y * size.y));
  return vec4f(exposed(t.rgb) * CHAR_TONE * q.tint, t.a * box_fade(uv, g));
}

// The cast of snag q on a lattice whose marks reach `side` m east and south of their foot (models.wgsl `cast_of`): its
// lean lays the shadow's top as far east as the trunk's top stands.
fn snag_cast(q: Snag, side: f32) -> Cast { return cast_of(q.h, q.w, tan(q.lean) * q.h, side); }

// Snag q seen at `d` m from its foot, `e` m a pixel, on a lattice whose marks reach `side` m east and south of their
// foot: its shadow's darkness (as a tree's, models.wgsl `model_shadow`: its sprite cast on the ground, `CROWN_SHADOW`
// dark, and the contact shade of its stem at its foot: a trunk's or a stump's sprite is all stem), and itself (linear,
// cover) standing up from the same foot as the map's angled view draws it, turned by its lean about it.

fn snag_seen(q: Snag, d: vec2f, e: f32, side: f32) -> SnagSeen {
  if (q.kind == KIND_FELLED) { return felled_seen(q, d, e); }
  let w = q.w;
  var out = SnagSeen(0.0, vec4f(0.0));
  let c = snag_cast(q, side);
  let uv = cast_uv(c, d, 0.0);
  if (all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) {
    out.shadow = CROWN_SHADOW * snag_texel(q, vec2f(0.5 + q.mirror * (uv.x - 0.5), uv.y), vec2f(e / c.w, e / c.long)).a;
  }
  out.shadow = max(out.shadow, contact_shade(d, select(SNAG_STEM * w, STEM_REACH * q.h, q.kind == KIND_BARE)));
  let r = vec2f(cos(q.lean) * d.x + sin(q.lean) * d.y, -sin(q.lean) * d.x + cos(q.lean) * d.y);
  out.rgba = snag_texel(q, vec2f(0.5 + q.mirror * r.x / w, 1.0 + r.y / (MAP_VIEW.y * q.h)), vec2f(e / w, e / (MAP_VIEW.y * q.h)));
  return out;
}
