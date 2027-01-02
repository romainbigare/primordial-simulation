// Plants drawn from rendered models (web/textures/trees.png, models.png, web/textures/SOURCES.md):
// broad-leaved trees, conifers and bushes as the map sees them, lit from the north-west. Trees fill one layer each,
// smaller models a quarter of a layer (tex.wgsl). Each stands on the bottom middle of its frame. A mark of a kind draws one of
// its form's sprites (its own draw picks which), fitted to its height and canopy; its leaves
// take its kind's colour in the season (the sprite's lightness about its own leaves' mean, sprites.wgsl `model_leaf`:
// so its leaves are its kind's colour on the mean, as the field far away counts them), its wood keeps the
// model's bark; a thin crown has fewer leaves (covering as much as its leaves close), and only the season takes
// leaves off it: its sprays fall and show its bare twin (sprites.wgsl `bare_of`: the same tree rendered without its
// leaves) under them.

// Conifer silhouettes are narrower at their projected height; the fit keeps their leaf area and reach.
const CONIFER_SLENDER = 0.8;
// A tree's shadow darkens the ground by `CROWN_SHADOW` (draw.wgsl); a bush's by this share of that.
const BUSH_SHADOW = 0.39;
// A crown's leaves are lit as a dome (crowns.wgsl `dome_tone`, as its speck far away is) whose middle lies `CROWN_MID`
// of its sprite's height down from its top and which reaches `CROWN_HALF` of that height up and down and the sprite's
// half width across (measured on the sprites: the crown takes their upper four fifths).
const CROWN_MID = 0.42; const CROWN_HALF = 0.42;
// A crown's own leaves show from this many pixels across, fully from the second (`model_plant`).
const LEAF_GRAIN_PX = vec2f(5.0, 10.0);
const CROWN_DOME_PX = vec2f(4.0, 8.0);
// The topmost leaf sprays face the warm key. Inner sprays see the sky
// through the crown. The baked palm already contains its folded faces.
const CROWN_SKY = vec3f(0.42, 0.68, 0.90);
const CROWN_KEY = vec3f(1.57, 1.35, 0.88);
const CROWN_TIP = vec3f(0.19, 0.148, 0.041);

