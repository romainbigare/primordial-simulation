// What holds the cover at a point, read once: the clumps the trees stand in and the low plants in their gaps, the marks'
// mean widths, how far each layer's plants hold there, each lattice's field and the sward's (`fields`, the trees' at
// `STANDS`, the sward's at `HERBS`) and the light the trees leave the low plants.
struct CoverHolds { tc: Clumps, lc: Clumps, wide: vec4f, hold: vec4f, fields: array<vec4f, 4>, leafy: vec4f, shading: f32, closed: f32, wet: vec4f }

fn cover_holds(at: vec2f, e: f32, b: Beneath) -> CoverHolds {
  // The clumps the trees stand in, and the low plants in their gaps (clumps.wgsl).
  let tc = clumps_at(at, e);
  let lc = low_rank(tc);
  // The plants' roots hold where the marks' do (mark_foot.wgsl `holds`, on every patch of the loose ground), over a pixel and
  // over the patches too small to show here (`loose_unseen`), so the field far away and the marks near stand on the
  // same ground.
  var bs = b;
  bs.loose_px = max(b.loose_px, loose_unseen(b.loose_mean, e));
  // The marks' mean widths, read once.
  let wide = field_at(at, WIDE_LAYER);
  // A lattice no square holds has no field: it is not read.
  var fields: array<vec4f, 4>;
  for (var l = 0; l < rolled(HERBS); l++) {
    if (cover_look.sides[l] > 0.0) { fields[l] = field_smooth(at, l); }
  }
  fields[HERBS] = field_smooth(at, SWARD_LAYER);
  let covers = vec4f(fields[0].a, fields[1].a, fields[2].a, fields[3].a);
  var hold = held_at(at, bs, covers);
  hold.w *= mix(THIN_COVER, 1.0, ease(THIN_FROM_M - 0.5 * bs.loose_px, THIN_TO_M + 0.5 * bs.loose_px, rooted_loose(b.loose, b.loose_mean)));
  // The trees' field: their crowns' share on the mean, and at the point in their clumps; less those a flood's
  // course broke as it ran (fallen.wgsl), whose trunks are logs (logs.wgsl).
  if (cover_look.sides[STANDS] > 0.0) { fields[STANDS] *= 1.0 - fallen_at(at); }
  let trees = fields[STANDS];
  let crowns = lushed(min(trees.a * hold[STANDS], 1.0), b.lush);
  let crowns_here = clumped(crowned(tc, wide[STANDS], trees.a), crowns, crowns);
  // How closed each lattice's crowns are with the leaves they bear (`leafy_at`), and the trees' crowns that shade the
  // point: as far as they are in leaf.
  let leafy = leafy_at(at, covers);
  let shading = crowns_here * leafy[STANDS];
  // The low kinds take the light the trees leave (the cover's light law, laws.md 3: a kind below gets the light of
  // the ground the taller does not hold and what passes its layer): they thin under the crowns that stand at the point
  // and stand as much thicker on the ground that holds no tree, their square keeping its cover. So ground too thin for
  // the trees shows the sward and the bushes of its cell before it shows bare.
  let closed = min(trees.a, 1.0);
  let lit = (1.0 - min(closed * hold[STANDS], 1.0)) / max(1.0 - closed, LIT_LEAST);
  // The bushes thin in the shade but do not heap in the gaps: only the sward, which fills ground, thickens there. In
  // liquid the sward shows as far as its herbs stand out of it (`herbs_out`).
  let wet = field_at(at, WET_LAYER);
  hold = vec4f(hold.xy * min(lit, 1.0), hold.z, hold.w * lit * herbs_out(b.depth, wet));
  return CoverHolds(tc, lc, wide, hold, fields, leafy, shading, closed, wet);
}

// The cover of the sward and the low lattices one by one, premultiplied: where their detail does not show they melt into
// their means (their specks, tufts and swathes fade out by `shows_at`), so one rule draws them at every zoom.
fn low_cover(at: vec2f, e: f32, b: Beneath, h: CoverHolds, drift: vec3f) -> vec4f {
  var dst = sward(at, e, b, h.fields[HERBS], h.shading, h.hold.w, h.lc, h.closed, drift, h.wet.w);
  for (var l = 0; l < rolled(STANDS); l++) {
    dst = lattice_field(at, e, l, h.fields[l], h.wide, b, h.hold[l], h.leafy[l], dst, h.lc, h.closed, h.shading);
  }
  return dst;
}

