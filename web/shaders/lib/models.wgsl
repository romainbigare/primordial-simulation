// Plants drawn from rendered models (web/textures/trees.png, models.png; CC0 and CC BY 4.0, web/textures/SOURCES.md):
// broad-leaved trees, conifers and bushes as the map sees them, lit from the north-west, four to a layer of the detail
// texture (tex.wgsl `MODELS_FROM`), each standing on the bottom middle of its quarter. A mark of a kind draws one of
// its form's sprites (its own draw picks which), fitted to its height and canopy; its leaves
// take its kind's colour in the season (the sprite's lightness about its own leaves' mean, sprites.wgsl `model_leaf`:
// so its leaves are its kind's colour on the mean, as the field far away counts them), its wood keeps the
// model's bark; a thin crown has fewer leaves (covering as much as its leaves close), and only the season takes
// leaves off it: its sprays fall and show its bare twin (sprites.wgsl `bare_of`: the same tree rendered without its
// leaves) under them.

// Conifer silhouettes are narrower at their projected height; the fit keeps their leaf area and reach.
const CONIFER_SLENDER = 0.8;
// A tree's shadow darkens the ground by `CROWN_SHADOW` (draw.wgsl); a bush's by this share of that.
const BUSH_SHADOW = 0.3;
// A crown's leaves are lit as a dome (crowns.wgsl `dome_tone`, as its speck far away is) whose middle lies `CROWN_MID`
// of its sprite's height down from its top and which reaches `CROWN_HALF` of that height up and down and the sprite's
// half width across (measured on the sprites: the crown takes their upper four fifths).
const CROWN_MID = 0.42; const CROWN_HALF = 0.42;
// A crown's own leaves show from this many pixels across, fully from the second (`model_plant`).
const LEAF_GRAIN_PX = vec2f(5.0, 10.0);
const CROWN_DOME_PX = vec2f(4.0, 8.0);