// A plant draws a family from its genes (form.ts `formOf`), its growing site and its own stable draws
// (plant.wgsl). Height sets the growth stage. A tree whose grown walls hold less than SOFT_WOOD
// of its dry mass is a giant herb (style.ts `grownWalls`), with the same transition as `plant_of`.
const SOFT_WOOD = 0.6; const SOFT_MIX = 0.1;
// A tree reaches its mature shape within this share either side of its family's usual height.
const MATURITY_SPREAD = 0.3;
const CONE_YOUNG_M = 9.0; const PINE_YOUNG_M = 12.0;
// A poplar is drawn as a young one under this height, m: a sapling's leaves are as large as a grown tree's, a tenth of
// its height across, not a hair's breadth of it, so they show at the size it is drawn, not as a smooth green bar.
const COLUMN_YOUNG_M = 14.0;
// A palm is drawn as a young one (a wide crown on a short trunk) under this height, m: its crown is as wide as it will
// be well before its trunk is as tall as it will be, which is of the order of the height of a grown palm's crown.
const PALM_YOUNG_M = 10.0;
const BUSH_DRY = vec2f(0.33, 0.66); const BUSH_MIX = 0.2;
// The share of an umbrella crown's trees of the driest ground's kinds that are quiver, Joshua, cactus or euphorbia trees.
const QUIVER_MOST = 0.25;
// The share of the umbrella crowns that are acacias (the rest baobabs and the like), and of the driest ground's trees
// the share that are columnar cacti and euphorbias (the rest quiver and Joshua trees).
const ACACIAS = 0.6; const SUCCULENTS = 0.5;
// How tender to frost a kind's soft plants are for tree ferns: none of them under the first, all from the second to the
// third, none again over the fourth (a fully tender kind's soft plants are of the warm lowlands, a hardy kind's are not
// ferns).
const FERNS = vec4f(0.1, 0.3, 0.5, 0.8);
// The share of a soft kind's plants that are tree ferns: as wet as its ground is, as lightly tender as `FERNS`.
fn fern_share(q: Plant) -> f32 { return (1.0 - q.dry) * smoothstep(FERNS.x, FERNS.y, q.tender) * (1.0 - smoothstep(FERNS.z, FERNS.w, q.tender)); }
// Height range, m, over which tender broadleaf trees in humid forest take the spreading crowns
// of the canopy. Each tree makes the transition at its own height as it outgrows the understory.
const RAINFOREST_M = vec2f(5.0, 12.0); const RAINFOREST_DRY = vec2f(0.35, 0.65);
// The emergent silhouette belongs only to trees already this tall, m; it changes no plant size.
const EMERGENT_M = vec2f(20.0, 30.0); const EMERGENT_SHARE = 0.55;
// A soft-stemmed, moisture-adapted understory plant may be a tree fern.
const UNDERSTORY_M = vec2f(4.0, 9.0); const TROPICAL_FERN_SHARE = 0.55;
// The woody kind's wet and dry genes describe its adapted habitat. The site keeps the
// strand distinct; monthly rain and cover do not reroll the plant's model.
const WET_FORM = vec2f(0.05, 0.5); const MOIST_FORM_BASE = 0.4;
fn humid_forest(q: Plant) -> f32 {
  let moisture = mix(MOIST_FORM_BASE, 1.0, smoothstep(WET_FORM.x, WET_FORM.y, q.wet));
  return moisture * (1.0 - smoothstep(RAINFOREST_DRY.x, RAINFOREST_DRY.y, q.dry)) * (1.0 - q.salt);
}
// The rainforest set holds a kapok, a basin giant, a banyan and a vine crown, in that order.
const RAINFOREST_GIANT = 1; const RAINFOREST_OTHER = 2;
const KAPOK_SHARE = 0.33;
// Two mature canopy families share the stand. The giant model is reserved for tall individuals.
fn rainforest_set(q: Plant) -> vec2i {
  let emergent = EMERGENT_SHARE * smoothstep(EMERGENT_M.x, EMERGENT_M.y, q.h);
  if (shore_draw(q.r) < emergent) { return vec2i(RAINFOREST_FROM + RAINFOREST_GIANT, 1); }
  return select(vec2i(RAINFOREST_FROM + RAINFOREST_OTHER, RAINFOREST_N - RAINFOREST_OTHER), vec2i(RAINFOREST_FROM, 1), succulent_draw(q.r) < KAPOK_SHARE);
}
// On a low sea shore the first six round sprites are the two spreading island trees, each
// seen from three sides (sprites.json). They fill gaps below the humid forest canopy.
const ISLAND_VIEWS = 6;
// Palms take this share of the warm strand, from deep soil to thin exposed ground.
// Of those, three in four have the arched fronds of a coconut, the rest are fan and date palms.
const STRAND_PALMS = vec2f(0.85, 0.95);
const STRAND_COCO = 0.75;
// A young palm builds a broad crown before the trunk rises (Tomlinson 1990). The curved
// coconut trunk shows from a shorter height in metres than the tall date palm's.
const COCO_YOUNG_M = 3.8;
fn palm_set(stage: f32, coconut: bool) -> vec2i {
  if (stage < select(PALM_YOUNG_M, COCO_YOUNG_M, coconut)) { return vec2i(PALM_YOUNG_FROM, PALM_YOUNG_N); }
  return select(vec2i(PALM_FROM, PALM_N), vec2i(COCO_FROM, COCO_N), coconut);
}
// Succulents (cacti, euphorbias, othonnas, quiver trees) are plants of hot deserts, killed by −7 to −10 °C (barrel
// cacti about −7 °C, the saguaro near −9 °C: from memory): of a kind's plants drawn tender (`tender_draw`), the share
// that are succulents rises from 0 to 1 as its tenderness (form.ts `Form.tender`) rises over `SUCCULENT_TENDER`, a
// frost gene from about 263 K to 264 K (form.ts `BY_FROST`, `TENDER_SPANS`); the rest of the driest ground's tender
// bushes are a dry scrub, and its umbrella crowns acacias and baobabs. Nor do they stand on wet ground or under a forest's
// crowns: the share falls away from deserts and exposed shallow sites (mark_plant.wgsl `desert_share`).
const SUCCULENT_TENDER = vec2f(0.97, 1.0);
fn succulent_share(q: Plant) -> f32 {
  let tender = smoothstep(SUCCULENT_TENDER.x, SUCCULENT_TENDER.y, q.tender);
  if (tender <= 0.0 || q.wades > 0.0) { return 0.0; }
  return tender * desert_share(cover.corner.xy + q.at, q.exposed);
}
fn model_set(q: Plant) -> vec2i {
  let u = set_draw(q.r);
  let frost_tender = q.tender > 1.0 - tender_draw(q.r);
  let family = family_draw(q.r);
  if (q.design != TREE) {
    if (!under_edge(q.dry, BUSH_DRY.y, BUSH_MIX, u)) {
      if (!frost_tender) { return vec2i(STEPPE_FROM, STEPPE_N); }
      if (succulent_share(q) <= 1.0 - succulent_draw(q.r)) { return vec2i(SEARSIA_FROM, SEARSIA_N); }
      return select(vec2i(OTHONNA_FROM, OTHONNA_N), vec2i(CACTUS_FROM, CACTUS_N), family < 0.5);
    }
    if (!under_edge(q.dry, BUSH_DRY.x, BUSH_MIX, u)) { return select(vec2i(STEPPE_FROM, STEPPE_N), vec2i(SEARSIA_FROM, SEARSIA_N), frost_tender); }
    return select(vec2i(HEATH_FROM, HEATH_N), vec2i(SHRUB_FROM, SHRUB_N), frost_tender);
  }
  if (under_edge(q.wood, SOFT_WOOD, SOFT_MIX, u)) {
    if (!frost_tender) { return vec2i(BAMBOO_FROM, BAMBOO_N); }
    // Tender, soft-stemmed plants of dry, open ground can carry water in a fleshy column.
    if (q.dry > 1.0 - u && succulent_share(q) > 1.0 - succulent_draw(q.r)) { return vec2i(SUCCULENT_FROM, SUCCULENT_N); }
    var fern = fern_share(q);
    if (q.h < UNDERSTORY_M.y && q.tender > FERNS.x && q.dry < RAINFOREST_DRY.y) {
      let understory = 1.0 - smoothstep(UNDERSTORY_M.x, UNDERSTORY_M.y, q.h);
      let moisture = smoothstep(WET_FORM.x, WET_FORM.y, q.wet);
      let tender = smoothstep(FERNS.x, FERNS.y, q.tender);
      fern = max(fern, TROPICAL_FERN_SHARE * humid_forest(q) * moisture * tender * understory);
    }
    if (fern > 1.0 - u) { return vec2i(FERN_FROM, FERN_N); }
    return select(vec2i(CORDYLINE_FROM, CORDYLINE_N), vec2i(CYCAD_FROM, CYCAD_N), family < q.tender);
  }
  // Swamp trees keep their own root heights. Salt water favours mangrove prop roots
  // (Tomlinson 1986), fresh water and frost favour the flared feet of bald cypress.
  let marine = frost_tender && shore_draw(q.r) < q.salt;
  if (q.wades > 0.0 && q.wet > 1.0 - u) {
    return select(vec2i(CYPRESS_FROM, CYPRESS_N), vec2i(MANGROVE_FROM, MANGROVE_N), marine);
  }
  let stage = q.h / (1.0 + MATURITY_SPREAD * (2.0 * family - 1.0));
  if (q.wades > 0.0 && q.dry > 1.0 - u && frost_tender) { return palm_set(stage, false); }
  let strand = frost_tender && q.wades <= 0.0 && 1.0 - family < q.salt;
  let palms = mix(STRAND_PALMS.x, STRAND_PALMS.y, q.exposed);
  if (strand && u < palms) { return palm_set(stage, u < palms * STRAND_COCO); }
  // The rest of the strand shares the broadleaf canopy with the forest behind it.
  let f = select(ROUND, i32(q.form + 0.5), !strand && q.sure > 1.0 - u);
  if (f == CONE) { return select(vec2i(CONIFER_FROM, CONIFER_N), vec2i(SPRUCE_YOUNG_FROM, SPRUCE_YOUNG_N), stage < CONE_YOUNG_M); }
  if (f == COLUMN) {
    if (q.sheds > 1.0 - shed_draw(q.r)) { return vec2i(BIRCH_FROM, BIRCH_N); }
    return select(vec2i(COLUMN_FROM, COLUMN_N), vec2i(COLUMN_YOUNG_FROM, COLUMN_YOUNG_N), stage < COLUMN_YOUNG_M);
  }
  if (f == TIERED) { return select(vec2i(PINE_FROM, PINE_N), vec2i(PINE_YOUNG_FROM, PINE_YOUNG_N), stage < PINE_YOUNG_M); }
  if (f == UMBRELLA) {
    if (QUIVER_MOST * smoothstep(0.5, 1.0, q.dry) * succulent_share(q) > 1.0 - u) { return select(vec2i(QUIVER_FROM, QUIVER_N), vec2i(SUCCULENT_FROM, SUCCULENT_N), family < SUCCULENTS); }
    return select(vec2i(UMBRELLA_FROM, UMBRELLA_N), vec2i(ACACIA_FROM, ACACIA_N), family < ACACIAS);
  }
  if (f == PALM) { return palm_set(stage, false); }
  if (frost_tender && q.h > RAINFOREST_M.x && q.dry < RAINFOREST_DRY.y) {
    let canopy = smoothstep(RAINFOREST_M.x, RAINFOREST_M.y, q.h);
    if (family < humid_forest(q) * canopy) { return rainforest_set(q); }
  }
  if (f == LOBED) { return vec2i(LOBED_FROM, LOBED_N); }
  return vec2i(ROUND_FROM, select(ROUND_N, ISLAND_VIEWS, strand));
}