// The cover's field at `at` seen at `e` m a pixel over `b`, premultiplied, and the trees' crowns' share: the herbs'
// sward, then each lattice (`lattice_field`), the lower under the taller, as the ground is lush (lush.wgsl
// `lushed`), in clumps (clumps.wgsl), as far as it holds there (`held_at`).
// The share of the point the woody lattices' crowns cover as the field draws them, each over those below
// (`lattice_field`, `CoverAt.far`).
var<private> far_crowns: f32 = 0.0;
fn cover_field(at: vec2f, e: f32, b: Beneath) -> CoverAt {
  land_weights(at);
  far_crowns = 0.0;
  alpine_living = vec4f(0.0);
  // Under liquid where no square about the point holds cover, none stands: every layer reads none (`on_land`; the
  // squares of the cells about it hold none in any layer, its patch's too, as the patch's cell is one of the four
  // about it), and under liquid no burn reads its patch (burn.wgsl). Neither the patch nor a layer is read.
  if (b.depth > 0.0 && land_plain <= LAND_LEAST && land_smooth <= LAND_LEAST) { return CoverAt(vec4f(0.0), 0.0, 0.0, vec2f(0.0), vec4f(0.0), 0.0, 0.0, 0.0, vec4f(0.0)); }
  cell_patch_at(at, e);
  let h = cover_holds(at, e, b);
  // Under the trees: the sward and the low lattices (`low_cover`), then the trees over them.
  let drift = herb_drift(at, e, b.slope) * herb_mottle(at, e);
  var dst = low_cover(at, e, b, h, drift);
  let low = dst.a;
  dst = lattice_field(at, e, STANDS, h.fields[STANDS], h.wide, b, h.hold[STANDS], h.leafy[STANDS], dst, h.tc, 0.0, 0.0);
  // The crowns that stand over the point in leaf shade its floor (crag.wgsl `floor_of`).
  return CoverAt(dst, h.shading, field_at(at, SHADE_LAYER).w, field_at(at, LAND_LAYER).yz, h.wet, min(field_at(at, SWARD_LAYER).a, 1.0), low, far_crowns, alpine_living);
}