// The sprites a plant of q's kind is drawn from, by its numbers (the first and how many). Its family follows its
// kind's genes and local growing conditions. Each plant crosses between families by its own draw (`set_draw`, `under_edge`), so a
// kind whose genes drift changes plant by plant. Height sets the stage of growth and which trees reach the canopy.
// A tree by its crown's form (form.ts `formOf`, as surely as it leads: the rest round): a round
// crown a broad-leaved tree (island trees, oaks, horse chestnuts), of a tender kind, as it reaches the canopy
// (`RAINFOREST_M`) on moist ground, a rainforest's canopy tree on its buttressed foot; a cone a spruce, hemlock or fir
// (young under `CONE_YOUNG_M` m); a column, the seedy pioneer, of a kind that sheds as much as it does, a birch (thin
// leaves are short-lived and shed), else a poplar (young under `COLUMN_YOUNG_M` m); tiers a pine
// (young under `PINE_YOUNG_M` m); an umbrella an acacia or a baobab of warm dry country (Scholes and Archer 1997; the
// share `ACACIAS` of them acacias) and, of the driest ground's kinds, the share `QUIVER_MOST` of them a quiver or
// Joshua tree or a columnar cactus or euphorbia (specialists of the driest deserts, a few of their trees, of a
// fully tender kind: `succulent_share`); lobes a
// willow, a black poplar or a fig; a palm a palm (a kind strongly tender to frost with thick leaves: form.ts
// `FORM_SCORES`; young under `PALM_YOUNG_M` m: a palm has no secondary growth, so it builds its full-width crown near
// the ground for years before its trunk rises, Tomlinson 1990). A bush by how dry its kind's ground (`BUSH_DRY`, over
// `BUSH_MIX`) and how tender to frost it is (each plant by its own draw, `tender_draw`): of ground not dry, a leafy
// shrub of a tender kind and a hardy shrub willow of a hardy one; of middling dry ground a Mediterranean scrub (tender)
// or a yucca (hardy: the cold dry shrublands of the steppe and the Great Plains); of the driest ground a succulent
// (fully tender, `succulent_share`: an othonna, a barrel cactus or a euphorbia), a dry scrub (tender, not as fully) or,
// hardy, a yucca. A tree whose grown plants'
// walls are under `SOFT_WOOD` of their dry mass (style.ts `BUSH_WOOD`, `grownWalls`, over `SOFT_MIX`) is a soft one, a
// giant herb: of a kind as tender to frost as it is (form.ts `Form`, each plant by its own draw, `tender_draw`), a tree
// fern where its kind's ground is not dry and its frost lightly tender (`fern_share`: tree ferns stand in cool, humid,
// shaded forests with light frost: from memory), else a cabbage tree (the soft-stemmed trees of the mild frost) or, as
// tender to frost as the kind is, a cycad (soft stems of the warm lowlands); of a hardy kind, a bamboo (palms have
// lignified stems and come only by their crown's form and at water, below); else drawn by its
// crown's form, as a
// woody tree. A woody tree whose foot stands in liquid (`Plant.wades`: the law stands its kind there as deep as its
// roots reach), as wet as its kind's ground is made for (each by its own draw), is a swamp tree whatever its crown's
// form: a mangrove on its prop roots where the sea stands about its foot (`Plant.salt`: mangroves are trees of the
// salt tidal coast, Tomlinson 1986), else a bald cypress on its flared feet (trees that stand in fresh water hold
// themselves in its soft bed by buttresses and knees: from memory). A woody tree of a kind made for dry
// ground (as dry as it is, each by its own draw) whose foot stands in liquid is a palm, as tender to frost as its kind
// is: palms of dry country grow at springs, oases and dry river beds where water reaches the roots (the date palm, the
// desert fan palm: from memory). Frost-sensitive trees on low, gentle sea coasts can also be palms.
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
const RAINFOREST_M = vec2f(6.0, 12.0); const RAINFOREST_DRY = 0.5;
// Annual rain, m, over which the broad crowns of moist tropical forests take over from seasonal woodland.
const WET_FOREST_M = vec2f(1.4, 2.0);
// The palm sprites of a palm h m tall: a grown palm's, or under `PALM_YOUNG_M` a young one's.
fn palm_set(h: f32) -> vec2i { return select(vec2i(PALM_FROM, PALM_N), vec2i(PALM_YOUNG_FROM, PALM_YOUNG_N), h < PALM_YOUNG_M); }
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
    if (fern_share(q) > 1.0 - u) { return vec2i(FERN_FROM, FERN_N); }
    return select(vec2i(CORDYLINE_FROM, CORDYLINE_N), vec2i(CYCAD_FROM, CYCAD_N), family < q.tender);
  }
  if (q.wades > 0.0 && q.wet > 1.0 - u) {
    return select(vec2i(CYPRESS_FROM, CYPRESS_N), vec2i(MANGROVE_FROM, MANGROVE_N), frost_tender && q.salt > 0.5);
  }
  let stage = q.h / (1.0 + MATURITY_SPREAD * (2.0 * family - 1.0));
  if (q.wades > 0.0 && q.dry > 1.0 - u && frost_tender) { return palm_set(stage); }
  if (frost_tender && q.wades <= 0.0 && q.salt > 1.0 - family) { return palm_set(stage); }
  // Of its trees the share `sure` stand in its form, each by its own draw, the rest round.
  let f = select(ROUND, i32(q.form + 0.5), q.sure > 1.0 - u);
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
  if (f == PALM) { return palm_set(stage); }
  if (frost_tender && q.h > RAINFOREST_M.x && q.dry < RAINFOREST_DRY) {
    let wet = smoothstep(WET_FOREST_M.x, WET_FOREST_M.y, annual_rain(cover.corner.xy + q.at));
    let canopy = smoothstep(RAINFOREST_M.x, RAINFOREST_M.y, q.h);
    if (family < wet * canopy) { return vec2i(RAINFOREST_FROM, RAINFOREST_N); }
  }
  if (f == LOBED) { return vec2i(LOBED_FROM, LOBED_N); }
  return vec2i(ROUND_FROM, ROUND_N);
}

// The sprite plant q is drawn from, its width and height on the map, m, how many times as dense as the sprite its
// cover is drawn (more than once where it is narrower than covers its crown's ground: `dense_cover`), and how many
// plants its mark draws (`k`, `clump_one`) with their feet how far about its own, m (`spread`).
struct ModelFit { s: i32, w: f32, h: f32, dense: f32, k: f32, spread: f32 }

// A mark holds `area` m² of leaf silhouettes before overlap, as the field counts them (lattices.ts
// `marksOf`). Divide by the sprite's measured fill to find the area of the boxes its plants need.
// A tree stands at its projected height. Round the number of stems to the nearest fit at the
// sprite's natural aspect and let the crowns share the width. For a sparse single tree, keep the
// narrower of its crown and its natural silhouette, thinning the leaves instead of pinching the trunk.
// A bush is spread over the ground, so its width sets both dimensions.
fn fit_sprite(q: Plant, s: i32) -> ModelFit {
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
  let w = min(max(least, each / max(h, 1e-6)), 2.0 * (q.reach - tilt));
  // Space the stems by the area of the boxes. Crowns may overhang the disc of stems,
  // but even the outermost crown and its foot must stay inside the lattice.
  let room = q.reach - max(0.5 * w + tilt, foot_rise(s) * (h + clump_rise(h, k, q.up)));
  let spread = select(0.0, clamp(room, 0.0, sqrt(boxes / PI)), k > 1.0);
  // Layers account for both the width needed by a sparse tree and crowns at the reach limit.
  let layers = boxes / max(w * h, 1e-6);
  let most = select(1e3, THIN_DENSE_MOST, s < TREES && aspect > THIN_ASPECT);
  return ModelFit(s, w, h, min(layers, k * most), k, spread);
}

