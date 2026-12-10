// What holds the cover at a point, read once: the clumps the trees stand in and the low plants in their gaps, the marks'
// mean widths, how far each layer's plants hold there, the trees' field and the light they leave the low plants.
struct CoverHolds { tc: Clumps, lc: Clumps, wide: vec4f, hold: vec4f, trees: vec4f, leafy: vec4f, shading: f32, closed: f32, wet: vec4f, low_hold: f32 }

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
  var hold = held_at(at, bs);
  hold.w *= mix(THIN_COVER, 1.0, ease(THIN_FROM_M - 0.5 * bs.loose_px, THIN_TO_M + 0.5 * bs.loose_px, rooted_loose(b.loose, b.loose_mean)));
  // The trees' field, read once: their crowns' share on the mean, and at the point in their clumps; less those a flood's
  // course broke as it ran (felled.wgsl), which lie under its water.
  var trees = vec4f(0.0);
  if (cover_look.sides[STANDS] > 0.0) { trees = field_smooth(at, STANDS) * force_at(at).standing; }
  let crowns = lushed(min(trees.a * hold[STANDS], 1.0), b.lush);
  let crowns_here = clumped(crowned(tc, wide[STANDS], trees.a), crowns, crowns);
  // How closed each lattice's crowns are with the leaves they bear (`LEAFY_LAYER`), and the trees' crowns that shade the
  // point: as far as they are in leaf.
  let leafy = field_at(at, LEAFY_LAYER);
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
  // The low plants as one layer (`LOW_LAYER`) are held as the sward and the low lattices are near, each by the share of
  // the layer it makes (their plain blends): far away a bush stands where its roots hold, as near.
  let parts = vec3f(field_at(at, 0).a, field_at(at, 1).a, field_at(at, SWARD_LAYER).a);
  let low_hold = dot(parts, vec3f(hold.x, hold.y, hold.w)) / max(parts.x + parts.y + parts.z, 1e-6);
  return CoverHolds(tc, lc, wide, hold, trees, leafy, shading, closed, wet, low_hold);
}

// The cover of the sward and the low lattices one by one, with the sward's field where it was read.
struct NearCover { dst: vec4f, swarded: vec4f, sward_read: bool }

fn near_cover(at: vec2f, e: f32, b: Beneath, h: CoverHolds, drift: vec3f, far: f32) -> NearCover {
  var dst = vec4f(0.0);
  // The sward's field, read once where the near or the far picture asks for it.
  var swarded = vec4f(0.0);
  var sward_read = false;
  if (least_e() < LOW_FAR_FULL_E && far < 1.0) {
    swarded = field_smooth(at, SWARD_LAYER);
    sward_read = true;
    dst = sward(at, e, b, swarded, h.shading, h.hold.w, h.lc, h.closed, drift);
    // A lattice no square holds adds nothing: its field is not read.
    for (var l = 0; l < rolled(STANDS); l++) {
      if (cover_look.sides[l] > 0.0) { dst = lattice_field(at, e, l, field_smooth(at, l), h.wide, b, h.hold[l], h.leafy[l], dst, h.lc, h.closed, h.shading); }
    }
  }
  return NearCover(dst, swarded, sward_read);
}