// The sprite plant q is drawn from, its width and height on the map, m, how many times as dense as the sprite its
// cover is drawn (more than once where it is narrower than covers its crown's ground: `dense_cover`), and how many
// plants its mark draws (`k`, `clump_one`) with their feet how far about its own, m (`spread`).
struct ModelFit { s: i32, choices: vec2i, w: f32, h: f32, dense: f32, k: f32, spread: f32 }

// A mark holds `area` m² of leaf silhouettes before overlap, as the field counts them (lattices.ts
// `marksOf`). Divide by the sprite's measured fill to find the area of the boxes its plants need.
// A tree stands at its projected height. Round the number of stems to the nearest fit at the
// sprite's natural aspect and let the crowns share the width. For a sparse single tree, keep the
// narrower of its crown and its natural silhouette, thinning the leaves instead of pinching the trunk.
// A bush is spread over the ground, so its width sets both dimensions.
// A young tree with a wide mark must not become a horizontal smear
// once the clump has reached its stem limit. Excess area goes into density.
const CROWN_WIDTH_LIMIT = 1.14;
fn fit_sprite(q: Plant, s: i32, choices: vec2i) -> ModelFit {
  let conifer = (s >= CONIFER_FROM && s < CONIFER_FROM + CONIFER_N) ||
    (s >= SPRUCE_YOUNG_FROM && s < SPRUCE_YOUNG_FROM + SPRUCE_YOUNG_N) ||
    (s >= PINE_FROM && s < PINE_FROM + PINE_N) || (s >= PINE_YOUNG_FROM && s < PINE_YOUNG_FROM + PINE_YOUNG_N);
  let slender = select(1.0, mix(1.0, CONIFER_SLENDER, q.exposed), conifer);
  let aspect = model_h(s) / (model_w(s) * slender);
  let area = 0.25 * PI * q.d * q.d * q.closed;
  let height = min(select(BUSH_DEEP * q.d, STAND * q.h, q.design == TREE), q.up);
  let boxes = area / max(model_fill(s), 1e-6);
  let stems = boxes * aspect / max(height * height, 1e-6);
  let tree = q.design == TREE;
  let k = clamp(select(ceil(stems), floor(stems + 0.5), tree), 1.0, CLUMP_MOST);
  let each = boxes / k;
  let h = select(min(height, sqrt(each * aspect)), height, tree);
  let least = select(0.0, min(q.d, h / aspect), tree && k == 1.0);
  let tilt = abs(q.lean.x) * h;
  let fitted = min(max(least, each / max(h, 1e-6)), 2.0 * (q.reach - tilt));
  let w = select(fitted, min(fitted, CROWN_WIDTH_LIMIT * h / aspect), s < TREES);
  // Space the stems by the area of the boxes. Crowns may overhang the disc of stems,
  // but even the outermost crown and its foot must stay inside the lattice.
  let room = q.reach - max(0.5 * w + tilt, foot_rise(s) * (h + clump_rise(h, k, q.up)));
  let spread = select(0.0, clamp(room, 0.0, sqrt(boxes / PI)), k > 1.0);
  // Layers account for both the width needed by a sparse tree and crowns at the reach limit.
  let layers = area / max(ink_fill(s) * w * h, 1e-6);
  let most = select(1e3, THIN_DENSE_MOST, s < TREES && aspect > THIN_ASPECT);
  return ModelFit(s, choices, w, h, min(layers, k * most), k, spread);
}