fn model_fit(q: Plant) -> ModelFit {
  let pick = model_set(q);
  let s = pick.x + min(i32(fract(q.r.y * 7.13) * f32(pick.y)), pick.y - 1);
  return fit_sprite(q, s);
}

// The taller and shorter stems in a clump balance about its height. Limit both by the same
// headroom under the last row the pixel can read, so the clump keeps its projected leaf area.
const CLUMP_HEIGHT = 0.20;
fn clump_rise(h: f32, k: f32, up: f32) -> f32 {
  return select(0.0, min(CLUMP_HEIGHT * h, max(up - h, 0.0)), k > 1.0);
}

// Stagger the stems across the clump by the golden ratio. Each has its own light and
// faces a different way. The draw's three shares use ten bits each.
const CLUMP_DRAW_MASK = 1023u;
const CLUMP_PLANT_STEP = 0.61803398875; const CLUMP_LIGHT = 0.22;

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
  let h = fit.h + rise * (2.0 * f32(rank) / (fit.k - 1.0) - 1.0);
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
  return ClumpOne(one, ModelFit(fit.s, fit.w, h, fit.dense / fit.k, 1.0, 0.0));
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

// A clump's sprites at a pixel gathered front to back are taken as covering it from this much cover on (the ones behind
// are not read).
const CLUMP_COVERED = 0.95;

