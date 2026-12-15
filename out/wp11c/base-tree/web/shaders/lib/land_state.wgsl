// The state of the ground at a point: the depth of a flood's sheet over it (the live layer draws its water), and of the
// ponds' liquid standing over it and its height over that liquid's surface, m; how wet it is, 0..1; its temperature, K; the snow and ice on it, 0..1, as its cells' share left unmelted
// there (`snow_at` places it), and the snow's depth, m; how readily it sheds its snow (`snow_bares`; `snow_at` reads
// it); and the share of its pores the soil's liquid fills there, 0..1.
struct State { flood: f32, depth: f32, over: f32, wet: f32, t: f32, snow: f32, snow_m: f32, bares: f32, filled: f32 }

// Inside a cell its snow lies first where the ground holds it (`snow_bares`): high ground before low (colder: the air's
// fall with height; over `SNOW_RISE_M` a unit), slopes turned from the sun before those facing it (they melt first;
// `SNOW_SUNNY` a unit of slope toward the light), hollows before knobs (drift fills them; `SNOW_HOLLOW_M` of the
// relief's height a unit). The cell's share `s` covers where this index lies under `SNOW_SPREAD` ln(s / (1 - s)): of
// an index spread about 1 either way (a logistic one), the share s, so as much snow is drawn as the cell holds.
// The index is held softly within `SNOW_BARES_MOST` either way, so a cell's last few hundredths of snow lie nowhere,
// and no snow ends on the straight line where the blended share reaches none (a line through the squares' centres).
const SNOW_RISE_M = 40.0; const SNOW_SUNNY = 2.0; const SNOW_HOLLOW_M = 0.25; const SNOW_SPREAD = 1.0;
const SNOW_BARES_MOST = 3.0;

// How readily the ground of slope `slope` (east, south), `rise` m over its cells' mean and `knob` m over its relief's
// mean (relief.wgsl), sheds its snow: the lower, the longer it keeps it.
fn snow_bares(slope: vec2f, rise: f32, knob: f32) -> f32 {
  return SNOW_BARES_MOST * tanh((SNOW_SUNNY * sunward(slope) + knob / SNOW_HOLLOW_M - rise / SNOW_RISE_M) / SNOW_BARES_MOST);
}
// How far ground of slope `slope` (east, south; rise over run) faces the light, -1..1: its rise toward the light.
fn sunward(slope: vec2f) -> f32 { return clamp(dot(-slope, LIGHT.xy) / length(LIGHT.xy), -1.0, 1.0); }

// Drift fills a gully's broad hollows and the wind strips its spurs (gullies.wgsl `Gullies`): its snow lies as it
// would on ground `SNOW_FOLD_M` m higher at the bottom of its broad hollows (`fold`) and as much lower on their tops,
// and `SNOW_SPUR_M` m more either way from its floors to its spurs (`spur`), so the snow fills them in soft lobes.
const SNOW_FOLD_M = 300.0; const SNOW_SPUR_M = 80.0;
// The height, m, a point's gullies (spur, fold: 0 a floor .. 1 a spur) add to its ground's as its snow reads it.
fn gully_drift(spur: f32, fold: f32) -> f32 { return SNOW_FOLD_M * (1.0 - 2.0 * fold) + SNOW_SPUR_M * (1.0 - 2.0 * spur); }

// A snow line is ragged (ragged.wgsl `meet`): at its margin the snow breaks into drifts in hollows behind knobs, bare
// knobs first, at every scale from `SNOW_PATCH_M` down to the pixel, `SNOW_PATCHY` of the index either way (noise
// stream `SNOW_NOISE`), and lies in its own patches, thinning to none over `SNOW_THIN` of that swing at a patch's
// edge (a drift tapers, the ground showing through the thin snow). The melt moves the cells' share there, so the line
// where the snow melts with height is as ragged.
const SNOW_PATCH_M = 320.0; const SNOW_PATCHY = 2.5; const SNOW_NOISE = 80; const SNOW_THIN = 0.25;
// How far the index of the line the cell's share draws is held from its middle either way: past what the patches and
// the ground's index (`SNOW_BARES_MOST`) reach, so a share near none or all lies as none or all, and the change of the
// line across a pixel stays finite.
const SNOW_LINE_MOST = SNOW_BARES_MOST + 2.0 * SNOW_PATCHY;

// How far a point whose cells hold `share` of their ground under snow and whose ground sheds it as `bares`
// (`snow_bares`) lies past the line its snow ends at, in the index's units (into the snow).
fn snow_past(share: f32, bares: f32) -> f32 {
  let s = clamp(share, 1e-6, 1.0 - 1e-6);
  return clamp(SNOW_SPREAD * log(s / (1.0 - s)), -SNOW_LINE_MOST, SNOW_LINE_MOST) - bares;
}