// Lattice l's field `f` at `at`, seen at `e` m a pixel over `b`, its marks' mean widths there `wide` (`WIDE_LAYER`),
// as far as its marks do not show (draw.wgsl `as_crown` by the width of its marks there, as each mark shows,
// mark.wgsl `decide`), as lush as the ground is (lush.wgsl `lushed`), holding `hold` of its plants there, in clumps `c`
// in the gaps of the trees, which close `closed` of the ground on their mean (0 for the trees: clumps.wgsl `clumped`),
// over `dst` (premultiplied): its shadows darken what lies below, its crowns cover their share as far as their leaves
// close it (`leafy`, `leafy_at`: a bare crown is seen through, in its place); the trees' in their
// stands, their clumps' edges made of crowns (clumps.wgsl `crowned`), their canopy
// grained by their groups (crowns.wgsl `canopy_grain`); the low plants under `canopy` of the trees' crowns in their
// shade, as the sward (`SWARD_SHADE`). A lattice no square holds (its side 0, textures.ts) adds nothing.
// The field is the mean of the marks: a plant is drawn one by one, at its own place, by the marks from `CROWN_FIRST_PX`
// pixels across, so the field draws no crown of its own: its crowns are the mean of the marks over the pixel, and its
// shadows the CPU's (canopy.ts `Paint`), as the marks' lay them on the mean. As far as its marks show (`unshown`
// less) the field adds nothing under them.
// The trees' canopy seen from above is a rough top of crowns in groups (clumps.wgsl `clump_light`), its clumps' rims
// lit by up to `CANOPY_RIM` within `CANOPY_RIM_CROWNS` crowns' widths of their edge as they face the sun or turn from
// it; and the ground beyond a clump's edge away from the sun lies in its cast shade, as long as the marks'
// (`shadow_run` times the trees' height) and as dark as a crown's shadow (`CROWN_SHADOW`) where the clump is a
// closed grove (its crowns cover `CANOPY_FILL` of its ground), lighter as its crowns are sparser (a clump of a few
// seedlings casts the shade of a few seedlings), its edge eased over half a crown (it is the edge crowns' shadows) or a
// pixel.
const CANOPY_RIM = 0.28; const CANOPY_RIM_CROWNS = 1.15;
fn lattice_field(at: vec2f, e: f32, l: i32, f: vec4f, wide: vec4f, b: Beneath, hold: f32, leafy: f32, dst: vec4f, clumps: Clumps, closed: f32, canopy: f32) -> vec4f {
  if (cover_look.sides[l] <= 0.0 || f.a <= 0.0) { return dst; }
  let w = wide[l];
  var unshown = 1.0;
  if (cover_look.shown[l] > 0.0) { unshown = 1.0 - as_crown(w, e); }
  let plain = min(f.a * hold, 1.0);
  let mean = lushed(plain, b.lush);
  if (mean <= 0.0 || (unshown <= 0.0 && l != STANDS)) { return dst; }
  let near = mean * (1.0 - closed);
  var c = clumps;
  if (l == STANDS) { c = crowned(clumps, w, f.a); }
  var crowns = mean;
  if (l == STANDS) { crowns = clumped(c, mean, near); }
  else if (c.shows > 0.0) { crowns = mix(mean, young_share(c, near, field_at(at, LAND_LAYER).y), c.shows); }
  var dark = CROWN_SHADOW * min(field_at(at, SHADE_LAYER)[l] * hold * lush_thick(plain, b.lush), 1.0) * mix(1.0, min(crowns / mean, 1.0), c.shows);
  if (l != STANDS) {
    let col = f.rgb / f.a * clump_light(c, near) * (1.0 - SWARD_SHADE * min(canopy, 1.0));
    let share = min(crowns, 1.0) * unshown * leafy;
    far_crowns = share + far_crowns * (1.0 - share);
    alpine_living *= vec4f(vec3f((1.0 - min(dark, 1.0) * unshown) * (1.0 - share)), 1.0 - share);
    return vec4f(col * share, share) + darkened(dst, min(dark, 1.0) * unshown) * (1.0 - share);
  }
  let kinds = stands_of(at, e, f, STANDS, STANDS_FIRST, STANDS_REST, STAND_M);
  if (unshown <= 0.0) { return dst; }
  var tone = canopy_grain(at, w, e);
  if (c.shows > 0.0) {
    let edge = clump_edge(c, near);
    let rim = edge.y * (1.0 - ease(0.0, CANOPY_RIM_CROWNS * w, edge.x));
    tone *= 1.0 + CANOPY_RIM * c.shows * rim;
    let soft = max(e, 0.5 * w);
    let shaded = smoothstep(-soft, soft, edge.x - shadow_run() * field_at(at, TALL_LAYER)[l] * edge.y);
    dark = max(dark, CROWN_SHADOW * c.shows * shaded * min(max(c.fill, near) / CANOPY_FILL, 1.0) * leafy);
  }
  let col = stands_colour(kinds, kinds.share) * clump_light(c, near) * tone;
  let share = min(crowns, 1.0) * unshown * leafy;
  far_crowns = share + far_crowns * (1.0 - share);
  alpine_living *= vec4f(vec3f((1.0 - min(dark, 1.0) * unshown) * (1.0 - share)), 1.0 - share);
  return vec4f(col * share, share) + darkened(dst, min(dark, 1.0) * unshown) * (1.0 - share);
}
// The cover `dst` (premultiplied) under a shadow `dark` deep: what lies below darkened, the shadow's own cover added.
fn darkened(dst: vec4f, dark: f32) -> vec4f { return vec4f(dst.rgb * (1.0 - dark), dark + dst.a * (1.0 - dark)); }
