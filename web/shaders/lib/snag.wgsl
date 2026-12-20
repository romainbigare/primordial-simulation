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
// up to `BREAK_DRAW` by its own draw; whole below `BROKEN_FROM`, a stump from `STUMP_FROM_STAGE`; some retain their bare framework until their walls decay.
// A dead tree only ever breaks further, never stands again. A dead stem under `SHRUB_M` (a shrub's) stays whole till it falls.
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
// its girth `w`, `leaves` is the share of its dead leaves remaining, and it lies `off` m (east, south) from where it
// stood (a flood's current carries it, felled.wgsl `carried`).
struct Snag { kind: i32, s: i32, h: f32, w: f32, lean: f32, mirror: f32, tint: vec3f, char: f32, fell: vec2f, id: vec2i, off: vec2f, leaves: f32, age: f32 }

// The dead tree of the cell `id` (fixed in the world), dead for `years`, of plants `tall` m tall, on a
// lattice whose marks reach `side` m east, west and south of their foot and `north` m north: its kind by how far it
// has broken down (`BREAK_YEARS`), whether a burn killed it (`burnt`), its sprite, its height, its width (a trunk's or a stump's its stem's,
// `SQUEEZE_MOST`) and its lean within that box; a felled one within `far` m (`felled_of`).
fn snag_of(id: vec2i, years: f32, tall: f32, side: f32, north: f32, far: f32, burnt: f32, fell: vec2f) -> Snag {
  var q: Snag;
  q.fell = vec2f(0.0);
  q.age = max(years, 0.0);
  // (A blast's felled trunks lie along the way it threw them, as many of the dead as the share its mean says lies.)
  let lying = length(fell);
  if (lying > FELL_LEAST && unit(id, 51) < lying) { return felled_of(id, years, tall, far, burnt, fell / lying); }
  let stage = select(years / BREAK_YEARS + BREAK_DRAW * unit(id, 42), 0.0, tall < SHRUB_M);
  let old = min(stage / STUMP_FROM_STAGE, 1.0);
  let r = unit(id, 43);
  var share = 1.0;
  // Some recorded standing stems retain a sparse crown of branches until their walls decay.
  let skeleton = unit(id, 46) < 0.28;
  if (stage < BROKEN_FROM || skeleton) {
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
// as thick as `FELL_GIRTH` of its length (a stem of a tall tree is a fortieth of its height thick) times its own draw
// from `FELL_GIRTH_VARY`, no thinner than `FELL_THIN_M`; it lies `FELL_SPREAD` radians either way of the blast's way
// (Tunguska and Mount St Helens: trunks lie radial, scattered some 10 to 30 degrees). With fewer than `FELL_LEAST` of the
// dead lying, none lie. It tapers to `FELL_TAPER` of its girth at its top and flares to `FELL_FLARE` times it over
// `FELL_ROOT` of its length at its foot. A trunk is drawn no longer than its lattice's felled reach holds, with its crown
// about its top (`FELL_CROWN` of its length to each side).
const FELL_LEAST = 0.05; const FELL_SHARE = 0.45; const FELL_GIRTH = 0.04; const FELL_GIRTH_VARY = vec2f(0.7, 1.5);
const FELL_THIN_M = 0.04; const FELL_SPREAD = 0.45;
const FELL_TAPER = 0.55; const FELL_FLARE = 0.5; const FELL_ROOT = 0.03; const FELL_CROWN = 0.3; const NOISE_TRUNK = 330;
// A share `SNAP_SHARE` of the felled trunks snapped part-way (from `SNAP_AT.x` to `.y` of their length): the top piece lies a
// little apart, `SNAP_GAP` of the length further on, `SNAP_SIDE` of it to a side and turned by up to `SNAP_TURN` radians.
// Split stems can turn farther during the fall. They leave less upheaval at the root.
const SPLIT_TURN = 1.5; const SPLIT_PIT = 0.25;
const SNAP_SHARE = 0.3; const SNAP_AT = vec2f(0.35, 0.7); const SNAP_GAP = 0.03; const SNAP_SIDE = 0.06; const SNAP_TURN = 0.25;
// The bark is Poly Haven's bark_brown_02 (tex.wgsl `BARK_TEX`), `BARK_M` m across; where it is stripped (a share of the trunk
// up to `STRIP_MOST`, in patches `STRIP_M` m long along it, by the tree's own draw) the pale wood shows, `PALE_WOOD` linear.
// Its light (the photograph's mean lightness of a weathered trunk, linear) is `BARK_LIGHT`, its grain's contrast the power `BARK_CONTRAST`.
const BARK_LIGHT = 0.2; const BARK_CONTRAST = 1.5;
const BARK_M = 1.2; const STRIP_MOST = 0.7; const STRIP_M = 3.0; const PALE_WOOD = vec3f(0.34, 0.28, 0.2);
// A fallen tree's crown is a sparse framework of broken boughs and forks. Leaves shed with time since death;
// `BOUGH_KEPT` is the share of boughs remaining.
const CROWN_BRANCHES = 8; const BOUGH_LONG = vec2f(0.06, 0.3); const BOUGH_GIRTH = 0.5; const BOUGH_TURN = 1.4; const FORK_LONG = 0.5;
const BOUGH_KEPT = 0.8;
// Dead leaves remain on a newly killed crown and shed over this many years.
const FELLED_LEAF_YEARS = 0.5; const FELLED_LEAF_REACH = 0.45; const FELLED_LEAF_STREAM = 340;
const FELLED_LEAF_OCHRE = vec3f(0.19, 0.12, 0.035);
// Recently fallen foliage dries from green toward brown before it sheds.
const FELLED_LEAF_GREEN = vec3f(0.075, 0.14, 0.035);
const LEAF_DRY_YEARS = 0.12;
// The pit and torn soil weather as the remaining recorded stem ages.
const ROOT_WEATHER_YEARS = 5.0;
const ROOT_STRANDS = 7;
// Where the tree stood its root plate lies torn up, a dark mound of soil and roots `ROOT_PLATE` of the trunk's girth across,
// and behind it the pit it left, `PIT_SHARE` of the mound's width, `ROOT_SOIL` and `PIT_SOIL` linear.
const ROOT_PLATE = 2.4; const ROOT_SOIL = vec3f(0.075, 0.052, 0.035); const PIT_SHARE = 0.8; const PIT_SOIL = vec3f(0.018, 0.013, 0.01);
// Broken twigs and branches lie scattered about the trunk, as far as `LITTER_SPREAD` of its length either side of it:
// `LITTER_N` of them, `LITTER_LONG_M` (least, most) long, thin `LITTER_THIN_M` m.
const LITTER_N = 8; const LITTER_SPREAD = 0.12; const LITTER_LONG_M = vec2f(0.4, 2.5); const LITTER_THIN_M = 0.03;
// Three broken limbs cluster near the real tree's root, within its existing crown box.
const ROOT_FRAGMENTS = 3; const ROOT_FRAGMENT_REACH = 0.16; const ROOT_FRAGMENT_GIRTH = 0.15;
// The tree `tall` m tall of cell `id`, dead `years`, lying along the unit vector `way` (east, south): a trunk drawn as a
// bar of bark from its foot to where its top broke off, its crown at the top, within `far` m of its foot.
fn felled_of(id: vec2i, years: f32, tall: f32, far: f32, burnt: f32, way: vec2f) -> Snag {
  var q: Snag;
  q.kind = KIND_FELLED;
  q.id = id;
  q.age = max(years, 0.0);
  q.leaves = exp(-years / FELLED_LEAF_YEARS) * (1.0 - burnt);
  let turn = FELL_SPREAD * (2.0 * unit(id, 52) - 1.0) * select(1.0, SPLIT_TURN, unit(id, 82) < SNAP_SHARE);
  q.fell = vec2f(cos(turn) * way.x - sin(turn) * way.y, sin(turn) * way.x + cos(turn) * way.y);
  let reach = min(tall, far / (1.0 + FELL_CROWN + FELL_GIRTH * FELL_GIRTH_VARY.y));
  let len = reach * mix(FELL_SHARE, 1.0, unit(id, 53));
  q.h = len;
  q.w = max(FELL_GIRTH * mix(FELL_GIRTH_VARY.x, FELL_GIRTH_VARY.y, unit(id, 57)) * len, FELL_THIN_M);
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
fn turned(u: vec2f, a: f32) -> vec2f { return vec2f(cos(a) * u.x - sin(a) * u.y, sin(a) * u.x + cos(a) * u.y); }

struct SnagSeen { shadow: f32, rgba: vec4f }

// One piece of a felled trunk of snag q: from `o` (m from its foot) along the unit vector `u`, `len` m long, `r0` thick (radius)
// at its start and `r1` at its end (a foot flares), seen at `d` m from the tree's foot, `e` m a pixel: a rounded bar (the foot) or a
// broken one, its bark the photograph's (`BARK_TEX`, grain along it) lit as a cylinder by the sun (`LIGHT`), stripped to pale
// wood in patches, charred or weathered grey as a standing dead tree's is; its coverage eased over the pixel at its edge.
fn trunk_piece(q: Snag, d: vec2f, o: vec2f, u: vec2f, len: f32, r0: f32, r1: f32, foot: bool, e: f32) -> vec4f {
  let p = d - o;
  let side = vec2f(-u.y, u.x);
  let along = dot(p, u);
  let across = dot(p, side);
  let t = clamp(along / len, 0.0, 1.0);
  var r = mix(r0, r1, t);
  if (foot) { r *= 1.0 + FELL_FLARE * (1.0 - smoothstep(0.0, FELL_ROOT, t)); }
  let rough = noise(vec2f(across, along) / max(0.12 * q.w, 2.0 * e), NOISE_TRUNK).x;
  let edge = min(r - abs(across), len * (1.0 + 0.04 * rough) - along);
  let on = smoothstep(-e, e, edge) * smoothstep(-e, e, along + select(0.03 * len * rough, r, foot));
  if (on <= 0.0) { return vec4f(0.0); }
  let s = clamp(across / max(r, 1e-4), -1.0, 1.0);
  let n = normalize(vec3f(side * s, sqrt(max(1.0 - s * s, 0.05))));
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 2.0);
  // (The bark runs along the trunk and wraps its girth: the photograph's columns follow the arc across it.)
  let g = e / BARK_M;
  let uv = vec2f(asin(s * 0.98) * r, along) / BARK_M + vec2f(unit(q.id, 58), unit(q.id, 59));
  let grain = photo(BARK_TEX, uv, vec2f(g, 0.0), vec2f(0.0, g)) / max(dot(photo_mean(BARK_TEX), LUMA), 1e-3);
  let bare = unit(q.id, 80) * STRIP_MOST;
  let patches = smoothstep(-0.2, 0.3, noise(vec2f(along / STRIP_M, across / (STRIP_M * 4.0)) + vec2f(unit(q.id, 81) * 50.0, 0.0), NOISE_TRUNK + 4).x - 1.0 + 2.0 * bare);
  let bark = mix(BARK_LIGHT * pow(grain, vec3f(BARK_CONTRAST)) * q.tint, PALE_WOOD * q.tint * (0.6 + 0.4 * dot(grain, LUMA)), patches * (1.0 - q.char));
  let weathered = mix(bark, vec3f(dot(bark, LUMA)) * GREY_LIGHT, GREYED * (1.0 - exp(-q.age / GREY_YEARS)));
  return vec4f(mix(weathered, weathered * CHAR_OF_WOOD, q.char) * (0.35 + 0.65 * sun), on);
}

// Where the parts of a felled tree lie, m from its foot (east, south): its trunk's way and side, whether it snapped, the
// pieces of the trunk (the top one starting at `o2`) with their radii, and the end of the trunk the crown hangs from.
struct FellShape { way: vec2f, side: vec2f, snapped: bool, cut: f32, lower: f32, way2: vec2f, o2: vec2f, len2: f32, r_foot: f32, r_cut: f32, r_top: f32, top: vec2f, top_way: vec2f, top_len: f32 }

fn felled_shape(q: Snag) -> FellShape {
  let way = q.fell;
  let side = vec2f(-way.y, way.x);
  let snapped = unit(q.id, 82) < SNAP_SHARE;
  let cut = mix(SNAP_AT.x, SNAP_AT.y, unit(q.id, 83)) * q.h;
  let lower = select(q.h, cut, snapped);
  // The top piece of a snapped trunk: where it starts, its way, its length.
  let apart: f32 = select(-1.0, 1.0, unit(q.id, 84) < 0.5);
  let way2 = turned(way, apart * SNAP_TURN * unit(q.id, 85));
  let o2 = way * (cut + SNAP_GAP * q.h) + side * (apart * SNAP_SIDE * q.h * unit(q.id, 86));
  let len2 = max(q.h - cut - SNAP_GAP * q.h, 0.1);
  let r_foot = 0.5 * q.w;
  let r_cut = r_foot * mix(1.0, FELL_TAPER, cut / q.h);
  let r_top = r_foot * FELL_TAPER;
  let top = select(way * q.h, o2 + way2 * len2, snapped);
  let top_way = select(way, way2, snapped);
  let top_len = select(q.h, len2, snapped);
  return FellShape(way, side, snapped, cut, lower, way2, o2, len2, r_foot, r_cut, r_top, top, top_way, top_len);
}

// The shadow of a felled tree's trunk on the ground at `d`, thrown away from the sun, soft, 0..1.
fn felled_shadow(d: vec2f, e: f32, m: FellShape) -> f32 {
  let away = -normalize(LIGHT.xy) * 0.6 * m.r_foot;
  let ts = clamp(dot(d - away, m.way) / m.lower, 0.0, 1.0);
  var shadow = 0.5 * (1.0 - smoothstep(0.7 * m.r_foot, 1.6 * m.r_foot + e, length(d - away - m.way * m.lower * ts)));
  if (m.snapped) {
    let ts2 = clamp(dot(d - away - m.o2, m.way2) / m.len2, 0.0, 1.0);
    shadow = max(shadow, 0.5 * (1.0 - smoothstep(0.7 * m.r_cut, 1.6 * m.r_cut + e, length(d - away - m.o2 - m.way2 * m.len2 * ts2))));
  }
  return shadow;
}

// The litter of broken twigs about a felled tree's trunk, laid over `base` (linear colour, cover).
fn felled_litter(q: Snag, d: vec2f, e: f32, m: FellShape, base: vec4f) -> vec4f {
  var rgb = base.rgb;
  var cover = base.a;
  // The litter fades with its width rather than widening into a distant pattern.
  let detail = shows_at(LITTER_THIN_M * 2.0, e);
  if (detail > 0.0 && abs(dot(d, m.side)) < LITTER_SPREAD * q.h + 2.0 && dot(d, m.way) > -2.0 && dot(d, m.way) < q.h + 2.0) {
    for (var i = 0; i < LITTER_N; i++) {
      let k = 200 + 4 * i;
      let at = m.way * (q.h * (1.1 * unit(q.id, k) - 0.05)) + m.side * (LITTER_SPREAD * q.h * (2.0 * unit(q.id, k + 1) - 1.0));
      let long = mix(LITTER_LONG_M.x, LITTER_LONG_M.y, unit(q.id, k + 2)) * min(1.0, 0.1 * q.h);
      let g = segment_dist(d, at, turned(m.way, 6.283 * unit(q.id, k + 3)), long);
      let stick = detail * smoothstep(-e, e, LITTER_THIN_M - g.x);
      rgb = vec3f(0.1, 0.075, 0.05) * q.tint * stick + rgb * (1.0 - stick);
      cover = stick + cover * (1.0 - stick);
    }
  }
  // A few thicker broken limbs remain near the root, with different lengths and angles.
  let fragment_detail = shows_at(2.0 * ROOT_FRAGMENT_GIRTH * q.w, e);
  if (fragment_detail > 0.0 && length(d) < 1.92 * ROOT_FRAGMENT_REACH * q.h + q.w) {
    for (var i = 0; i < ROOT_FRAGMENTS; i++) {
      let k = 240 + 4 * i;
      let at = m.way * (ROOT_FRAGMENT_REACH * q.h * unit(q.id, k)) + m.side * (ROOT_FRAGMENT_REACH * q.h * (unit(q.id, k + 1) - 0.5));
      let long = ROOT_FRAGMENT_REACH * q.h * mix(0.35, 0.8, unit(q.id, k + 2));
      let g = segment_dist(d, at, turned(m.way, 2.0 * PI * unit(q.id, k + 3)), long);
      let radius = ROOT_FRAGMENT_GIRTH * q.w * (1.0 - 0.5 * g.y);
      let limb = shows_at(2.0 * radius, e) * smoothstep(-e, e, radius - g.x);
      let wood = mix(vec3f(0.17, 0.14, 0.11), vec3f(0.30, 0.28, 0.25), GREYED) * q.tint * mix(1.0, CHAR_OF_WOOD, q.char);
      rgb = wood * limb + rgb * (1.0 - limb);
      cover = limb + cover * (1.0 - limb);
    }
  }
  return vec4f(rgb, cover);
}

// The root plate and the pit at a felled tree's foot, laid over `base` (linear colour, cover).
fn felled_root(q: Snag, d: vec2f, e: f32, m: FellShape, base: vec4f) -> vec4f {
  var rgb = base.rgb;
  var cover = base.a;
  let way = m.way;
  let plate_r = max(0.5 * ROOT_PLATE * q.w, min(0.3, 0.12 * q.h));
  let pit_at = -way * (0.9 * plate_r);
  let weather = exp(-q.age / ROOT_WEATHER_YEARS) * select(1.0, SPLIT_PIT, unit(q.id, 82) < SNAP_SHARE);
  let pit = weather * (1.0 - smoothstep(0.55 * PIT_SHARE * plate_r, PIT_SHARE * plate_r + e, length(d - pit_at) + 0.3 * plate_r * noise(d / max(0.3 * plate_r, 2.0 * e), NOISE_TRUNK + 5).x));
  rgb = PIT_SOIL * pit + rgb * (1.0 - pit);
  cover = pit + cover * (1.0 - pit);
  let plate = weather * (1.0 - smoothstep(0.6 * plate_r, plate_r + e, length(d + way * 0.1 * plate_r) + 0.4 * plate_r * noise(d / max(0.35 * plate_r, 2.0 * e), NOISE_TRUNK + 2).x));
  let soil = ROOT_SOIL * (0.5 + 1.0 * noise(d / max(0.12 * plate_r, e), NOISE_TRUNK + 3).x);
  rgb = soil * plate + rgb * (1.0 - plate);
  cover = plate + cover * (1.0 - plate);
  // Exposed roots fan from the lifted plate, kept within the fallen tree's box.
  if (weather > 0.01 && length(d) < 1.5 * plate_r && shows_at(0.08 * plate_r, e) > 0.0) {
    for (var i = 0; i < ROOT_STRANDS; i++) {
      let k = 270 + 3 * i;
      let u = turned(-way, (2.0 * unit(q.id, k) - 1.0) * 1.45);
      let long = plate_r * mix(0.5, 1.4, unit(q.id, k + 1));
      let g = segment_dist(d, -0.1 * plate_r * way, u, long);
      let thick = plate_r * mix(0.035, 0.07, unit(q.id, k + 2)) * (1.0 - 0.75 * g.y);
      let root = weather * shows_at(2.0 * thick, e) * smoothstep(-e, e, thick - g.x);
      rgb = vec3f(0.16, 0.12, 0.08) * q.tint * root + rgb * (1.0 - root);
      cover = root + cover * (1.0 - root);
    }
  }
  return vec4f(rgb, cover);
}

// The crown of a felled tree, about the end of its trunk: boughs and forks laid over `base` (linear colour,
// cover), with dead ochre leaves while the tree is recently dead.
fn felled_crown(q: Snag, d: vec2f, e: f32, m: FellShape, base: vec4f) -> vec4f {
  var rgb = base.rgb;
  var cover = base.a;
  let top = m.top;
  let top_way = m.top_way;
  let top_len = m.top_len;
  let crown_r = (FELL_CROWN + 0.05) * q.h;
  if (length(d - top) < crown_r) {
    for (var i = 0; i < CROWN_BRANCHES; i++) {
      let k = 60 + 4 * i;
      if (unit(q.id, k + 3) > BOUGH_KEPT) { continue; }
      let start = top - top_way * (0.2 * top_len * unit(q.id, k));
      let u = turned(top_way, BOUGH_TURN * (2.0 * unit(q.id, k + 1) - 1.0));
      let long = q.h * mix(BOUGH_LONG.x, BOUGH_LONG.y, unit(q.id, k + 2));
      let g = segment_dist(d, start, u, long);
      var near = g.x;
      let thick = 0.5 * BOUGH_GIRTH * q.w * (1.0 - 0.7 * g.y);
      var bough = smoothstep(-e, e, max(thick, 0.5 * e) - g.x);
      // The two forks of the bough, from its middle and near its end, each turned its own way.
      for (var f = 0; f < 2; f++) {
        let at = start + u * (long * (0.4 + 0.4 * f32(f)));
        let fu = turned(u, 0.7 * (1.0 - 2.0 * f32(f)) * (0.6 + 0.8 * unit(q.id, k + 4 + f)));
        let h = segment_dist(d, at, fu, long * FORK_LONG);
        bough = max(bough, smoothstep(-e, e, max(0.6 * thick * (1.0 - 0.6 * h.y), 0.5 * e) - h.x));
        near = min(near, h.x);
      }
      let reach = FELLED_LEAF_REACH * long;
      let detail = q.leaves * shows_at(reach, e);
      if (detail > 0.0) {
        let clump = noise(d / max(0.18 * reach, 2.0 * e), FELLED_LEAF_STREAM + i).x;
        let leaf = detail * smoothstep(-0.2, 0.3, 0.9 * clump + 0.35 - near / max(reach, 1e-3) - 0.5 * g.y) * (1.0 - smoothstep(0.7 * reach, reach + e, near));
        let shade = 0.55 + 0.45 * noise(d / max(0.05 * reach, e), FELLED_LEAF_STREAM + 20 + i).x;
        let leaf_colour = mix(FELLED_LEAF_OCHRE, FELLED_LEAF_GREEN, exp(-q.age / LEAF_DRY_YEARS));
        rgb = leaf_colour * q.tint * shade * leaf + rgb * (1.0 - leaf);
        cover = leaf + cover * (1.0 - leaf);
      }
      let wood = mix(vec3f(0.17, 0.14, 0.11), vec3f(0.30, 0.28, 0.25), GREYED) * q.tint * 0.8 * mix(1.0, CHAR_OF_WOOD, q.char);
      rgb = wood * bough + rgb * (1.0 - bough);
      cover = bough + cover * (1.0 - bough);
    }
  }
  return vec4f(rgb, cover);
}

// A felled tree q seen at `d` m (east, south) from its foot, `e` m a pixel: its trunk (one piece, or two where it snapped, the
// top lying a little apart: `SNAP_SHARE`), tapering to its top and flaring at its foot; the crown torn about its top
// (`CROWN_BRANCHES`, forks and shedding leaves); the root plate and the pit at its foot; the litter of
// broken twigs about it; and the shadow of the trunk on the ground beside it, thrown away from the sun, soft (rgba: linear,
// cover; shadow: 0..1).
fn felled_seen(q: Snag, d: vec2f, e: f32) -> SnagSeen {
  let m = felled_shape(q);
  var out = SnagSeen(0.0, vec4f(0.0));
  out.shadow = felled_shadow(d, e, m);
  var layers = felled_litter(q, d, e, m, vec4f(0.0));
  layers = felled_root(q, d, e, m, layers);
  layers = felled_crown(q, d, e, m, layers);
  // The trunk's pieces over all.
  let a = trunk_piece(q, d, vec2f(0.0), m.way, m.lower, m.r_foot, select(m.r_top, m.r_cut, m.snapped), true, e);
  layers = vec4f(a.rgb * a.a + layers.rgb * (1.0 - a.a), a.a + layers.a * (1.0 - a.a));
  if (m.snapped) {
    let b = trunk_piece(q, d, m.o2, m.way2, m.len2, m.r_cut, m.r_top, false, e);
    layers = vec4f(b.rgb * b.a + layers.rgb * (1.0 - b.a), b.a + layers.a * (1.0 - b.a));
  }
  out.rgba = layers;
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
  if (q.kind == KIND_FELLED) { return felled_seen(q, d - q.off, e); }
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