// The snow at `at`, seen at `e` m a pixel, whose cells hold `share` of their ground under snow, `past` the line its snow
// ends at (`snow_past`), that changing by `px` across a pixel by the cells' share and by `grain` by the ground's index
// (`snow_bares`): 1 where it lies, 0 where not, the pixel's share at its edge. Where the cells' share falls to none
// its index falls steeply (a logarithm), and a zone of `MEET_LEAST_M` as wide as that change would swing the patches
// past all of the index's range: a thin rim of snow far out on bare ground. So the change counts as no more than the
// patches' own swing over that zone (`SNOW_PATCHY`).
fn snow_at(at: vec2f, e: f32, share: f32, past: f32, px: f32, grain: f32) -> f32 {
  if (share <= 0.0 || share >= 1.0) { return share; }
  return meet(at, e, past, SNOW_PATCHY, SNOW_THIN, min(px, SNOW_PATCHY * e / MEET_LEAST_M), grain, SNOW_PATCH_M, SNOW_NOISE);
}
// How much the ground's index (`snow_bares`) changes across a pixel by its relief finer than the tiles, whose height
// changes by `knob_px` m across it: at most the index's whole range.
fn bares_grain(knob_px: f32) -> f32 { return min(knob_px / SNOW_HOLLOW_M, 2.0 * SNOW_BARES_MOST); }

// The height of ground `g`, cut `cut` m deep, over the level of the ponds about it, m (`NO_LIQUID_M`: none about it):
// it counts the more the less of the point is theirs.
fn over_ponds(g: Tiled, cut: f32) -> f32 {
  if (g.water.x <= -NO_LIQUID_M || g.water.y <= 0.0) { return NO_LIQUID_M; }
  return min(max(g.h - cut - g.water.x, 0.0) / g.water.y, NO_LIQUID_M);
}

// How far through the band of shallows round standing liquid a point of ground `g` lies, seen at `e` m a pixel: 0 where
// none stands over the ground drawn, 1 from the open water past the band on (style.wgsl `shore_rim`).
fn through_band(g: Tiled, e: f32) -> f32 {
  if (g.water.y <= 0.0) { return 0.0; }
  return shore_rim(standing(g), length(g.slope), e, LAKE_RIM_M);
}
// The depth of the liquid of the ponds about a point that stands over its ground `g` as drawn, m.
fn standing(g: Tiled) -> f32 { return max(g.water.x - g.h, 0.0) * g.water.y; }