fn model_fit(q: Plant) -> ModelFit {
  let pick = model_set(q);
  let s = pick.x + min(i32(fract(q.r.y * 7.13) * f32(pick.y)), pick.y - 1);
  return fit_sprite(q, s, pick);
}

// The tallest stem has at most this extra headroom under the last row the pixel can read.
const CLUMP_HEIGHT = 0.20;
fn clump_rise(h: f32, k: f32, up: f32) -> f32 {
  return select(0.0, min(CLUMP_HEIGHT * h, max(up - h, 0.0)), k > 1.0);
}

// Stagger the stems across the clump by the golden ratio. Each has its own light,
// facing, size and sprite. Each draw's three shares use ten bits each.
const CLUMP_DRAW_MASK = 1023u;
const CLUMP_PLANT_STEP = 0.61803398875; const CLUMP_LIGHT = 0.14;
// The narrowest crown as a share of its fitted width.
const CLUMP_NARROW = 0.72;

// Plant q drawn from `fit` (`model_fit`) and its sprite's fit: the i-th plant of its clump, from the north, each on
// its own foot at a place of its own draw inside the clump's crown (its draws north to south in as many bands as it
// has plants, so drawn in this order the nearer stand over the farther, as the marks do, cover.wgsl `lattice`),
// drawn whole from its foot (`model_plant`, `model_shadow`).
struct ClumpOne { q: Plant, fit: ModelFit }
fn clump_one(q: Plant, fit: ModelFit, i: i32) -> ClumpOne {
  if (fit.k <= 1.0) { return ClumpOne(q, fit); }
  let x = lowbias(vec2i(i, i32(q.r.y * 65536.0)), i32(q.r.x * 65536.0));
  let u = vec3f(vec3u(x, x >> 10u, x >> 20u) & vec3u(CLUMP_DRAW_MASK)) / f32(CLUMP_DRAW_MASK);
  let rise = clump_rise(fit.h, fit.k, q.up);
  let rank = (i + min(i32(q.r.x * fit.k), i32(fit.k) - 1)) % i32(fit.k);
  // Balance height around the mark's mean. Cycle the family's views from the
  // parent's pick so adjacent stems do not draw the same silhouette.
  let h = fit.h + rise * (2.0 * f32(rank) / (fit.k - 1.0) - 1.0);
  let width = fit.w * mix(CLUMP_NARROW, 1.0, u.z);
  let candidate = fit.choices.x + (fit.s - fit.choices.x + i) % fit.choices.y;
  // A different view must not extend below the original sprite's foot box.
  let s = select(fit.s, candidate, foot_rise(candidate) <= foot_rise(fit.s));
  // A rotated view can be narrower and a foreground stem shorter.
  // Keep its own aspect within the parent box, including for its shadow.
  let w = select(width, min(width, CROWN_WIDTH_LIMIT * h * model_w(s) / model_h(s)), s < TREES);
  // A tall plant can already reach the last row the pixel reads. Fit the clump's
  // feet in the remaining space so its northern crowns keep their tops.
  let north = min(fit.spread, max(q.up - fit.h - rise, 0.0));
  let y = mix(-north, fit.spread, (f32(i) + u.x) / fit.k);
  var one = q;
  let across = 2.0 * fract(f32(i) * CLUMP_PLANT_STEP + q.r.x + (u.z - 0.5) / fit.k) - 1.0;
  one.at += vec2f(sqrt(max(fit.spread * fit.spread - y * y, 0.0)) * select(across, -across, q.r.z < 0.5), y);
  one.rgb *= 1.0 + CLUMP_LIGHT * (2.0 * u.y - 1.0);
  one.r = u;
  // The top leans at most as far as the clump's box allows.
  one.lean.x *= (2.0 * u.x - 1.0) * fit.h / max(h, 1e-6);
  // Preserve each stem's fitted leaf area as its box and sprite fill change.
  let dense = fit.dense / fit.k * fit.w * fit.h * ink_fill(fit.s) / max(w * h * ink_fill(s), 1e-6);
  return ClumpOne(one, ModelFit(s, fit.choices, w, h, dense, 1.0, 0.0));
}

