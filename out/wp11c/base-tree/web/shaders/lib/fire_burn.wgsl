// The burn of god mode at `at` (of those on its square, the one it lies deepest inside), seen at `e` m a pixel: how far
// inside its burnt land the point lies, m (less than 0: outside; -1e9 where none lies), the spread of that over the
// pixel's patches, m, whether its front still moves there (1) or the square's share has been taken (0), its flames'
// length, m, the months since it burnt, the share of the soft tissue on its land it killed (the burn's own), and the
// ash on the land burnt of its square, kg/m² (the square's own, not blended with the squares about it), its flare, the
// depth of its flaming band, m, and the heat of its embers (1 fresh, cooling to 0: burns.ts `heat`).
struct BurnAt { inside: f32, soft: f32, live: f32, length: f32, age: f32, crown: f32, ash: f32, flare: f32, band: f32, heat: f32 }
fn burn_at(at: vec2f, e: f32) -> BurnAt { return burn_by(at, e, false); }
// The same burn as the plates shown were drawn of it: the front where it stood when their version began (the one arrival, `burn_time`
// and the ragged edge, read at the reach the plates were drawn at). Where the plates are drawn it is `burn_at`.
fn burn_at_ground(at: vec2f, e: f32) -> BurnAt { return burn_by(at, e, true); }
fn burn_by(at: vec2f, e: f32, ground: bool) -> BurnAt {
  var out = BurnAt(-1e9, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  // (No burn lies on the four squares about the point: none is read.)
  if (fire.map.x <= 0.0 || dot(fire_plane(3, at), vec4f(1.0)) <= 0.0) { return out; }
  let w = vec2f(ragged(at, e, BURN_WARP_M, 3, BURN_WARP_NOISE), ragged(at, e, BURN_WARP_M, 3, BURN_WARP_NOISE + 1));
  // (The limits of the squares about the point blend between their centres: a square's limit falls away to its edge, so where a
  // burn ends at a square's edge the fringe is the raggedness below, not a cut along the square.)
  let sp = at / fire.map.x + BURN_WARP * w - 0.5;
  let sc = vec2i(floor(sp));
  let sf = fract(sp);
  let limits = mix(mix(fire_texel(3, sc), fire_texel(3, sc + vec2i(1, 0)), sf.x), mix(fire_texel(3, sc + vec2i(0, 1)), fire_texel(3, sc + vec2i(1, 1)), sf.x), sf.y);
  // (Its ash blended between the squares' centres, as the core's scar's is: a square's own would end at its edge in a
  // straight line.)
  let ash = fire_plane(1, at).x / max(fire_plane(0, at).x, 1e-6);
  // (The edge's patches are drawn out along the wind, `EDGE_STREAK` times as long as wide: a fire's edge runs out in tongues.)
  let way = normalize(fire.burns[0].xy + vec2f(1e-4, 0.0));
  // (Only from far: close, an unburnt island is a small, irregular patch, not a stretched shape.)
  let streak = mix(1.0, EDGE_STREAK, ease(EDGE_STREAK_E.x, EDGE_STREAK_E.y, e));
  let n = meet_noise(vec2f(dot(at, way) / streak, dot(at, vec2f(-way.y, way.x))), e, BURN_EDGE_M, BURN_EDGE_NOISE);
  for (var k = 0; k < BURNS; k++) {
    let t = limits[k];
    if (t <= 0.0) { continue; }
    let play = fire.burns[k * BURN_VEC4S + 1];
    let reach = select(play.x, fire.burns[k * BURN_VEC4S + 3 + SEEDS / 2].y, ground);
    let limit = min(reach, t);
    let scale = BURN_RAGGED * max(limit, BURN_RAGGED_LEAST_M);
    let inside = limit - burn_time(k, at) - scale * n.x;
    let more = fire.burns[k * BURN_VEC4S + 2];
    // (A square's flames go on over its flaming band after its front has taken its share.)
    if (inside > out.inside) { out = BurnAt(inside, max(scale * n.y + 0.5 * e, BURN_SOFT * scale), select(0.0, 1.0, play.x < t + more.z), play.w, play.y, play.z, ash, more.y, more.z, fire.burns[k * BURN_VEC4S + 3 + SEEDS / 2].x); }
  }
  return out;
}

// Under an impact's bowl and the blanket of ground it threw out (to `BLANKET_RADII` crater radii, the core's
// `edit/impact.rs`) nothing is left to burn: the plants are buried and cleared, the ground is fresh rubble. How far the
// point `at` lies under them, 0..1, of the burns that have a hot reach (`hot_at`, the crater's radius): its edge eased
// over `BLANKET_EDGE` of the radii and ragged by `BLANKET_RAGGED` of them (noise stream `BLANKET_NOISE`), seen at `e` m a pixel.
const BLANKET_RADII = 2.5; const BLANKET_EDGE = 0.4; const BLANKET_RAGGED = 0.3; const BLANKET_NOISE = 450;
fn blanket_at(at: vec2f, e: f32) -> f32 {
  var under = 0.0;
  for (var k = 0; k < BURNS; k++) {
    let more = fire.burns[k * BURN_VEC4S + 2];
    if (more.w <= 0.0) { continue; }
    var d = 1e9;
    for (var j = 0; j < SEEDS; j++) {
      if (j >= i32(more.x)) { break; }
      let pair = fire.burns[k * BURN_VEC4S + 3 + j / 2];
      d = min(d, length(at - select(pair.xy, pair.zw, j % 2 == 1)));
    }
    let reach = BLANKET_RADII * more.w * (1.0 + BLANKET_RAGGED * ragged(at, e, 0.5 * more.w, 3, BLANKET_NOISE));
    under = max(under, 1.0 - smoothstep(reach * (1.0 - BLANKET_EDGE), reach, d));
  }
  return under;
}

// Hot ground (fire.ts `play`'s `hot`, an impact's floor): within the hot reach of a burn of god mode's places the
// ground itself is hot, hottest at its middle and falling to none at the reach, the reach ragged by up to
// `HOT_RAGGED` of itself in patches a quarter of it across (noise stream `HOT_NOISE`), so the hot ground ends in
// broken tongues, not a circle; it cools as burns.ts `heat` tells (bright when fresh, a dark crust after about a day).
// How hot the ground at `at` is, 0..1, and how much of it lies under melt (0..1), seen at `e` m a pixel. The melt sheet
// of an impact fills the middle of the floor out to `MELT_SHARE` of its reach (Grieve and Cintala 1992: melt pools in
// the deep middle and as patches on the floor), its edge ragged by `MELT_RAGGED` of itself in patches `MELT_PATCH` of the
// reach across (noise stream `HOT_NOISE` + 5) and eased over `MELT_EDGE` of it; the floor about it is pulverised rock.
const HOT_RAGGED = 0.35; const HOT_NOISE = 430;
const MELT_SHARE = 0.5; const MELT_RAGGED = 0.35; const MELT_PATCH = 0.12; const MELT_EDGE = 0.3;
fn hot_at(at: vec2f, e: f32) -> vec2f {
  var most = 0.0;
  var melt = 0.0;
  for (var k = 0; k < BURNS; k++) {
    let more = fire.burns[k * BURN_VEC4S + 2];
    if (more.w <= 0.0 || fire.burns[k * BURN_VEC4S + 3 + SEEDS / 2].x <= 0.0) { continue; }
    var d = 1e9;
    for (var j = 0; j < SEEDS; j++) {
      if (j >= i32(more.x)) { break; }
      let pair = fire.burns[k * BURN_VEC4S + 3 + j / 2];
      d = min(d, length(at - select(pair.xy, pair.zw, j % 2 == 1)));
    }
    if (d >= (1.0 + HOT_RAGGED) * more.w) { continue; }
    let reach = more.w * (1.0 + HOT_RAGGED * ragged(at, e, 0.25 * more.w, 3, HOT_NOISE));
    let x = clamp(d / max(reach, 1e-3), 0.0, 1.0);
    let heat = (1.0 - x * x) * (1.0 - x * x) * fire.burns[k * BURN_VEC4S + 3 + SEEDS / 2].x;
    let edge = MELT_SHARE * (1.0 + MELT_RAGGED * ragged(at, e, MELT_PATCH * more.w, 4, HOT_NOISE + 5));
    most = max(most, heat);
    melt = max(melt, heat * (1.0 - smoothstep((1.0 - MELT_EDGE) * edge, (1.0 + MELT_EDGE) * edge, x)));
  }
  return vec2f(most, melt / max(most, 1e-6));
}

// The longest flames of the burns of god mode, m (none: 0).
fn longest_burn() -> f32 {
  var most = 0.0;
  for (var k = 0; k < BURNS; k++) { most = max(most, fire.burns[k * BURN_VEC4S + 1].w); }
  return most;
}

// The share of a point in the burnt land of burn `b` (`burn_at`).
fn burnt_by(b: BurnAt) -> f32 { return smoothstep(-b.soft, b.soft, b.inside); }

// The level of the burnt share `share` of the land at `at` among the patches (ragged.wgsl `share_level`): saturated
// ground does not burn (its fuel is wet; the core's burnt share leaves its wet share out), so the share fills the dry
// ground (`fire_plane`'s wet share) alone, as much of it as the core burnt.
fn burnt_level(share: f32, at: vec2f) -> f32 { return share_level(share / max(1.0 - fire_plane(2, at).y, 1e-6)); }

// The share of a point of rank `r` (`burn_rank`) in the burnt share `share` of the land at `at` (`burnt_level`), as
// if none of it were saturated (the caller takes the saturated ground out, `dry_at`): eased over no less than
// `SCAR_MIXED` of the rank either way, a wide zone where a fire's edge broke into burnt and spared ground (burn.wgsl
// `burnt_floor` draws it as islands), not a cut line.
const SCAR_MIXED = 0.12;
fn under_share(r: vec2f, share: f32, at: vec2f) -> f32 {
  if (share <= 0.0) { return 0.0; }
  let w = max(r.y, SCAR_MIXED);
  return smoothstep(-w, w, burnt_level(share, at) - r.x);
}
// The share of the ground at `at` that can burn: none of the saturated ground (land_soil.wgsl `saturated_at`).
fn dry_at(at: vec2f) -> f32 { return 1.0 - saturated_at(at); }

// A square the core burnt whole (its own share in patches, not blended) is burnt to its edge: the share blended between
// the squares' centres would leave its outer half in spared islands, though the flame ran over all of it. Its edge is
// ragged by up to `WHOLE_RAGGED` of a square's side either way, in patches from `WHOLE_RAGGED_M` across (noise stream
// `WHOLE_NOISE`), and eased in from `WHOLE_FROM` of its share burnt (a square burnt in part keeps its patches).
const WHOLE_RAGGED = 0.25; const WHOLE_RAGGED_M = 500.0; const WHOLE_NOISE = 420; const WHOLE_FROM = vec2f(0.85, 0.98);
fn whole_square(at: vec2f, e: f32) -> f32 {
  let warp = WHOLE_RAGGED * fire.map.x * vec2f(ragged(at, e, WHOLE_RAGGED_M, 3, WHOLE_NOISE), ragged(at, e, WHOLE_RAGGED_M, 3, WHOLE_NOISE + 5));
  // (Its share of the dry land: the caller takes the saturated ground out, `dry_at`.)
  // (Read blended between the squares' centres, not from one square: a burnt square's edge is a slope, not a cut line.)
  let t = fire_plane(2, at + warp);
  return ease(WHOLE_FROM.x, WHOLE_FROM.y, t.w / max(1.0 - t.y, 1e-6));
}

// The scar at `at` of what fire did there `f` (`fire_at`) and the burn of god mode there `b` (`burn_at`), seen at `e`
// m a pixel: the share of the point under it (its share in patches, `under_share`, or the burn's land), how much of it
// is char, ash and scorched soil (0 where none lies there, burn.wgsl `burnt_floor`).
fn scar_of(f: FireAt, b: BurnAt, at: vec2f, e: f32) -> vec4f {
  if (f.burnt <= 0.0) { return vec4f(0.0); }
  // (The patches' rank is read where the square's scar lies in patches, the saturated ground where any scar lies, the
  // scar's age in patches where they hold the point.)
  var rank = vec2f(0.0);
  var patches = 0.0;
  if (f.rest > 0.0) {
    rank = burn_rank(at, e);
    patches = max(under_share(rank, f.rest, at), whole_square(at, e));
  }
  var burn = burnt_by(b);
  if (max(patches, burn) <= 0.0) { return vec4f(0.0); }
  let bare = (1.0 - blanket_at(at, e)) * dry_at(at);
  patches *= bare;
  burn *= bare;
  let scar = max(patches, burn);
  if (scar <= 0.0) { return vec4f(0.0); }
  // (Each part of the scar is as old as its own burn.)
  var age = b.age;
  if (burn <= patches) { age = scar_age(at, rank, f.age); }
  // (The core's ash is per m² of the square's land: it lies on the land burnt, its share of it; on a burn of god mode's
  // land, its own square's.)
  let ash = select(f.ash / max(f.burnt, 1e-6), b.ash, burn > patches);
  return vec4f(scar, exp(-age / CHAR_MONTHS), -expm1(-ash / ASH_HIDES_KG), exp(-age / SCORCHED_MONTHS));
}

// The share of a point under the fresh char of scar `s` (`scar_of`), which scorches the plants standing there.
fn fresh_char(s: vec4f) -> f32 { return s.x * s.y; }

// The flaming zone behind a front is `FLAME_DEPTH` flame lengths deep, and no less than `FLAME_DEPTH_LEAST` m: a front's
// depth is its speed times the time a fuel flames, about a flame's length in grass and litter (Byram 1959, Anderson
// 1969, read), and a crown fire's flames stand as deep as the stand is tall (Alexander and Cruz 2012, read). The plants
// in it burn.
const FLAME_DEPTH = 1.5; const FLAME_DEPTH_LEAST = 4.0;
fn flame_depth(length: f32) -> f32 { return max(FLAME_DEPTH * length, FLAME_DEPTH_LEAST); }

// A plant a front of god mode is passing burns: lit by the flames under it by `PLANT_GLOW_LEAST`, and by up to 1 as its
// crown burns (the share of the soft tissue its burn killed), in the flames' colour (`PLANT_GLOW`, linear, added); all
// through the flaming zone behind the front (`flame_depth`) and fading over as far again (a crown flames for under a
// minute, some metres of a front's run: from memory).
const PLANT_GLOW = vec3f(1.0, 0.30, 0.04); const PLANT_GLOW_LEAST = 0.35;

// The depth of the flaming zone behind the front of a burn of god mode `b`, m (`flame_depth`, and as deep as its band).
fn burn_depth(b: BurnAt) -> f32 { return max(flame_depth(b.length), b.band); }

// The share of the plants burning where the front of a burn of god mode `b` passes (`burn_at`).
fn burning_of(b: BurnAt) -> f32 {
  if (b.live <= 0.0) { return 0.0; }
  let depth = burn_depth(b);
  return burnt_by(b) * exp(-max(b.inside - depth, 0.0) / depth);
}

// The low plants on a scar burnt away in its flames grow back by e^-(months / `LOW_REGROW_MONTHS`) (a burnt sward greens
// again within a season: from memory): the field's (burn.wgsl `burnt_field`) and the marks' (mark_living.wgsl `living_decided`).
const LOW_REGROW_MONTHS = 4.0;

// What fire does to the plants where fire did `f` (`fire_at`), its scar is `s` (`scar_of`) and a burn of god mode is
// `b` (`burn_at`): how far soot darkens the living towards the char (`SCORCHED_COVER` of the share under fresh char,
// `fresh_char`, by the share of the soft tissue the burn killed: soot stands as high as the flames and their heat
// reached), the share of the woody plants it killed (`crown_kill`: they stand dead, bare and charred, mark.wgsl
// `living_decided`), the months since it burnt, and how much they burn now (`burning_of`, by how much of their soft
// tissue the burn kills).
fn plant_fire(f: FireAt, s: vec4f, b: BurnAt) -> vec4f {
  // (On a burn of god mode's land, its own share killed.)
  let crown = mix(f.crown, b.crown, burnt_by(b));
  return vec4f(SCORCHED_COVER * fresh_char(s) * crown, crown * s.x, -SCORCHED_MONTHS * log(max(s.w, 1e-30)), burning_of(b) * mix(PLANT_GLOW_LEAST, 1.0, crown));
}

// Living plants of colour `rgb` (premultiplied by `a`) with soot `soot` and burning `burning` on them (`plant_fire`):
// darkened by their soot and lit by their burning, in the field of the cover (burn.wgsl `burnt_field`) and in its marks
// (cover.wgsl, decided once for each by mark.wgsl).
fn burnt_plant(rgb: vec3f, a: f32, soot: f32, burning: f32) -> vec3f { return mix(rgb, CHAR * a, soot) + PLANT_GLOW * a * burning; }

// Dead walls that died within `SAME_BURN_MONTHS` of a square's last burn are that burn's. The core keeps a burn of
// under `EVENT_LEAST` of a patch spread over it, its dead walls too (laws.md 3c); the map stands them on the land the
// burn took: their density at a point under `scar` of a scar (`scar_of`) of the square's share is their patch's mean
// times this. The squares' burns' months are blended between their centres, so walls are a burn's as far as they died
// within `SAME_BURN_MONTHS` of it, none of them from twice that: no line is drawn where the blend passes the limit.
const SAME_BURN_MONTHS = 1.5; const YEAR_MONTHS = 12.0;
fn dead_on_scar(f: FireAt, years: f32, scar: f32) -> f32 {
  if (f.burnt <= 0.0) { return 1.0; }
  return mix(1.0, scar / f.burnt, burn_of(f, years));
}

// The share of dead walls that died `years` ago that the burn of a square's scar killed (`SAME_BURN_MONTHS`): 0 where
// no fire burnt the square. The rest died of something else (a flood), and stand as bare wood, not charred.
fn burn_of(f: FireAt, years: f32) -> f32 {
  if (f.burnt <= 0.0) { return 0.0; }
  return ease(2.0 * SAME_BURN_MONTHS, SAME_BURN_MONTHS, abs(years * YEAR_MONTHS - f.age));
}
