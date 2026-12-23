// What a fire leaves on the ground and does to the plants (lib/burn.wgsl, lib/mark_living.wgsl, lib/mark_dead.wgsl;
// the burning ground of fire_ground.wgsl reads `dry_at` alone): the scar, its age and ash, and the dead walls of it. The
// burn's own path is lib/fire_burn.wgsl.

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
