// The herbs' sward: their plants thicker and thinner by up to `SWARD` of their mean over tufts of `SWARD_M`; they cover
// the share of the ground their leaves close by the cover's light law (canopy.ts `Paint`, view/src/stands.rs `plants`),
// so a thin sward lets the ground show through. Its tone varies by up to `TUFT_TONE` over the tufts and by up to `SWATH`
// over swathes of `SWATH_M`, as far as its images do not show them.
const SWARD = 0.45; const SWARD_M = 0.35;
// Under the trees' crowns the sward is in their shade: darker by up to `SWARD_SHADE` as they close over it.
const SWARD_SHADE = 0.35;
// The sward's tussocks (`sward`). Near, they melt into the sward's own detail (its tiles, tufts and blades) as they
// grow from `TUSSOCK_NEAR_PX`.x to `.y` pixels across: a speck that wide reads as a flat round stamp.
const TUSSOCK_M = 0.8; const TUSSOCK_LIT = 0.6; const TUSSOCK_STREAM = 270; const TUSSOCK_NEAR_PX = vec2f(4.0, 8.0);
// Seen from farther, a sward's tussocks, bushes and bare specks still show as specks `SPECK_LEAST_PX` pixels across
// at least, lit by `TUSSOCK_FAR_LIT` of a crown's light as they grow past twice a tussock (each such speck the mean of
// the tussocks and the bare ground about it), and none past `SPECK_MOST_M`: a sward or a stand never reads as one
// even wash at the middle zooms.
const SPECK_LEAST_PX = 3.0; const TUSSOCK_FAR_LIT = 0.25;
const TUFT_TONE = 0.15; const SWATH = 0.18; const SWATH_M = 3.0; const SWARD_STANDS_NEAR = 0.5;
// A sward whose red over its green passes from `STRAW_HUE.x` to `.y` is straw: its grass is drawn dry.
const STRAW_HUE = vec2f(0.85, 1.1);
// A sward that covers up to `TUFTS_THICK.x` of the ground is drawn as tufts alone, from `.y` on as its tile.
const TUFTS_THICK = vec2f(0.4, 0.75);
// Where a sward's tufts are too small to show (detail_grass.wgsl `tufts_seen`), its open ground lies between patches from
// `SWARD_PATCH_M` across down to the pixel (`sward`), noise streams from `SWARD_PATCH_STREAM`.
const SWARD_PATCH_M = 1.5; const SWARD_PATCH_STREAM = 470;
// Under the blades drawn near, the sward's tiles show this light (the ground between the blades in their shade).
const BLADE_GROUND = 0.6;
// The blades show from `BLADE_SEEN_E.y` m a pixel, fully from `.x` in.
const BLADE_SEEN_E = vec2f(0.004, 0.012);
// Swathes and blades show as detail this size, m (`shows_at`): none where a pixel takes 1 m or more, where they would
// read only as noise.
const SWATH_DETAIL_M = 1.33;
// Reeds: herbs on soaked ground (from `REED_WET`) and on the shore of standing or running water, out to `REED_BAND_M`
// m from its edge (its height over the water's level over the slope), stand dense (`REED_FILL` of the ground), their colour
// times `REED_TINT`, their blades standing up in their tile (detail_grass.wgsl `grass_hexes`).
const REED_WET = 0.85; const REED_BAND_M = 5.0; const REED_FILL = 0.95; const REED_TINT = vec3f(0.75, 0.8, 0.45);
// Reeds are the herbs' own plants: they stand dense as far as the herbs are there to make them, fully where the herbs
// cover `REED_HERBS` of the ground; a trace of herbs makes a trace of reeds, not a belt.
const REED_HERBS = 0.1;
// A set of tufts drawn one by one (detail_grass.wgsl `sward_tufts`): its first sprite and how many (sprites.wgsl), and a
// second set (its first and how many) that the share `other` of its tufts are drawn from, each by its own draw; its
// lattice's cell, m, the share of a tuft's box its blades cover and how many times as tall as wide the box is (measured
// on the sprites), the cells south of its own a tuft reaches up into (its height), its stream of the world's random
// numbers (and the next), and its shadow (how dark, its middle how many widths down the sun, how many times the tuft's
// own size). The sward's tufts in cells `TUFT_CELL_M` m wide. The tall herbs of the wet edge (`wet_edge`) stand near
// as clumps of their own sprites, their box's cover and shape the first sprite's (`sprite_tufts`): reeds and cattails
// in cells `REED_CELL_M` m wide, straw-olive (`REED_STEM` of the way to `REED_STRAW` from the sward's colour), over a
// longer shadow, the cattails as many as the liquid stands deep over their ground, to all of them from `CATTAIL_M`
// (cattails hold the flooded shallows, reeds the margin above them: from memory); rushes and sedges in cells
// `RUSH_CELL_M` m wide on soaked ground off the water's edge; both on `REED_STANDS` of a clump's cells (so their stems
// stand apart), in clumps with a soft edge over noise `REED_CLUMP_M` across, about `REED_CLUMPS` of the ground they
// hold (tall marsh grasses grow 1.5 to 3 m tall in clonal clumps, rushes and sedges 0.5 to 1.5 m: from memory).
struct Tufts { first: i32, n: i32, other: vec2i, others: f32, cell_m: f32, covers: f32, aspect: f32, south: i32, k: i32, shadow: vec3f }
const TUFT_CELL_M = 0.08; const TUFT_COVERS = 0.14; const TUFT_ASPECT = 0.81; const TUFT_SOUTH = 2; const TUFT_SHADOW = vec3f(0.3, 0.25, 1.0);
const REED_CELL_M = 0.9; const REED_SOUTH = 6; const REED_SHADOW = vec3f(0.4, 0.5, 1.3); const CATTAIL_M = 0.3;
const REED_STRAW = vec3f(0.42, 0.38, 0.17); const REED_STEM = 0.8;
const RUSH_CELL_M = 0.2; const RUSH_SOUTH = 7; const RUSH_SHADOW = vec3f(0.35, 0.4, 1.2);
const REED_CLUMP_M = 2.5; const REED_CLUMPS = 0.4; const REED_CLUMP_EDGE = 0.25; const REED_STANDS = 0.5;
fn grass_tufts() -> Tufts { return Tufts(TUFT_FROM, TUFT_N, vec2i(TUFT_FROM, TUFT_N), 0.0, TUFT_CELL_M, TUFT_COVERS, TUFT_ASPECT, TUFT_SOUTH, 170, TUFT_SHADOW); }
// The tufts of the set of `n` sprites from `first`, the share `others` of them of the set `other`, measured on its first
// sprite (sprites.wgsl).
fn sprite_tufts(first: i32, n: i32, other: vec2i, others: f32, cell_m: f32, south: i32, k: i32, shadow: vec3f) -> Tufts {
  return Tufts(first, n, other, others, cell_m, model_fill(first), model_h(first) / model_w(first), south, k, shadow);
}
// Reeds, and cattails as deep as liquid `depth` m stands over their ground.
fn reed_tufts(depth: f32) -> Tufts {
  return sprite_tufts(REED_FROM, REED_N, vec2i(CATTAIL_FROM, CATTAIL_N), ease(0.0, CATTAIL_M, depth), REED_CELL_M, REED_SOUTH, 172, REED_SHADOW);
}
fn rush_tufts() -> Tufts { return sprite_tufts(RUSH_FROM, RUSH_N, vec2i(RUSH_FROM, RUSH_N), 0.0, RUSH_CELL_M, RUSH_SOUTH, 176, RUSH_SHADOW); }
// Ferns: the herbs on wet ground in the crowns' shade (as soaked as the ground and as closed as the crowns over it,
// where no reeds stand) stand near as ferns (tex.wgsl, sprites.wgsl `FERN_FROM`), as the soil's floor there is one of
// ferns (detail_soil.wgsl `soil_detail`): `FERN_STANDS` of the herbs' cover, in cells `FERN_CELL_M` m wide (ferns of
// shaded wet woods stand 0.5 to 1.5 m tall in loose clumps: from memory), their box's cover and shape the sprite's.
const FERN_STANDS = 0.6; const FERN_CELL_M = 0.8; const FERN_SOUTH = 2; const FERN_SHADOW = vec3f(0.4, 0.35, 1.2);
fn fern_tufts() -> Tufts { return sprite_tufts(FERN_FROM, FERN_N, vec2i(FERN_FROM, FERN_N), 0.0, FERN_CELL_M, FERN_SOUTH, 174, FERN_SHADOW); }
// How much the herbs at a place over `b` under crowns closing `canopy` of it, where reeds stand as `reeds`, are ferns.
fn ferns_of(b: Beneath, canopy: f32, reeds: f32) -> f32 { return min(canopy, 1.0) * b.soaked * (1.0 - reeds); }
// How much a place over `b` holds the tall herbs of the wet edge, on soaked ground and in the water's edge band
// (`REED_WET`, `REED_BAND_M`): x the band's, y the soaked ground's, as far as it is flat (all under the slope
// `REED_FLAT.x`, rise over run, none from `.y`: a soaked slope drains, the rushes hold the seeps and the flats); their
// larger is the place's (`reed_place`).
const REED_FLAT = vec2f(0.05, 0.15);
fn wet_edge(b: Beneath) -> vec2f {
  let slope = length(b.slope);
  return vec2f(ease(REED_BAND_M, 0.0, b.over / max(slope, 1e-3)), ease(REED_WET, 1.0, b.soaked) * ease(REED_FLAT.y, REED_FLAT.x, slope));
}
fn reed_place(b: Beneath) -> f32 { let w = wet_edge(b); return max(w.x, w.y); }
// How much reeds stand at a place that holds them as `place`, where the herbs cover `herbs` of the ground (`REED_HERBS`):
// one rule far and near.
fn reeds_of(place: f32, herbs: f32) -> f32 { return place * ease(0.0, REED_HERBS, herbs); }
// Flowering ground is broken into colonies, then into groups of whole plants.
// The simulated herb field uses this lattice. See detail_filler.wgsl for the understory.
// The area and colour below are the broad mean when individual plants no longer resolve.
const FLOWER_COLONY_M = 6.0; const FLOWER_CELL_M = 0.86;
const FLOWER_AREA = 0.14; const FLOWER_MEAN = vec3f(0.19, 0.26, 0.085);
const FLOWER_FILL = vec2f(0.57, 1.0);
const FLOWER_COLONY_STREAM = 71; const FLOWER_STEM_STREAM = 72;
fn flowers_at(e: f32, bloom: f32, petal: vec3f) -> vec4f {
  let cell = lat_axes(FLOWER_CELL_M, vec2f(0.0));
  let colony = noise_turned(vec2f(cell.i) * (FLOWER_CELL_M / FLOWER_COLONY_M), FLOWER_COLONY_STREAM);
  let chance = saturate(bloom * max(0.0, 1.0 + 1.4 * colony * shows_at(FLOWER_COLONY_M, e)));
  let average = vec4f(mix(FLOWER_MEAN, petal, 0.12), FLOWER_AREA * chance);
  let detail = as_thing(FLOWER_CELL_M, e);
  if (detail <= 0.0) { return average; }
  let x = lowbias(cell.i, FLOWER_STEM_STREAM);
  let pick = f32(x & 255u) / 256.0;
  let show = ease(pick, pick + 0.08, chance);
  var plant = vec4f(0.0);
  if (show > 0.0) {
    let span = mix(FLOWER_FILL.x, FLOWER_FILL.y, f32((x >> 8u) & 31u) / 31.0);
    let jitter = vec2f(f32((x >> 13u) & 255u), f32((x >> 21u) & 255u)) / 255.0;
    let local = (cell.f - (1.0 - span) * jitter) / span;
    if (all(local >= vec2f(0.0)) && all(local <= vec2f(1.0))) {
      plant = flower_heads(local, e / (FLOWER_CELL_M * span), lowbias_mix(x), petal);
    }
  }
  let a = vec2f(average.a * (1.0 - detail), plant.a * show * detail);
  return vec4f((average.rgb * a.x + plant.rgb * a.y) / max(a.x + a.y, 1e-5), a.x + a.y);
}
// Alpine flowering herbs form coloured colonies, with small heads in cells fixed to the ground. Their mean is used
// where the heads are too small to resolve. The altitude is above the sea, not above the world origin.
const ALPINE_FLOWER_HEIGHT = vec2f(500.0, 1000.0);
const ALPINE_COLONY_M = 48.0; const ALPINE_HEAD_CELL_M = 0.3; const ALPINE_HEAD_R = vec2f(0.085, 0.11);
const ALPINE_BLOOM_GAIN = 5.0; const ALPINE_HEAD_CHANCE = 0.72; const ALPINE_HEAD_MEAN = 0.4; const ALPINE_HEAD_COLOUR = 0.4;
// Ease a head's presence at a sparse patch's edge so a change in cover cannot cut a hard line through its petals.
const ALPINE_CHANCE_EDGE = 0.08;
const ALPINE_VIOLET = vec3f(0.20, 0.07, 0.70); const ALPINE_GOLD = vec3f(0.95, 0.55, 0.025); const ALPINE_WHITE = vec3f(0.95, 0.92, 0.8);
const ALPINE_BLUE = vec3f(0.30, 0.56, 0.90);
const ALPINE_LEAF = vec3f(0.055, 0.24, 0.035); const ALPINE_TURF = vec3f(0.10, 0.30, 0.05);
const ALPINE_TURF_COVER = 0.55; const ALPINE_TURF_M = 3.0;