// A texel's cover `a` of sprite s drawn `dense` times as dense: the share of `dense` layers of it that a ray meets, so a
// sprite held narrower than its crown (by its height or its reach, `model_fit`) still covers its crown's ground, as the
// field far away counts it (lattices.ts `marksOf`), and is not squeezed. A tree's then shows where that passes a half
// (its mips keep the share of its texels that show, detail-worker.ts `keepShown`), so a crown of fine leaves far away
// keeps its cover and its edge and does not fade into a haze of half-covered texels. The edge is as wide as the cover
// changes over a pixel: where a texel spans `m` pixels its cover (read linearly) climbs by `1 / m` a pixel across a texel's
// step, so the band the edge passes over is `TREE_EDGE_PX / m` either way of a half, which is a pixel wide at any
// magnification (the alpha-test sharpening of Castaño 2010, with the derivative worked out from the sprite's scale, as
// no derivative of a read in the marks' loops is allowed): crisp, not stepped by texels; and at most `TREE_EDGE` either
// way, from a texel a pixel or smaller. A sprite `px` pixels across shows its cover so only from `SHARP_PX`.y pixels, not
// at all under `.x`: there its mip is a texel or two across, its cover there is its share of the box, and a share pushed
// past a half fills the whole box (a narrow young tree drawn as a solid bar).
const TREE_EDGE = 0.25; const TREE_EDGE_PX = 0.5; const SHARP_PX = vec2f(3.0, 6.0);
fn dense_cover(s: i32, a: f32, dense: f32, px: f32) -> f32 {
  let d = layered_cover(a, dense);
  if (s >= TREES) { return d; }
  let edge = min(TREE_EDGE, TREE_EDGE_PX / max(model_magnified(s, 1.0 / px), 1.0));
  return mix(d, smoothstep(0.5 - edge, 0.5 + edge, d), ease(SHARP_PX.x, SHARP_PX.y, px));
}

// The bare twin of sprite s (sprites.wgsl `bare_of`) at `uv` of its content, at `g` of it a pixel; none where it has
// none.
fn bare_texel(s: i32, uv: vec2f, g: f32) -> vec4f {
  if (s >= TREES || bare_of(s) < 0) { return vec4f(0.0); }
  return model_texel(bare_of(s), uv, g);
}

// A bare twin's texels across its quarter of a layer of models.png.
const TWIN_SIDE = 256.0;
// How many texels of its twin a pixel spans, from which the twigs' extra density shows (none under the first, all from the second).
const TWIG_TEXELS = vec2f(0.5, 2.0);
// How many times as dense a bare twin's twigs are drawn at `g` of its content a pixel: a twin with fewer twigs than
// `TWIN_COVER` (a birch's, whose model has few of the real crown's fine twigs) is drawn that much denser once a
// pixel spans several of its texels, as a whole crown of fine twigs is seen from afar as a haze, not as its few branches.
fn thin_twigs(s: i32, g: f32) -> f32 {
  let twin = bare_of(s);
  let thin = clamp(TWIN_COVER / max(model_fill(twin), 1e-3), 1.0, 3.0);
  return mix(1.0, thin, ease(TWIG_TEXELS.x, TWIG_TEXELS.y, g * TWIN_SIDE * model_w(twin)));
}