// The depth of the sheet a surge left standing over the ground of height `h` at `at`, m, on ground that rises `slope` (rise
// over run): the level its water stood at (`flood_level`) over that ground, so the sheet ends where its surface meets the
// ground drawn, along every bump, hollow and slope, not along the samples. Where the flooded samples hold the point only in
// part (`FLOOD_REACH` of their weight, ragged by `FLOOD_RAGGED`) the water holds only the hollows, `FLOOD_HOLLOW_M` deeper
// than the samples' depth at most; where they hold less than `FLOOD_REACH.x` the sheet and the wet ground about it fade
// out together (`held`), so no straight edge of the samples' squares shows. Over ground above the surface it is the height
// over it, m, negative, fading to none past the reach; none (`-NO_LIQUID_M`) where no flooded sample holds the point. The
// mud the water lies on is never smooth: its ripples and clods lift and drop the surface over it by `FLOOD_MUD_M` (at the
// sizes `FLOOD_MUD_SIZE_M`), and the swash and the wrack move the line of the water over the ground by `FLOOD_WASH_M` m
// (at the sizes `FLOOD_WASH_SIZE_M`) whatever the ground's slope, and the reach of the samples by `FLOOD_WARP_M`, as far as
// a pixel at `e` m shows them: the line is ragged by metres, not by the centimetres a smooth bank would hold it to.
const FLOOD_SWASH_M = vec2f(0.08, 0.04); const FLOOD_MUD_M = vec2f(0.05, 0.02); const FLOOD_MUD_SIZE_M = vec2f(0.8, 0.25); const FLOOD_HOLLOW_M = 0.8; const FLOOD_REACH = vec2f(0.1, 0.5); const FLOOD_RAGGED = 0.3; const FLOOD_RAGGED_M = 60.0;
const FLOOD_WASH_M = vec3f(3.0, 1.0, 0.3); const FLOOD_WASH_SIZE_M = vec3f(14.0, 4.0, 1.2);
// How far the swash and the wrack move the flood's reach along the ground, m, at the sizes `FLOOD_WARP_SIZE_M`: where the
// ground is flat the line of the water follows the reach of the samples, a smooth curve, and it wanders by this much.
const FLOOD_WARP_M = vec3f(9.0, 2.5, 0.6); const FLOOD_WARP_SIZE_M = vec3f(34.0, 9.0, 2.4);
fn flood_warp(at: vec2f, e: f32) -> vec2f {
  var d = vec2f(0.0);
  for (var k = 0; k < rolled(3); k++) {
    let size = FLOOD_WARP_SIZE_M[k];
    d += FLOOD_WARP_M[k] * shows_at(size, e) * vec2f(noise_far(at, size, 180 + k).x, noise_far(at + 5.31 * size, size, 190 + k).x);
  }
  return d;
}
fn flood_over(at: vec2f, h: f32, slope: f32, e: f32) -> f32 {
  // (Far from the flooded samples the warp, a few metres against their 125 m, would change nothing: it is not drawn.)
  if (flood_level(at).z <= 0.0) { return -NO_LIQUID_M; }
  return flood_surface(flood_level(at + flood_warp(at, e)), at, h, slope, e);
}
// The same where the water's level `f` there (level, mean depth and reach, as `flood_level` gives them) is known: a moving
// flood's (lib/course.wgsl) stands against the ground as a sheet does.
fn flood_surface(f: vec3f, at: vec2f, h: f32, slope: f32, e: f32) -> f32 {
  if (f.z <= 0.0) { return -NO_LIQUID_M; }
  let held = ease(0.0, FLOOD_REACH.x, f.z);
  let reach = ease(FLOOD_REACH.x, FLOOD_REACH.y, f.z + FLOOD_RAGGED * noise(at / FLOOD_RAGGED_M, 17).x);
  // (The swash and the wrack lift and drop the surface by a few centimetres, at every scale from metres to decimetres: the
  // waterline wanders where the ground is smooth.)
  var over = f.x - h + FLOOD_SWASH_M.x * noise(at / 5.0, 110).x + FLOOD_SWASH_M.y * noise(at / 1.3, 111).x;
  for (var k = 0; k < rolled(2); k++) {
    let size = FLOOD_MUD_SIZE_M[k];
    over += FLOOD_MUD_M[k] * shows_at(size, e) * noise_far(at, size, 112 + k).x;
  }
  for (var k = 0; k < rolled(3); k++) {
    let size = FLOOD_WASH_SIZE_M[k];
    over += slope * FLOOD_WASH_M[k] * shows_at(size, e) * noise_far(at, size, 170 + k).x;
  }
  // (Ground the flood's level lies over, but the samples hold in part, is wet ground beside the water, not its edge.)
  let depth = select(over, min(over, f.y + FLOOD_HOLLOW_M) * reach * held, over >= 0.0);
  return depth - FLOOD_WET_M * (1.0 - reach) - NO_LIQUID_M * (1.0 - held);
}
// The ground beside a sheet's edge is wet (soaked and darkened) out to `FLOOD_WET_M` m over its surface, the more the
// nearer, at most `FLOOD_WET` of the way to soaked.
const FLOOD_WET_M = 0.6; const FLOOD_WET = 0.9;
// A sheet this shallow, m, is wet ground, not water: it shows as water from `FLOOD_FILM_M` of depth on.
const FLOOD_FILM_M = 0.15;

