// What fire leaves and does on each square of the live map (web/src/fire.ts), as the core's layers say it, and where it
// lies inside a square: read by the ground's burn scars (burn.wgsl) and by the flames and smoke over the map
// (flames.wgsl), and by the dead trees standing on them among the plants (snag.wgsl, cover.wgsl). Points are in metres from the map's north-west corner.

struct Fire {
  // A square's side, m; the map's squares across and down; w is not read.
  map: vec4f,
  // Where a pixel of the target lies in the world (field-window.ts `frameOf`): the origin of the draw, m, the metres a
  // pixel of the target and of the screen take; the world's point under the target's first pixel, m from the origin.
  frame: vec4f, corner: vec4f,
  // The time, s (wrapped); the months since a burn that mean none (the core tells no more apart); how far the picture
  // stands between the frame before and the latest (between.wgsl; 1: the latest).
  air: vec4f,
  // The burns of god mode (web/src/burns.ts `Burns.uniforms`), `BURN_VEC4S` members each: the way downwind (east,
  // south, a unit), how far its head runs ahead of its mean growth and its breadth over its length; how far its mean
  // growth has reached, m (past every square's once it burnt out), the months since it burnt, the share of the soft
  // tissue it killed and its flames' length, m; the count of the places it grew from, the flare of its first moments
  // (1 as it takes, fading to 0) and how deep its flaming band is, m; those places, m, two a member; the heat of what it
  // left glowing, its embers and hot ground (1 fresh, cooling to 0: burns.ts `heat`).
  burns: array<vec4f, 32>,
  // The trails in view (web/src/trail-book.ts `uniforms`, trail.wgsl): their count, then two a segment, `TRAIL_SEGS` at most.
  trails: array<vec4f, 129>,
}
// The burns the uniforms hold, the members each takes and the most places each grows from (burns.ts `BURNS`,
// `BURN_VEC4S`, `SEEDS`).
const BURNS = 4; const BURN_VEC4S = 8; const SEEDS = 8;
@group(0) @binding(25) var fire_tex: texture_2d<f32>;
@group(0) @binding(26) var fire_sampler: sampler;
@group(0) @binding(27) var<uniform> fire: Fire;

// e^x - 1, kept exact for small x.
fn expm1(x: f32) -> f32 { return select(exp(x) - 1.0, x + 0.5 * x * x, abs(x) < 1e-3); }

// What fire did at a point, blended between the squares' centres: the share of the land under a scar (its last burn's,
// within the months the core tells apart, fire.ts), the months since its last burn (the scar's mean), the share burning
// this month in patches, its flames' mean length, m (the burning share's mean), the ash on the ground and the gas the
// flames sent to the air this month, kg/m²; the low wind, m/s east and south; the cured leaves standing, kg/m²; the
// share of the scar laid in patches (the rest is a burn of god mode's, `burn_at`); and the share of the soft tissue
// standing on the scar its burn killed (the scar's mean). (Its third plane's second number is the share of its land
// saturated, `under_share`.)
struct FireAt { burnt: f32, age: f32, flame: f32, length: f32, ash: f32, air: f32, wind: vec2f, cured: f32, rest: f32, crown: f32 }

// A dead stem as tall as the plants that died (`Patch::snag_h`) holds `snag_kg` of walls (snag.wgsl, burn.wgsl):
// `SNAG_KG` at `SNAG_KG_TALL_M` (a stem of about 20 cm and 10 m, from memory), its mass growing with the fourth power
// of its height (a stem's width grows with its height to the 3/2, McMahon 1973, so its mass with height times width
// squared).
const SNAG_KG = 150.0; const SNAG_KG_TALL_M = 10.0;
fn snag_kg(h: f32) -> f32 { return SNAG_KG * pow(max(h, 0.5) / SNAG_KG_TALL_M, 4.0); }

// A dead tree `h` m tall and its shadow cover the map as a disc `DEAD_SPECK` of its height across (a 10 m trunk and
// its shadow cover about 4 m²): the specks of the dead trees far away (burn.wgsl `dead_far`), and the width by which
// they are drawn one by one near (mark_dead.wgsl `dead_decided`), so the one gives way to the other at one scale.
const DEAD_SPECK = 0.22;
fn dead_seen_w(h: f32) -> f32 { return DEAD_SPECK * h; }