// The low plants far away as one layer, premultiplied, in the shade of the trees' crowns as the sward is near.
fn far_cover(at: vec2f, e: f32, b: Beneath, h: CoverHolds, drift: vec3f, near: NearCover) -> vec4f {
  var swarded = near.swarded;
  let lc = h.lc;
  let closed = h.closed;
  // As they stand at the point (`hold`, `lushed`), in the gaps of the trees' clumps.
  // In the shade of the trees' crowns as the sward is near (`SWARD_SHADE`), so the far and the near tone agree.
  let low = field_smooth(at, LOW_LAYER);
  let mean = lushed(min(low.a * h.low_hold, 1.0), b.lush);
  var seen = low * (clumped(lc, mean, mean * (1.0 - closed)) / max(low.a, 1e-6));
  // Reeds on soaked ground and at the water's edge stand dense and in their own tint, as near (`sward`), as far as the
  // herbs stand there.
  let place = reed_place(b);
  var reeds = 0.0;
  if (place > 0.0) {
    if (!near.sward_read) { swarded = field_smooth(at, SWARD_LAYER); }
    reeds = reeds_of(place, lushed(min(swarded.a * h.hold.w, 1.0), b.lush));
  }
  var filled = mix(seen.a, max(seen.a, REED_FILL), reeds);
  // Their colour: the low plants' own, and on the ground the reeds fill past them the reeds' own, the sward's tinted
  // (as near, `sward`), so a reed where the clumps leave no low plant at the point has a colour (none is black).
  var colour = seen.rgb / max(seen.a, 1e-6) * mix(vec3f(1.0), REED_TINT, reeds);
  if (filled > seen.a) { colour = mix(colour, swarded.rgb / max(swarded.a, 1e-6) * REED_TINT, (filled - seen.a) / filled); }
  // Its tussocks and bushes as specks (`SPECK_LEAST_PX`), bare specks between them where it is thin.
  var tone = 1.0;
  let speck_w = SPECK_LEAST_PX * e;
  if (speck_w < SPECK_MOST_M && SPECK_PX.x * least_e() < SPECK_MOST_M) {
    let low_specks = specks(at, speck_w, filled, e, TUSSOCK_STREAM);
    filled = mix(filled, low_specks.on, LOW_SPECKS);
    tone = mix(1.0, low_specks.tone, TUSSOCK_FAR_LIT);
  }
  seen = vec4f(colour * lush_hue(b.lush) * drift * clump_light(lc, mean * (1.0 - closed)) * tone * filled, filled);
  return vec4f(seen.rgb * (1.0 - SWARD_SHADE * h.shading), seen.a);
}

// The cover's field at `at` seen at `e` m a pixel over `b`, premultiplied, and the trees' crowns' share: the herbs'
// sward, then each lattice (`lattice_field`), the lower under the taller, as the ground is lush (lush.wgsl
// `lushed`), in clumps (clumps.wgsl), as far as it holds there (`held_at`); far away, where the sward's and the low
// lattices' detail no longer shows, those three as their one layer (canopy.ts `FIELD.low`).
fn cover_field(at: vec2f, e: f32, b: Beneath) -> CoverAt {
  land_weights(at);
  // Under liquid where no square about the point holds cover, none stands: every layer reads none (`on_land`; the
  // squares of the cells about it hold none in any layer, its patch's too, as the patch's cell is one of the four
  // about it), and under liquid no burn reads its patch (burn.wgsl). Neither the patch nor a layer is read.
  if (b.depth > 0.0 && land_plain <= LAND_LEAST && land_smooth <= LAND_LEAST) { return CoverAt(vec4f(0.0), 0.0, 0.0, vec4f(0.0), 0.0, 0.0); }
  cell_patch_at(at, e);
  let h = cover_holds(at, e, b);
  // Under the trees: the sward and the low lattices one by one near, as one layer far (`LOW_FAR_E`).
  let far = ease(LOW_FAR_E, LOW_FAR_FULL_E, e);
  let drift = herb_drift(at, e, b.slope) * herb_mottle(at, e);
  let near = near_cover(at, e, b, h, drift, far);
  var dst = near.dst;
  if (far > 0.0) { dst = mix(dst, far_cover(at, e, b, h, drift, near), far); }
  dst = lattice_field(at, e, STANDS, h.trees, h.wide, b, h.hold[STANDS], h.leafy[STANDS], dst, h.tc, 0.0, 0.0);
  // The crowns that stand over the point in leaf shade its floor (crag.wgsl `floor_of`).
  return CoverAt(dst, h.shading, field_at(at, SHADE_LAYER).w, h.wet, min(field_at(at, SWARD_LAYER).a, 1.0), lushed(min(field_at(at, LOW_LAYER).a * h.low_hold, 1.0), b.lush));
}

