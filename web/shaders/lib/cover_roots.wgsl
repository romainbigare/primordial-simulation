// What lies under and over the cover at a point (land.wgsl `land_spots`): how soaked its ground is, 0..1; its height
// over the nearest water's level, m, and its slope (rise over run, east and south); the depth of the liquid standing
// over it, m; the depth of its loose ground with its patches (rock.wgsl `loose_seen`), without them (`loose_at`) and
// that depth's change across a pixel, m; how lush it is (`lush_of`); and its height above sea, m.
// The snow margin is the point's line less the cells' current line, positive on the bare side, and the cells'
// snow share. Styled ground uses these to arrange flowers; other views and plant marks leave them at zero.
struct Beneath { soaked: f32, over: f32, slope: vec2f, depth: f32, loose: f32, loose_mean: f32, loose_px: f32, lush: f32, altitude: f32, snow_margin: vec2f, terrain: vec2f, wind: vec2f, stream: i32, styled: bool, bloom_site: f32 }

// The cover's field at a point, premultiplied; the share the trees' crowns close over the ground there; the share of
// the ground there and about it (blended over the squares with land) under crowns whose leaves fall this month; and
// of the plants there in liquid (`WET_LAYER`): the share of the cover of the kinds that stand in it, the depth they
// stand in (down to their line), m, and the herbs' depth and height, m; the share of the ground the herbs cover; and the
// share the low plants (the sward and the low lattices, `low_cover`) cover at the point on their mean, as thick as they
// stand there; and the share of the point the woody plants' crowns cover as the field draws them (where their marks do
// not: the compose tints and snows them as their kinds', season.wgsl).
struct CoverAt { cover: vec4f, canopy: f32, shed: f32, forest: vec2f, wet: vec4f, herbs: f32, low: f32, far: f32, alpine_living: vec4f }

// Of each lattice and the sward (red, green, blue, alpha), the share of its plants that stand at a point over `b`,
// where their fields cover `covers` of the ground (`field_smooth`):
// where their roots hold (land_soil.wgsl `rooted`, over the share of their square that holds them, so the square keeps its
// cover). Each layer is read only where it may limit them. The roots'
// rule is read in each of the squares about the point by its own need and the cover it holds where they hold
// (`HELD_LAYER`), and blended after, as the marks sum the squares (mark_foot.wgsl `counts`): a rule this sharp read on a
// blended need, or over a blended share, holds a stand's plants on the ground of its neighbours' and thins them where
// it is their own. Plants thin
// out over `ROOTS_SOFT` of their need across their rule's edge, on the loose ground's depth `ROOTS_REACH` of the way
// from its patches to its mean without them (`rooted_loose`), the marks as the field (mark_foot.wgsl `holds`,
// `foot_loose`): roots reach metres about a plant, across the patches, and plants thin out toward bare ground over the
// thinning soil, the herbs with no outline, a stand's edge in single crowns (from memory).
const ROOTS_SOFT = 0.3; const ROOTS_REACH = 0.2;
// The depth of loose ground plants' roots hold by, m, where it lies `seen` m deep with its patches and `mean` m without
// them (rock.wgsl `loose_seen`, `loose_at`).
fn rooted_loose(seen: f32, mean: f32) -> f32 { return mix(seen, mean, ROOTS_REACH); }
fn held_at(at: vec2f, b: Beneath, covers: vec4f) -> vec4f {
  if (!any(field_smooth(at, NEED_LAYER) > vec4f(0.0))) { return vec4f(1.0); }
  let loose = rooted_loose(b.loose, b.loose_mean);
  // The squares blended as `field_smooth` blends them (over the squares with land, `on_land`), and over the share of
  // the point a patch takes, the patch's (`with_patch`).
  let patched = patch_share + other_share;
  var held = vec4f(0.0);
  if (patched < 1.0) {
    let c = b_spline(at / land.map.x - 0.5);
    let last = vec2i(land.map.yz) - 1;
    for (var n = 0; n < rolled(B_TAPS); n++) {
      let q = clamp(b_texel(c, n), vec2i(0), last);
      held += b_weight(c, n) * held_on(field_texel(q, HELD_LAYER), field_texel(q, NEED_LAYER), loose, b.loose_px);
    }
    held = on_land(held, land_smooth);
  }
  if (patched > 0.0) { held = mix(held, held_on(patches_field(HELD_LAYER), patches_field(NEED_LAYER), loose, b.loose_px), min(patched, 1.0)); }
  return select(held / max(covers, vec4f(1e-6)), vec4f(1.0), covers <= vec4f(0.0));
}

// Of one square (or patch) whose layers cover `held` of the ground where their roots hold and whose roots need `need`
// m (`HELD_LAYER`, `NEED_LAYER`): the share of the ground they cover where `loose` m of loose ground lies, its change
// across a pixel `px` m (land_soil.wgsl `rooted`); all they hold where they need none.
fn held_on(held: vec4f, need: vec4f, loose: f32, px: f32) -> vec4f {
  var out = held;
  for (var c = 0; c < 4; c++) {
    if (need[c] > 0.0) { out[c] *= rooted(loose, need[c], max(px, ROOTS_SOFT * need[c])); }
  }
  return out;
}

// The share of the herbs' height that stands out of liquid `depth` m deep (0: on land), of their field's wet layer `wet`
// (`WET_LAYER`: their depth, z, and height, w, m): all on land, the less the deeper, none past their line (draw.wgsl
// `stands_in`). A herb under the liquid shows nothing from above; the core holds a herb's plants in the liquid down to
// its line.
fn herbs_out(depth: f32, wet: vec4f) -> f32 {
  if (depth <= 0.0) { return 1.0; }
  return stands_in(depth, wet.z) * (1.0 - ease(0.0, max(wet.w, 1e-3), depth));
}