// The state at `at`, m from the map's north-west corner, on ground `g` whose bed a channel cuts
// `cut` m deep there (`depth_in`), whose forms the snow lies by stand `form.x` m over their mean and slope `form.yz`
// (the tiles' slope and relief.wgsl `Relief.drift`) and
// whose gullies hold its snow as ground `drift` m higher would (`gully_drift`): the cells' values blended between the
// squares' centres (`cs`), and the laws inside a cell applied at the point; `sheet` is the surge's sheet over the ground there (`flood_over`).
fn state_on(at: vec2f, g: Tiled, cs: Corners, cut: f32, form: vec3f, drift: f32, sheet: f32) -> State {
  // The cells' ground, and the share of it each one's frozen cover covers, blended: the shares, not the depths, so a
  // snowy cell beside a bare one draws its share falling across the space between their centres, not at once along a
  // line where the blended depth reaches what covers all (tanh saturates within a few centimetres).
  // Over land, the land's mean height, temperature and ice (the table's `LAND_ICE` and `VIEW` planes carry them, the open low ground's
  // coastal squares taking the land's nearest: web/src/land-grid.ts `fromLand`); over standing liquid, the cells'.
  let dry = g.water.y <= 0.0 || g.h - cut > g.water.x;
  var ground = vec4f(0.0);
  var covered = 0.0;
  for (var k = 0; k < 4; k++) {
    var c = cell(GROUND, cs.at[k]);
    // A sea's square (its air's fall marked as -(it + 1), web/src/land.ts) gives a dry point the land's numbers.
    if (c.z < 0.0) {
      c.z = -c.z - 1.0;
      if (dry) { let v = cell(VIEW, cs.at[k]); c = vec4f(v.w, v.z, c.z, cell(LAND_ICE, cs.at[k]).x); }
    }
    ground += cs.w[k] * c;
    covered += cs.w[k] * snow_of(c.w, 0.0, 0.0);
  }
  // The liquid standing over the point: its ponds', flat at their levels over the ground under it (laws.md 1.2).
  // The soil's liquid of each cell about it at the point's wetness index, blended through the cells' centres as a
  // B-spline (draw.wgsl `b_spline`): its value and its change are smooth there, as the wet soil's colours switch over a
  // narrow edge of it and would draw any crease of the blend as a straight line along the cells' rows and columns.
  var held = 0.0;
  var pores = 0.0;
  let bs = b_spline(at / land.map.x - 0.5);
  for (var n = 0; n < B_TAPS; n++) {
    let ci = b_texel(bs, n);
    let w = b_weight(bs, n);
    let l = cell(LIQUID, ci);
    let s = cell(SOIL, ci);
    held += w * soil_held(l.w, s.x, s.y, g.twi);
    pores += w * s.x;
  }
  var p: State;
  // The sheet of a surge (`flood_over`, `sheet`), and the ground it wets beyond its edge. Its water is the live layer's
  // (web/src/flood-live.ts, the one path of a flood's water over the land): here it soaks the ground under it.
  let over_flood = sheet;
  p.flood = select(0.0, max(over_flood - FLOOD_FILM_M, 0.0), g.h - cut > 0.0);
  if (g.water.x > -NO_LIQUID_M && g.water.y > 0.0) {
    // Over the ponds' level, the height counts the more the less of the point is theirs, so a shore's fringe fades out
    // within a texel of the pond's last texel; under it, the depth shallows to none across that texel, so where the
    // ground drawn lies under the level past the pond's last texel the shore is a soft edge, not the texels' steps.
    p.depth = max(g.water.x - (g.h - cut), 0.0) * g.water.y;
  } else {
    p.depth = 0.0;
  }
  p.over = over_ponds(g, cut);
  // The ground's surface is as wet as its pores are full (moist soil darkens and a film shines on it only as its pores
  // fill: a soil holding some centimetres of liquid in half-empty pores looks dry), and soaked through under standing
  // liquid, half at `wet_depth` (`Physics::wetness`).
  p.filled = select(0.0, held / pores, pores > 0.0);
  let soaked_by = max(p.depth, p.flood);
  let under = soaked_by / (soaked_by + land.soil.y);
  p.wet = 1.0 - (1.0 - p.filled) * (1.0 - under);
  if (g.h - cut > 0.0) { p.wet = max(p.wet, FLOOD_WET * ease(-FLOOD_WET_M, 0.0, over_flood)); }
  // The ground's temperature is its cell's at the cell's mean height, less the air's fall with height above it.
  p.t = ground.y - ground.z * (g.h - ground.x);
  p.snow = covered * unmelted(p.t, land.shows.x);
  p.snow_m = snow_depth(ground.w, p.t, land.shows.x);
  p.bares = snow_bares(form.yz, g.h - ground.x + drift, form.x);
  return p;
}

// A plant's foot reads the sheet at a pixel no finer than this, m: it is the same sheet but for the mud's centimetres.
const FLOOD_PLANT_E = 1.0;
// The state at `at` on ground `g` as a plant's foot reads it (cover.wgsl), on the tiles' ground (no
// relief finer than them): the water of the point's channel stands over its bed too, and in the whole of the bed its
// floods cut (`channel_at`, widened at its mouth) the liquid is taken as deeper than any plant's roots reach: the core
// stands plants on its cells' land and on their ponds' ground, never in a channel's running water.
fn state_at(at: vec2f, g: Tiled, cs: Corners) -> State {
  let c = channel_at(g, discharge_at(g, at));
  let cut = depth_in(g, c);
  var p = state_on(at, g, cs, cut, vec3f(0.0, g.slope), 0.0, flood_over(at, g.h, length(g.slope), FLOOD_PLANT_E));
  p.depth = max(max(p.depth, cut), select(0.0, NO_LIQUID_M, g.d < c.bed));
  return p;
}