// Lattice l's field `f` at `at`, seen at `e` m a pixel over `b`, its marks' mean widths there `wide` (`WIDE_LAYER`),
// as far as its marks do not show (draw.wgsl `as_crown` by the width of its marks there, as each mark shows,
// mark.wgsl `decide`), as lush as the ground is (lush.wgsl `lushed`), holding `hold` of its plants there, in clumps `c`
// in the gaps of the trees, which close `closed` of the ground on their mean (0 for the trees: clumps.wgsl `clumped`),
// over `dst` (premultiplied): its shadows darken what lies below, its crowns cover their share as far as their leaves
// close it (`leafy`, `LEAFY_LAYER`: a bare crown is seen through, in its place, and its gloom thins); the trees' in their
// stands, snowy as the ground under them, their clumps' edges made of crowns (clumps.wgsl `crowned`), their canopy
// grained by their groups (crowns.wgsl `canopy_grain`), each crown a lit dome over its shadow (crowns.wgsl `specks`, as
// wide as the marks there, each of its stand's first kind or the rest by its own draw, `stand_share`) from where it
// takes a pixel or more; the low plants under `canopy` of the trees' crowns in their shade, as the sward
// (`SWARD_SHADE`). A lattice no square holds (its side 0, textures.ts) adds nothing. Its shadows fall on the ground
// among its plants: where the clumps show, none in a gap. A far crown casts its shadow `DOME_SHADOW` of its width
// south-east (the marks' shadows reach about a crown's width: models.wgsl `cast_of`). Where the trees' marks show, the
// floor of their stand lies in the gloom of its canopy beside their own shadows, darker by `FLOOR_GLOOM` of the share
// its crowns close (a closed canopy lets little light through its gaps to the floor: its shadows cross and the sky is
// mostly hidden; seen from a plane the gaps in a closed wood are dark: from memory).
const DOME_SHADOW = 0.6; const FLOOR_GLOOM = 0.25;
// Inside the blobs of crowns (crowns.wgsl `canopy_grain`) the ground between the trees drawn one by one (or their
// specks) is mostly their own lower foliage, `UNDER_FILL` of it, `UNDER_FOLIAGE` as light as their tops: a blob reads
// as one bumpy crown, its gaps to the next dark.
const UNDER_FILL = 0.8; const UNDER_FOLIAGE = 0.6;
// The trees' canopy seen from above is a rough top of crowns in groups (clumps.wgsl `clump_light`), its clumps' rims
// lit by up to `CANOPY_RIM` within `CANOPY_RIM_CROWNS` crowns' widths of their edge as they face the sun or turn from
// it; and the ground beyond a clump's edge away from the sun lies in its cast shade, as long as the marks'
// (`MODEL_SHADOW_RUN` times the trees' height) and as dark as a crown's shadow (`CROWN_SHADOW`) where the clump is a
// closed grove (its crowns cover `CANOPY_FILL` of its ground), lighter as its crowns are sparser (a clump of a few
// seedlings casts the shade of a few seedlings), its edge eased over half a crown (it is the edge crowns' shadows) or a
// pixel.
const CANOPY_RIM = 0.2; const CANOPY_RIM_CROWNS = 1.5;
// The bushes and young trees of the low lattices are lit domes over their shadows as the trees' crowns are (`domes`),
// each lighter or darker by up to `GRAIN_TREE_TONE` by its own draw, as the trees' blobs (crowns.wgsl
// `canopy_grain`), so a thicket seen between the field and its marks is its plants, the sward and the ground showing
// between them, not a wash of paint. Noise streams: the trees' from `STANDS_DOME_STREAM`, lattice l's from
// `LOW_DOME_STREAM` + 6 l (`specks` reads six).
const STANDS_DOME_STREAM = 83; const LOW_DOME_STREAM = 360;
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
  let crowns = clumped(c, mean, near);
  var dark = CROWN_SHADOW * min(field_at(at, SHADE_LAYER)[l] * hold * lush_thick(plain, b.lush), 1.0) * mix(1.0, min(crowns / mean, 1.0), c.shows);
  let gloom = select(0.0, FLOOR_GLOOM * min(crowns, 1.0) * leafy, l == STANDS);
  if (l != STANDS) {
    let d = domes(at, w, crowns, e, dark, LOW_DOME_STREAM + 6 * l);
    let own = 1.0 + GRAIN_TREE_TONE * d.s.look * (2.0 * d.s.own - 1.0);
    let col = f.rgb / f.a * clump_light(c, near) * d.s.tone * own * (1.0 - SWARD_SHADE * min(canopy, 1.0));
    let share = d.s.on * unshown * leafy;
    return vec4f(col * share, share) + darkened(dst, min(d.dark, 1.0) * unshown) * (1.0 - share);
  }
  let kinds = stands_of(at, e, f, STANDS, STANDS_FIRST, STANDS_REST, STAND_M);
  var u = 0.5;
  var first = kinds.share;
  if (kinds.shows > 0.0) { u = stand_draw(at, STAND_M); first = stand_share(u, kinds.share); }
  let grain = canopy_grain(at, w, e);
  var tone = grain.tone;
  if (c.shows > 0.0) {
    let edge = clump_edge(c, near);
    let rim = edge.y * (1.0 - ease(0.0, CANOPY_RIM_CROWNS * w, edge.x));
    tone *= 1.0 + CANOPY_RIM * c.shows * rim;
    let soft = max(e, 0.5 * w);
    let shaded = smoothstep(-soft, soft, edge.x - MODEL_SHADOW_RUN * field_at(at, TALL_LAYER)[l] * edge.y);
    dark = max(dark, CROWN_SHADOW * c.shows * shaded * min(max(c.fill, near) / CANOPY_FILL, 1.0) * leafy);
  }
  // The blobs' lower foliage between their crowns (`UNDER_FOLIAGE`).
  let lower = mix(stands_colour(kinds, first) * clump_light(c, near) * tone, vec3f(1.0), CANOPY_SNOW * b.snow);
  let foliage = UNDER_FILL * grain.on * min(crowns, 1.0) * leafy;
  if (unshown <= 0.0) { return over_cover(darkened(dst, gloom), UNDER_FOLIAGE * lower, foliage); }
  let d = domes(at, w, crowns, e, dark, STANDS_DOME_STREAM);
  dark = d.dark;
  var share = d.s.on;
  tone *= d.s.tone;
  first = mix(first, select(0.0, 1.0, stand_pick(u, d.s.own) < kinds.share), d.s.look);
  let col = mix(stands_colour(kinds, first) * clump_light(c, near) * tone, vec3f(1.0), CANOPY_SNOW * b.snow);
  share *= unshown * leafy;
  dark = mix(gloom, min(dark, 1.0), unshown);
  // (The lower foliage shows between the specks as far as they show as crowns, `specks_show`.)
  let below = over_cover(darkened(dst, dark), UNDER_FOLIAGE * lower, foliage * mix(1.0, specks_show(w, e), unshown));
  return vec4f(col * share, share) + below * (1.0 - share);
}
// Crowns `w` m across that cover `crowns` of the ground at `at`, seen at `e` m a pixel, whose shadows darken it `dark`
// on the mean, noise streams from `k`: each a lit dome (crowns.wgsl `specks`) over its own speck laid `DOME_SHADOW` of
// its width south-east, the shadows as dark on the mean as the field's shade and none darker than a crown's shadow
// (`CROWN_SHADOW`); specks `SPECK_LEAST_PX` pixels across at least (groups of crowns where one takes less). Where no
// speck can show, the crowns' share and shade as they are.
struct Domes { s: Specks, dark: f32 }
fn domes(at: vec2f, w: f32, crowns: f32, e: f32, dark: f32, k: i32) -> Domes {
  if (crowns <= 0.0 || SPECK_PX.x * least_e() >= SPECK_MOST_M || SPECK_PX.x * e >= SPECK_MOST_M) { return Domes(Specks(crowns, 1.0, 0.5, 0.0), dark); }
  let sw = max(w, SPECK_LEAST_PX * e);
  let laid = specks(at - DOME_SHADOW * sw * vec2f(1.0), sw, crowns, e, k).on;
  return Domes(specks(at, sw, crowns, e, k), min(dark * laid / max(crowns, 1e-3), CROWN_SHADOW));
}
// The cover `dst` (premultiplied) with colour `rgb` laid over it covering `a` of it.
fn over_cover(dst: vec4f, rgb: vec3f, a: f32) -> vec4f { return vec4f(rgb * a, a) + dst * (1.0 - a); }
// The cover `dst` (premultiplied) under a shadow `dark` deep: what lies below darkened, the shadow's own cover added.
fn darkened(dst: vec4f, dark: f32) -> vec4f { return vec4f(dst.rgb * (1.0 - dark), dark + dst.a * (1.0 - dark)); }