// Facing the other way swaps the asymmetric branches, including their shadows. The light
// on the crown stays in world space.
fn facing(uv: vec2f, q: Plant) -> vec2f {
  return vec2f(select(uv.x, 1.0 - uv.x, q.r.z < 0.5), uv.y);
}

// Without a separate winter sprite, only the leafy part of each texel can
// fall. Use the same material boundary for its colour and its cast.
fn retained(s: i32, green: f32, left: f32) -> f32 {
  if (s < TREES && bare_of(s) < 0) { return mix(1.0, left, green); }
  return left;
}

// Plant q drawn from its model sprite `fit` (`model_fit`) at p, e m a pixel: its colour
// (linear) and cover; none where it does not reach. Its leafy sprite keeps the share of its leaves left this season in
// sprays (`SPRAYS` across the sprite) that fall whole, over its bare twin. Its stem's foot (tex.wgsl `foot_rise`)
// stands on its foot; standing in liquid, on the bed, and each of its texels under the surface by its own height
// (tex.wgsl `model_height_m`) is seen through the liquid (style.wgsl `seen_in_liquid`).
fn model_plant(q: Plant, fit: ModelFit, p: vec2f, e: f32) -> vec4f {
  let s = fit.s; let w = fit.w; let h = fit.h;
  let lean = q.lean.x * h;
  let up = q.at.y - p.y;
  let pose = vec2f((p.x - q.at.x - lean * up / h) / w + 0.5, 1.0 - up / h - foot_rise(s));
  let uv = facing(pose, q);
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec4f(0.0); }
  let kept = smoothstep(-0.12, 0.12, q.left - (0.5 + 0.5 * noise(uv * SPRAYS + 17.0 * q.r.xz, 150).x));
  var bare = vec4f(0.0);
  if (kept < 1.0) { bare = bare_texel(s, uv, e / w); if (bare.a > 0.0) { bare.a = min(bare.a * thin_twigs(s, e / w), 1.0); } }
  var t = model_texel(s, uv, e / w);
  // Folded palms carry their own mesh roots down to the anchor.
  let palm = in_set(s, PALM_FROM, PALM_N) || in_set(s, COCO_FROM, COCO_N) || in_set(s, PALM_YOUNG_FROM, PALM_YOUNG_N);
  if (q.design == TREE && q.wades <= 0.0 && s < TREES && !palm) {
    t = buttress(t, uv, w, h, e, q.r, foot_rise(s));
  }
  let leafy = leaf_fraction(t.rgb);
  let a = dense_cover(s, t.a, fit.dense, w / e) * retained(s, leafy, kept);
  if (a + bare.a <= 0.0) { return vec4f(0.0); }
  let lum = dot(t.rgb, LUMA);
  // Its leaves' own light and dark show from `LEAF_GRAIN_PX`.x pixels across, fully from `.y`: a smaller crown is its
  // leaves' mean lit as a dome, so a wood seen from afar reads as its crowns and their groups, not as the sprites'
  // speckle.
  let leaf_lum = mix(model_leaf(s), lum, ease(LEAF_GRAIN_PX.x * e, LEAF_GRAIN_PX.y * e, w));
  // Its dome's light shows from `CROWN_DOME_PX`.x pixels across, fully from `.y`: smaller, a crown is lit by its group
  // of crowns alone (crowns.wgsl `canopy_grain`), as one sprite lit and shaded in a few pixels reads as speckle.
  let dome = 1.0 + ease(CROWN_DOME_PX.x * e, CROWN_DOME_PX.y * e, w) * (dome_tone(vec2f(2.0 * pose.x - 1.0, (uv.y - CROWN_MID) / CROWN_HALF)) - 1.0);
  // Sunlit sprays take warm direct light and the shaded side takes the blue of the open sky.
  let direct = spray_light(q.rgb, leaf_lum / max(model_leaf(s), 1e-4) * dome);
  // Keep the cool underside and the yellow leading edge of a folded frond.
  // The seasonal field controls the mean colour and the distant crown.
  let summer = smoothstep(0.0, 0.06, q.rgb.g - q.rgb.r);
  let close = ease(LEAF_GRAIN_PX.x * e, LEAF_GRAIN_PX.y * e, w);
  let paint = select(0.56, 0.94, palm);
  let local = leaf_lum / max(model_leaf(s), 1e-4);
  let lit = smoothstep(0.57, 1.57, dome * (0.56 + 0.44 * local));
  let tip = smoothstep(1.58, 2.55, local * dome);
  let side = select(close * summer, 0.0, palm);
  let pigment = mix(direct, t.rgb * mix(dome, 1.0, paint), paint * summer * close);
  let leaf = mix(pigment, pigment * mix(CROWN_SKY, CROWN_KEY, lit) + CROWN_TIP * tip, side);
  // The leafy sprite's sprays over the bare twin, its part under the liquid at its foot seen through it.
  let under = bare.a * (1.0 - a);
  let own = t.rgb * (OWN_LEAF / max(model_leaf(s), 1e-4));
  let rgb = (mix(select(t.rgb, own, tinted(s) == 0.0), leaf, leafy * tinted(s)) * a + bare.rgb * under) / (a + under);
  if (q.wades <= 0.0) { return vec4f(rgb, a + under); }
  return vec4f(seen_in_liquid(rgb, q.wades, model_height_m(s, uv, e / w, up, h), e / MAP_VIEW.y), a + under);
}

