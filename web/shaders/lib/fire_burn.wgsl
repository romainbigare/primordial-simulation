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
// The flaming zone behind a front is `FLAME_DEPTH` flame lengths deep, and no less than `FLAME_DEPTH_LEAST` m: a front's
// depth is its speed times the time a fuel flames, about a flame's length in grass and litter (Byram 1959, Anderson
// 1969, read), and a crown fire's flames stand as deep as the stand is tall (Alexander and Cruz 2012, read). The plants
// in it burn.
const FLAME_DEPTH = 1.5; const FLAME_DEPTH_LEAST = 4.0;
fn flame_depth(length: f32) -> f32 { return max(FLAME_DEPTH * length, FLAME_DEPTH_LEAST); }