// The dead trees a cell `side` m across of the trees' lattice holds on the mean at `at`, where their walls stand
// `per_m2` stems a m² (walls over `snag_kg`): in clumps `DEAD_CLUMP_M` across (noise stream `DEAD_CLUMP_NOISE`, `1 + DEAD_CLUMP_DEEP`
// times the mean in a clump's heart, `1 - DEAD_CLUMP_DEEP` between them). Near, a cell draws one dead tree at most, with this as its chance
// (mark_dead.wgsl `dead_decided`); far, the specks are as many as those trees (burn.wgsl `dead_far`), so the one gives way
// to the other with the same count.
const DEAD_CLUMP_M = 40.0; const DEAD_CLUMP_NOISE = 97; const DEAD_CLUMP_DEEP = 0.6;
fn dead_in_cell(at: vec2f, per_m2: f32, side: f32) -> f32 {
  // (Mortality is patchy, not all or none: seen from far, a stand of dead trees is mottled, not spotted.)
  let clump = 1.0 + DEAD_CLUMP_DEEP * (2.0 * smoothstep(-EVEN_ONE, EVEN_ONE, noise_turned(at / DEAD_CLUMP_M, DEAD_CLUMP_NOISE)) - 1.0);
  return clump * per_m2 * side * side;
}

// Char, the black of a fresh burn, reflectance, linear (charred litter and soil reflect 3 to 6 % of visible light:
// Smith and Hudak 2005, Roy and others 2010, read).
const CHAR = vec3f(0.022, 0.020, 0.019);
// The char darkens a scar by e^-(months / `CHAR_MONTHS`): wind and rain take a burn's char and ash away within months
// (burn scars of savannas fade in 1 to 3 months, of forests over a year or more: Trigg and Flasse 2000); its bared,
// scorched soil fades by e^-(months / `SCORCHED_MONTHS`) as litter falls on it again.
const CHAR_MONTHS = 3.0; const SCORCHED_MONTHS = 12.0;
// Ash on the ground covers all but e^-1 of it at this much, kg/m²: a layer one grain deep of fine ash, grains of some
// 50 µm at about 2 t/m³ (fine ash is mostly silt-sized: Bodí and others 2014, read; the layer's mass worked out from
// them).
const ASH_HIDES_KG = 0.08;
// The Earth view darkens the plants standing on a fresh scar towards the char by this much (scorched leaves and
// stems, black with soot; they fade with the char as the months pass).
const SCORCHED_COVER = 0.75;

// The planes of the fire's texture (fire.ts), one under the other.
const FIRE_PLANES = 4.0;

// The planes of the fire's texture hold the latest frame's, then the frame before's, `FIRE_PLANES` each: every number is
// an amount (a share of the ground, ash, gas, wind, cured leaves; the shares weigh the ones they multiply), so the frames
// blend by the share between them (`fire.air.z`).
// Plane k of the fire's texture at `at`, blended between the squares' centres and held inside its plane, and between the frames.
fn fire_plane(k: i32, at: vec2f) -> vec4f {
  let n = fire.map.yz;
  let s = clamp(at / fire.map.x, vec2f(0.5), n - 0.5);
  let size = vec2f(n.x, 2.0 * FIRE_PLANES * n.y);
  let latest = textureSampleLevel(fire_tex, fire_sampler, (s + vec2f(0.0, f32(k) * n.y)) / size, 0.0);
  if (fire.air.z >= 1.0) { return latest; }
  return mix(textureSampleLevel(fire_tex, fire_sampler, (s + vec2f(0.0, (f32(k) + FIRE_PLANES) * n.y)) / size, 0.0), latest, fire.air.z);
}

// Plane k of the fire's texture at square `c` (held inside the map), its own numbers, between the frames.
fn fire_texel(k: i32, c: vec2i) -> vec4f {
  let n = vec2i(fire.map.yz);
  let at = clamp(c, vec2i(0), n - 1) + vec2i(0, k * n.y);
  let latest = textureLoad(fire_tex, at, 0);
  if (fire.air.z >= 1.0) { return latest; }
  return mix(textureLoad(fire_tex, at + vec2i(0, i32(FIRE_PLANES) * n.y), 0), latest, fire.air.z);
}

fn fire_at(at: vec2f) -> FireAt {
  let a = fire_plane(0, at);
  let b = fire_plane(1, at);
  let c = fire_plane(2, at);
  return FireAt(a.x, a.y / max(a.x, 1e-6), a.z, a.w / max(a.z, 1e-6), b.x, b.y, b.zw, c.x, c.w, c.z / max(a.x, 1e-6));
}