// Where a stem meets the ground, the sky's light is shut out on every side but one: the ground under and about its foot
// is darker than its cast shadow (ambient occlusion): `CONTACT_SHADE` dark under the stem's round base, the ground point
// `v` m from its foot, fading out from half the stem's reach `most` m to it.
const CONTACT_SHADE = 0.8;
fn contact_shade(v: vec2f, most: f32) -> f32 { return CONTACT_SHADE * (1.0 - smoothstep(0.5 * most, most, length(v))); }
// A tree's stem reaches at most this share of its height from its foot (a stem is about 1/40 of its height across, and
// its root flare twice that: from memory).
const STEM_REACH = 0.03;
// The foot has a narrow dark seam and a wider cool hollow under the crown.
// Both follow the stem even where the projected canopy is several metres away.
const ROOT_HALO = vec2f(0.36, 0.21);
const ROOT_OFFSET = vec2f(0.046, 0.012);
const ROOT_DEPTH = 0.42;
fn root_shadow(v: vec2f, w: f32, h: f32, e: f32) -> f32 {
  let size = max(1e-5, min(w, h));
  let hollow = length((v / size - ROOT_OFFSET) / ROOT_HALO);
  let seam = length(v / vec2f(0.19, 0.072)) / size;
  let depth = ROOT_DEPTH * (1.0 - smoothstep(0.0, 1.0, hollow));
  return as_thing(size, e) * mix(depth, CONTACT_SHADE, 1.0 - smoothstep(0.24, 1.0, seam));
}

// The shadow of plant q drawn from its model sprite `fit` at p, e m a pixel: its sprite cast on the ground (`cast_of`)
// from where its stem meets what it falls on: the ground at its foot, or the surface of the liquid it stands in, where
// its stem shows out of it (`seen_in_liquid`): the map's view (water.wgsl `MAP_VIEW`) draws it the cosine of the depth
// north of the foot. Its leafy sprite's as many of its sprays as are left, over its bare twin's, a bush's lighter
// (`BUSH_SHADOW`). On land, its stem's contact shade (`contact_shade`) at its foot. How dark it makes the ground, 0..1.
// Its edge is soft, the softer the higher the texel it falls from: the sun is a disc half a degree across, so a texel `z`
// m up blurs its shadow over about 0.036 z under a 15 degree sun, and a crown's edge lets light through between its
// leaves. Blurred over `SHADOW_BLUR` of its sprite at its foot to `SHADOW_SOFT` at its top, at least a pixel, and laid
// as the share of its layers a ray meets (`layered_cover`), not edged as a crown is seen, so it fades out. Filtered cards already preserve leaf coverage. Limit how many layers can close
// their gaps, and let light through the thinner, sunlit sprays. The trunk and roots stay opaque.
// A big crown is a cloud of leafy sprays, wider than the sprite's outline of it, and lit through from a low sun its
// shadow spreads: it is laid `SHADOW_WIDE` times its sprite's width (canopy.ts `shadowWidths`). A small tree's shadow
// keeps its own shape. Each pair: for a small crown, `SMALL_CROWN_M` wide and narrower, and for a big one,
// `BIG_CROWN_M` and wider; between them as `crown_big`.
const CROWN_LAYERS = vec2f(1.02, 1.46);
const CROWN_LAYER_LIMIT = 1.78;
const LEAF_TRANSMISSION = 0.37;
const SHADOW_BLUR = 0.016;
const SHADOW_SOFT = vec2f(0.053, 0.15); const SHADOW_WIDE = vec2f(1.0, 1.5);
const SMALL_CROWN_M = 3.0; const BIG_CROWN_M = 8.0;
// How big a crown `w` m wide is, 0 (small) to 1 (big).
fn crown_big(w: f32) -> f32 { return smoothstep(SMALL_CROWN_M, BIG_CROWN_M, w); }
// One of the pairs above for a crown `big` big.
fn by_crown(pair: vec2f, big: f32) -> f32 { return mix(pair.x, pair.y, big); }
// The cast of plant q drawn from sprite `fit`.
fn model_cast(q: Plant, fit: ModelFit) -> Cast {
  return cast_of(fit.h, by_crown(SHADOW_WIDE, crown_big(fit.w)) * fit.w, q.lean.x * fit.h, q.reach / (1.0 + SHADOW_SOFT.y));
}
fn model_shadow(q: Plant, fit: ModelFit, p: vec2f, e: f32) -> f32 {
  let v = p - q.at + vec2f(0.0, MAP_VIEW.y * q.wades);
  let c = model_cast(q, fit);
  let foot = foot_rise(fit.s);
  var dark = 0.0;
  let uv = facing(plant_cast_uv(c, v), q);
  let big = crown_big(fit.w);
  let height = saturate(1.0 - uv.y);
  let g = max(max(e / max(c.w, 1e-6), e * ACROSS_LIGHT / max(c.long, 1e-6)), mix(SHADOW_BLUR, by_crown(SHADOW_SOFT, big), height));
  // Across a filtered texel the part outside the image sees open sky.
  // Apply this fraction after layering so even a dense crown ends softly.
  let pad = 0.5 * min(g, SHADOW_SOFT.y);
  let edge = min(uv, vec2f(1.0) - uv);
  if (all(edge > vec2f(-pad))) {
    let weight = smoothstep(vec2f(-pad), vec2f(pad), edge);
    let at = vec2f(saturate(uv.x), clamp(uv.y * (1.0 - foot), 0.0, 1.0 - foot - BASE_ROW));
    let t = model_texel(fit.s, at, g);
    let leafy = leaf_fraction(t.rgb);
    let spray = dot(t.rgb, LUMA) / max(model_leaf(fit.s), 1e-4);
    let through = LEAF_TRANSMISSION * leafy * smoothstep(0.48, 1.62, spray);
    let layers = min(CROWN_LAYER_LIMIT, by_crown(CROWN_LAYERS, big) * fit.dense);
    var kept = layered_cover(t.a, layers) * (1.0 - through);
    if (q.left < 1.0) {
      kept *= retained(fit.s, leafy, q.left);
      kept += bare_texel(fit.s, at, g).a * (1.0 - kept);
    }
    dark = CROWN_SHADOW * kept * weight.x * weight.y;
  }
  if (q.wades <= 0.0) {
    dark = max(dark, root_shadow(v, fit.w, fit.h, e));
  }
  return select(BUSH_SHADOW, 1.0, q.design == TREE) * dark;
}