// Plant q drawn from `fit` (`model_fit`) at p, as `model_plant`: one sprite, or its clump's (`clump_one`), the nearest
// first, each under those before it, as the marks lie over each other (cover.wgsl `lattice`), to `CLUMP_COVERED`.
fn clump_plant(q: Plant, fit: ModelFit, p: vec2f, e: f32) -> vec4f {
  if (fit.k <= 1.0) { return model_plant(q, fit, p, e); }
  var got = vec4f(0.0);
  for (var i = i32(fit.k) - 1; i >= 0 && got.a <= CLUMP_COVERED; i--) {
    let one = clump_one(q, fit, i);
    let m = model_plant(one.q, one.fit, p, e);
    got += vec4f(m.rgb * m.a, m.a) * (1.0 - got.a);
  }
  return vec4f(got.rgb / max(got.a, 1e-6), got.a);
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
  let feet = wide_feet(q, s);
  if (feet > 0.0) { t = flared_foot(t, s, uv, e / w, feet); }
  let a = dense_cover(s, t.a, fit.dense, w / e) * kept;
  if (a + bare.a <= 0.0) { return vec4f(0.0); }
  let lum = dot(t.rgb, LUMA);
  let leafy = smoothstep(LEAF_GREEN.x, LEAF_GREEN.y, t.g / max(t.r + t.g + t.b, 1e-4));
  // Its leaves' own light and dark show from `LEAF_GRAIN_PX`.x pixels across, fully from `.y`: a smaller crown is its
  // leaves' mean lit as a dome, so a wood seen from afar reads as its crowns and their groups, not as the sprites'
  // speckle.
  let leaf_lum = mix(model_leaf(s), lum, ease(LEAF_GRAIN_PX.x * e, LEAF_GRAIN_PX.y * e, w));
  // Its dome's light shows from `CROWN_DOME_PX`.x pixels across, fully from `.y`: smaller, a crown is lit by its group
  // of crowns alone (crowns.wgsl `canopy_grain`), as one sprite lit and shaded in a few pixels reads as speckle.
  let dome = 1.0 + ease(CROWN_DOME_PX.x * e, CROWN_DOME_PX.y * e, w) * (dome_tone(vec2f(2.0 * pose.x - 1.0, (uv.y - CROWN_MID) / CROWN_HALF)) - 1.0);
  // Sunlit sprays take warm direct light and the shaded side takes the blue of the open sky.
  let leaf = q.rgb * leaf_lum / max(model_leaf(s), 1e-4) * relief_tint(vec3f(1.0), dome);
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
const CONTACT_SHADE = 0.6;
fn contact_shade(v: vec2f, most: f32) -> f32 { return CONTACT_SHADE * (1.0 - smoothstep(0.5 * most, most, length(v))); }
// A tree's stem reaches at most this share of its height from its foot (a stem is about 1/40 of its height across, and
// its root flare twice that: from memory).
const STEM_REACH = 0.03;

// The shadow of plant q drawn from its model sprite `fit` at p, e m a pixel: its sprite cast on the ground (`cast_of`)
// from where its stem meets what it falls on: the ground at its foot, or the surface of the liquid it stands in, where
// its stem shows out of it (`seen_in_liquid`): the map's view (water.wgsl `MAP_VIEW`) draws it the cosine of the depth
// north of the foot. Its leafy sprite's as many of its sprays as are left, over its bare twin's, a bush's lighter
// (`BUSH_SHADOW`). On land, its stem's contact shade (`contact_shade`) at its foot. How dark it makes the ground, 0..1.
// Its edge is soft, the softer the higher the texel it falls from: the sun is a disc half a degree across, so a texel `z`
// m up blurs its shadow over about 0.036 z under a 15 degree sun, and a crown's edge lets light through between its
// leaves. Blurred over `SHADOW_BLUR` of its sprite at its foot to `SHADOW_SOFT` at its top, at least a pixel, and laid
// as the share of its layers a ray meets (`layered_cover`), not edged as a crown is seen, so it fades out. A low sun's
// ray runs through a crown's whole depth, not down through its top as the map sees it: it meets `SHADOW_LAYERS` times
// as many leaves, so the blurred crown stays dark inside and its soft edge spreads out.
// A big crown is a cloud of leafy sprays, wider than the sprite's outline of it, and lit through from a low sun its
// shadow spreads: it is laid `SHADOW_WIDE` times its sprite's width (canopy.ts `shadowWidths`). A small tree's shadow
// keeps its own shape. Each pair: for a small crown, `SMALL_CROWN_M` wide and narrower, and for a big one,
// `BIG_CROWN_M` and wider; between them as `crown_big`.
const SHADOW_BLUR = 0.03;
const SHADOW_SOFT = vec2f(0.08, 0.2); const SHADOW_WIDE = vec2f(1.0, 1.5);
const SMALL_CROWN_M = 3.0; const BIG_CROWN_M = 8.0;
// How big a crown `w` m wide is, 0 (small) to 1 (big).
fn crown_big(w: f32) -> f32 { return smoothstep(SMALL_CROWN_M, BIG_CROWN_M, w); }
// One of the pairs above for a crown `big` big.
fn by_crown(pair: vec2f, big: f32) -> f32 { return mix(pair.x, pair.y, big); }
// The cast of plant q drawn from sprite `fit`.
fn model_cast(q: Plant, fit: ModelFit) -> Cast {
  return cast_of(fit.h, by_crown(SHADOW_WIDE, crown_big(fit.w)) * fit.w, 0.0, q.reach);
}
fn model_shadow(q: Plant, fit: ModelFit, p: vec2f, e: f32) -> f32 {
  let v = p - q.at + vec2f(0.0, MAP_VIEW.y * q.wades);
  let c = model_cast(q, fit);
  let foot = foot_rise(fit.s);
  var dark = 0.0;
  let uv = facing(cast_uv(c, v, foot), q);
  if (all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) {
    // Its step over a pixel along the longer of its two axes (it is squeezed along the sun), so it shows no stripes.
    let big = crown_big(fit.w);
    let g = max(max(e / c.w, e / c.long), mix(SHADOW_BLUR, by_crown(SHADOW_SOFT, big), 1.0 - uv.y / (1.0 - foot)));
    let leafy = layered_cover(model_texel(fit.s, uv, g).a, by_crown(SHADOW_LAYERS, big) * fit.dense) * q.left;
    var kept = leafy;
    if (q.left < 1.0) { kept += bare_texel(fit.s, uv, g).a * (1.0 - leafy); }
    dark = CROWN_SHADOW * kept;
  }
  let most = STEM_REACH * fit.h;
  if (q.wades <= 0.0) {
    dark = max(dark, contact_shade(v, most));
  }
  return select(BUSH_SHADOW, 1.0, q.design == TREE) * dark;
}

// How wide the feet tree q drawn from sprite s stands on, 0..1: a woody tree's as wet as its kind's ground (form.ts
// `Form.wet`), drawn as a flare at the trunk's foot (`flared_foot`); a palm's, a fern's, a cabbage tree's, a cycad's, a
// bamboo's or a succulent's none (soft stems grow no buttresses), nor a swamp tree's (its sprite stands on its own feet).
fn wide_feet(q: Plant, s: i32) -> f32 {
  let own = in_set(s, PALM_FROM, PALM_N) || in_set(s, PALM_YOUNG_FROM, PALM_YOUNG_N) || in_set(s, FERN_FROM, FERN_N) || in_set(s, CORDYLINE_FROM, CORDYLINE_N) || in_set(s, CYCAD_FROM, CYCAD_N) || in_set(s, BAMBOO_FROM, BAMBOO_N) || in_set(s, SUCCULENT_FROM, SUCCULENT_N) || in_set(s, CYPRESS_FROM, CYPRESS_N) || in_set(s, MANGROVE_FROM, MANGROVE_N);
  return select(0.0, q.wet, q.design == TREE && s < TREES && !own);
}

// How much a sprite's leaves take its kind's colour, 0..1: a cactus's or a euphorbia's skin and a yucca's blades are
// evergreen and keep their own, whatever season turns the kind's leaves.
// The lightness (linear) a sprite that keeps its own colour is scaled to: its leaves' mean in the sprite is the same dark
// value for every kind, and a kind's own leaves are lighter than it (`model_leaf`).
const OWN_LEAF = 0.11;

fn tinted(s: i32) -> f32 {
  return select(1.0, 0.0, in_set(s, CACTUS_FROM, CACTUS_N) || in_set(s, SUCCULENT_FROM, SUCCULENT_N) || in_set(s, STEPPE_FROM, STEPPE_N));
}

// Whether sprite s is of the set of `n` sprites from `first`.
fn in_set(s: i32, first: i32, n: i32) -> bool { return s >= first && s < first + n; }

// A tree of wet ground stands on a flared foot: buttresses and the tops of its roots spread its trunk at the ground, to
// `FOOT_FLARE` times its width at most (the kind of wettest ground), over the lowest `FOOT_RISE` of its trunk's
// height on the sprite, the more the nearer the ground (as a cube: a buttress swells at its foot); the trunk is
// `FOOT_TRUNK` of the sprite's width across where the flare starts (measured on the sprites), and the flare takes the
// bark of the trunk's foot in the sprite, read across the trunk as it lies across the flare (`FOOT_BARK` where the
// sprite shows none there), its buttresses `FOOT_FINS` fins across, each `FIN_SHADE` darker on one side (trees of
// swamps and floodplains grow buttresses and knees that hold them in soft wet ground: from memory). The flare is round
// as the trunk is: lit on its side toward the sun, darker on the other, by up to `FOOT_LIT` of its colour, and darker
// by up to `FOOT_DUSK` toward the ground, where the crown and the roots shut the sky out; it runs into the ground over
// the lowest `FOOT_SINK` of its rise (litter and soil cover the roots' tops), so it never stands on a drawn line.
const FOOT_FLARE = 1.7; const FOOT_RISE = 0.06; const FOOT_TRUNK = 0.06; const FOOT_FINS = 5.0; const FIN_SHADE = 0.2;
const FOOT_BARK = vec3f(0.09, 0.07, 0.05); const FOOT_LIT = 0.35; const FOOT_DUSK = 0.5; const FOOT_SINK = 0.35;

// The texel `t` of sprite s at `uv` (`g` of it a pixel) with the flared foot of a tree whose kind is `wet` wet: the
// flare where the sprite shows nothing.
fn flared_foot(t: vec4f, s: i32, uv: vec2f, g: f32, wet: f32) -> vec4f {
  let up = (1.0 - uv.y) / FOOT_RISE;
  if (up >= 1.0 || t.a >= 1.0) { return t; }
  let low = (1.0 - up) * (1.0 - up) * (1.0 - up);
  let half = 0.5 * FOOT_TRUNK * (1.0 + (FOOT_FLARE - 1.0) * wet * low);
  let x = (uv.x - 0.5) / max(half, 1e-4);
  let inside = (1.0 - smoothstep(1.0 - g / half, 1.0, abs(x))) * smoothstep(0.0, FOOT_SINK, up);
  if (inside <= 0.0) { return t; }
  let trunk = model_texel(s, vec2f(0.5 + 0.5 * FOOT_TRUNK * clamp(x, -1.0, 1.0), 1.0 - FOOT_RISE), g);
  let bark = mix(FOOT_BARK, trunk.rgb, trunk.a);
  let fins = 1.0 - FIN_SHADE * (0.5 + 0.5 * sin(PI * FOOT_FINS * x));
  let side = 1.0 + FOOT_LIT * x * sign(LIGHT.x);
  let flare = vec4f(bark * fins * side * mix(1.0 - FOOT_DUSK, 1.0, up), inside);
  return vec4f(mix(flare.rgb, t.rgb, t.a), t.a + flare.a * (1.0 - t.a));
}