// The months since the burn of the scar in patches at `at` (`FireAt.rest`), a point of rank `rank` among the patches
// (`burn_rank`: its number and the spread a share read on it takes): of one of the four squares whose centres lie
// about it, drawn by the rank made even (0..1) with the chance of each square's blend weight times its scar in
// patches. So where scars of different ages meet, the point takes one of them, and their meeting is as ragged as the
// patches; a blend of their ages would lay a straight line where the younger one's char fades. Two squares' ages meet
// over the rank's spread, no less than `SCAR_MIXED` (`under_share`): a wide zone where the two burns' marks mix. Where no
// square holds a scar there, its age is `fallback`.
fn scar_age(at: vec2f, rank: vec2f, fallback: f32) -> f32 {
  let s = at / fire.map.x - 0.5;
  let c = vec2i(floor(s));
  let f = fract(s);
  var t: array<vec4f, 4>;
  var w = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  for (var k = 0; k < 4; k++) {
    t[k] = fire_texel(0, c + vec2i(k % 2, k / 2));
    w[k] *= fire_texel(2, c + vec2i(k % 2, k / 2)).w;
  }
  let total = w.x + w.y + w.z + w.w;
  // (No square holds a scar about the point: the age of the square's own scar, never none, which would read as fresh char.)
  if (total <= 1e-6) { return fallback; }
  // The rank made even, and its spread in the same units (the slope of `smoothstep` there).
  let even = smoothstep(-EVEN_ONE, EVEN_ONE, rank.x);
  let u = clamp((rank.x + EVEN_ONE) / (2.0 * EVEN_ONE), 0.0, 1.0);
  let spread = max(max(rank.y, SCAR_MIXED) * 6.0 * u * (1.0 - u) / (2.0 * EVEN_ONE), 1e-6) * total;
  var age = 0.0;
  var below = 0.0;
  for (var k = 0; k < 4; k++) {
    // The share of the point the rank draws square k by: past the squares before it and short of it.
    let past = select(smoothstep(-spread, spread, even * total - below), 1.0, k == 0);
    below += w[k];
    let short = select(smoothstep(-spread, spread, even * total - below), 0.0, k == 3);
    age += (past - short) * t[k].y / max(t[k].x, 1e-6);
  }
  return age;
}

// A square's burnt share lies in patches with ragged edges, from `BURN_PATCH_M` across down to the pixel (ragged.wgsl
// `meet_noise`, noise stream `BURN_NOISE`): a fire runs where its fuel joins and stops at gaps, so its scar is a
// mosaic of burnt and spared ground (Turner and others 1994). A point is burnt where its patches' number lies under
// the level of the burnt share of the dry ground (ragged.wgsl `share_level`), so the drawn share is the square's at
// every zoom and, where it falls to none, thins to none.
const BURN_PATCH_M = 600.0; const BURN_NOISE = 91;

// The patches' number at point `at` seen at `e` m a pixel, and the spread a share read on it takes (`meet_noise`).
// Seen from far (a pixel `PATCH_FAR_E.x` to `.y` m, none nearer) its edges are soft, as a burn thins out: the spread of a
// share read on it is no less than `PATCH_FAR_SPREAD`.
const PATCH_FAR_E = vec2f(0.5, 4.0); const PATCH_FAR_SPREAD = 0.3;
fn burn_rank(at: vec2f, e: f32) -> vec2f {
  let r = meet_noise(at, e, BURN_PATCH_M, BURN_NOISE);
  return vec2f(r.x, max(r.y, PATCH_FAR_SPREAD * ease(PATCH_FAR_E.x, PATCH_FAR_E.y, e)));
}

// How far burn k's mean growth has reached when its edge reaches `at`, m (burns.ts `reachAt`): the least over the
// places it grew from of the ellipse of semi-axes t along the wind and its breadth times t across it, its centre its
// lead times t downwind of the place.
fn burn_time(k: i32, at: vec2f) -> f32 {
  let g = fire.burns[k * BURN_VEC4S];
  let n = i32(fire.burns[k * BURN_VEC4S + 2].x);
  let c = g.z;
  let q = 1.0 - c * c;
  var least = 1e9;
  for (var j = 0; j < SEEDS; j++) {
    if (j >= n) { break; }
    let pair = fire.burns[k * BURN_VEC4S + 3 + j / 2];
    let d = at - select(pair.xy, pair.zw, j % 2 == 1);
    let u = dot(d, g.xy);
    let v = g.x * d.y - g.y * d.x;
    least = min(least, (-u * c + sqrt(u * u * c * c + q * (u * u + v * v / (g.w * g.w)))) / q);
  }
  return least;
}

// A burn of god mode's edge is ragged by `BURN_RAGGED` of how far it reached (no less than `BURN_RAGGED_LEAST_M`), in
// patches from `BURN_EDGE_M` across down to the pixel (noise stream `BURN_EDGE_NOISE`): a fire's edge runs out along
// its fuel and stops at gaps. A point takes the burns of the squares about it blended between their centres, read
// about a point moved by `BURN_WARP` of a side along noise `BURN_WARP_M` across (streams `BURN_WARP_NOISE` and the next), so a
// burn that ends at a square's edge ends on a winding, ragged fringe.
const BURN_RAGGED = 0.45; const BURN_RAGGED_LEAST_M = 20.0; const BURN_EDGE_M = 120.0; const BURN_EDGE_NOISE = 95;
const EDGE_STREAK = 2.0; const EDGE_STREAK_E = vec2f(1.0, 6.0); const BURN_SOFT = 0.2; const BURN_WARP = 0.3; const BURN_WARP_M = 900.0; const BURN_WARP_NOISE = 96;