// Scale evergreen leaves to the mean light of their species.
const OWN_LEAF = 0.11;

fn tinted(s: i32) -> f32 {
  return select(1.0, 0.0, in_set(s, CACTUS_FROM, CACTUS_N) || in_set(s, SUCCULENT_FROM, SUCCULENT_N) || in_set(s, STEPPE_FROM, STEPPE_N));
}

// Whether sprite s is of the set of `n` sprites from `first`.
fn in_set(s: i32, first: i32, n: i32) -> bool { return s >= first && s < first + n; }

// Buttress roots splay from the stem into the contact hollow. The ground
// occludes the base between the ridges. A short fan also breaks the straight
// lower edge of a trunk whose source card ends exactly at the ground plane.
const ROOT_RADIUS = 0.18; const ROOT_RISE = 0.108;
const ROOT_BARK = vec3f(0.122, 0.049, 0.034);
const ROOT_SKY = vec3f(0.029, 0.018, 0.039);
fn buttress(card: vec4f, uv: vec2f, w: f32, h: f32, e: f32, draw_of: vec3f, foot: f32) -> vec4f {
  let span = min(w, h);
  let up = (1.0 - foot - uv.y) * h / (ROOT_RISE * span);
  let across = (uv.x - 0.5) * w / (ROOT_RADIUS * span);
  if (abs(across) > 1.0 || up > 1.0 || up < 0.0) { return card; }
  let scale = as_thing(ROOT_RADIUS * span, e);
  let phase = across * (2.6 + 2.4 * up) + draw_of.x;
  let ridge = abs(fract(phase) - 0.5) * 2.0;
  let reach = (1.0 - up) * (1.0 - up);
  let x = abs(across) + 0.38 * ridge * reach;
  let sink = 0.03 + 0.19 * abs(across) + 0.18 * ridge;
  let soft = max(0.04, e / (ROOT_RISE * span));
  let body = (1.0 - smoothstep(0.13, 0.13 + soft, x - 0.84 * reach)) * (1.0 - up);
  let keep = smoothstep(sink - soft, sink + soft, up);
  let colour = mix(ROOT_BARK, ROOT_SKY, saturate(ridge + 0.25 * across));
  let a = max(body, card.a);
  let bark = mix(colour, card.rgb, card.a * smoothstep(0.0, 0.83, up));
  return mix(card, vec4f(bark, a * keep), scale * (1.0 - smoothstep(0.86, 1.0, abs(across))));
}
