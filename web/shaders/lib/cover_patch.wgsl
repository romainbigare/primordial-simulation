// A blend `v` of a layer over the squares about a point, of which the squares with land weigh `held`, as a blend over
// those squares alone (`LAND_LAYER`).
fn on_land(v: vec4f, held: f32) -> vec4f { return select(vec4f(0.0), v / held, held > LAND_LEAST); }

// What the squares with land weigh at the point `cover_field` draws, plainly blended (`field_at`) and through the
// squares' centres (`field_smooth`): read once a pixel (`land_weights`), as every layer read there shares them. Where
// no cover field is drawn (the marks, cover.wgsl) they stay 1 and a layer is read as it is.
var<private> land_plain: f32 = 1.0;
var<private> land_smooth: f32 = 1.0;

// Of the point a pixel or a mark's foot reads the field at (`cell_patch_at`, set once with `land_weights`, as every
// layer read there shares them): the square of the cell it lies in (`patch_of`), the patch past the first of that
// cell's cover it lies nearest the inside of (0: none, the rest of its cell) and the share of the point that patch
// takes; the squares of the cells across the nearest of its cell's edges along x and y, and the share of the point
// each takes (`PatchAt`).
var<private> cell_patch: i32 = 0;
var<private> patch_cell: vec2i = vec2i(0);
var<private> patch_share: f32 = 0.0;
// The share of the point the cell's other patch takes (where two meet, `PatchAt.second`), and how near the two's
// middle the point lies (`PatchAt.near`).
var<private> other_share: f32 = 0.0;
var<private> patch_near: f32 = 0.0;
var<private> cell_across: vec2i = vec2i(0);
var<private> across_share: vec2f = vec2f(0.0);

// Of the point `at`, m from the map's north-west corner, seen at `e` m a pixel: the square of the cell its warped place
// lies in (`PATCH_WARP`; x -1 off the map), the patch past the first of that cell's cover (view/src/stands.rs `places`,
// canopy.ts `PLACES`) it takes the most of (0: none) and the share of the point that patch takes, and the cell's other
// patch's where the two meet (`PATCH_MEET_M`), as they meet the rest of their cell over its margin (`PATCH_EDGE_M`, ragged.wgsl `meet`) and as far as the point is its cell's;
// the steps to the cells across the nearer of its cell's edges along x and along y, and the share of the point each
// takes, as the cells meet across their edges over theirs (`CELL_EDGE_M`: so the rest of a cell, and its dead walls,
// meet its neighbours' over a band, not along a line). A patch is its own cell's alone (the cell across does not read
// it): it thins out to none at its cell's edge (its share of the point times one less twice the cells' across, each
// way), the edge's patches fingering it into the cells' meeting band, so it meets no cell's edge along a line. Where
// no cell holds a patch (the field has no patch's layers) no noise is read: the square the point lies in, none of its
// neighbours'. With `cells` the shares of the cells across are found everywhere (as a mark's foot reads them).
// Any level above this is a flood patch's (view/src/stands.rs `NOT_LOW_M`, -1e4, none), and how far a point lies inside
// or outside its level's contour is held to `LOW_REACH_M` m (a flat shore's contour lies kilometres off).
const NOT_LOW_LEAST_M = -9000.0; const LOW_REACH_M = 400.0; const LOW_SLOPE_LEAST = 0.02;
// How far under the contour of level `level` a point on ground `g` (height, slope east and south), `off` squares east and
// south of the patch's point, lies, in squares of `side` m: its height over the flood's surface (its height less the
// surface's rise `tilt` a m from the point) under the level, over the slope of the ground against the surface's.
fn low_inside(level: f32, tilt: vec2f, off: vec2f, g: vec3f, side: f32) -> f32 {
  let over = g.x - dot(tilt, off * side);
  return clamp((level - over) / max(length(g.yz - tilt), LOW_SLOPE_LEAST), -LOW_REACH_M, LOW_REACH_M) / side;
}
// How far inside a patch a point lies, in squares: `reach` inside its reach and, of a flood's (`low`), `under` its level's
// contour too (`low_inside`), the lesser.
fn held(reach: f32, under: f32, low: bool) -> f32 {
  return select(reach, min(reach, under), low);
}
// Whether the cell of square `c` (held on the map) is the sea's (land_state.wgsl `state_on`: its air's fall marked under
// none), holds no cover, or holds a flood patch (`NOT_LOW_LEAST_M`).
fn drowned_or_dry(c: vec2i) -> bool {
  let at = clamp(c, vec2i(0), vec2i(land.map.yz) - 1);
  let b = textureLoad(cover_field_tex, at, PLACES_LAYER + 1, 0);
  return cell(GROUND, at).z < 0.0 || textureLoad(cover_field_tex, at, LAND_LAYER, 0).x <= 0.0 || b.z > NOT_LOW_LEAST_M || b.w > NOT_LOW_LEAST_M;
}
struct PatchAt { cell: vec2i, which: i32, share: f32, step: vec2i, across: vec2f, second: f32, near: f32 }
fn patch_of(at: vec2f, e: f32, cells: bool) -> PatchAt {
  let side = land.map.x;
  var s = at / side;
  let patches = field_layers() > PATCH_FIELDS;
  if (patches) {
    let lobes = noise(at / (PATCH_LOBES * side), 211).yz + PATCH_FINE.x * noise(PATCH_FINE.y * at / (PATCH_LOBES * side), 212).yz;
    // (tanh of a large number overflows in some shaders: past 10 it is 1 to the last bit of a 32-bit float.)
    s += PATCH_WARP_MOST * tanh(clamp(PATCH_WARP * lobes / PATCH_WARP_MOST, vec2f(-10.0), vec2f(10.0)));
  }
  let q = vec2i(floor(s));
  var out = PatchAt(q, 0, 0.0, vec2i(0), vec2f(0.0), 0.0, 0.0);
  if (any(q < vec2i(0)) || any(q >= vec2i(land.map.yz))) { out.cell.x = -1; return out; }
  if (!patches) { return out; }
  // The cells across: how far past the edge between the lower and the higher cell along each axis the point lies, m,
  // and the higher's share.
  let o = s - vec2f(q);
  let up = o >= vec2f(0.5);
  out.step = vec2i(select(-1, 1, up.x), select(-1, 1, up.y));
  let past = (o - select(vec2f(0.0), vec2f(1.0), up)) * side;
  let a = textureLoad(cover_field_tex, q, PLACES_LAYER, 0);
  // (Unless `cells` asks for them, the shares of the cells across are found only where they are read: in a cell that
  // holds a patch and about dead walls, `dead_here`.)
  if (cells || a.z > 0.0 || walls_about(q, out.step)) {
    let higher = vec2f(meet(at, e, past.x, CELL_EDGE_M, 1.0, 0.0, 0.0, 2.0 * CELL_EDGE_M, PATCH_NOISE + 1), meet(at, e, past.y, CELL_EDGE_M, 1.0, 0.0, 0.0, 2.0 * CELL_EDGE_M, PATCH_NOISE + 2));
    out.across = select(1.0 - higher, higher, up);
  }
  if (a.z <= 0.0) { return out; }
  let b = textureLoad(cover_field_tex, q, PLACES_LAYER + 1, 0);
  // How far inside each patch's reach the point lies, m, and the second's share of the two where they meet
  // (`PATCH_MEET_M`): as the core lays them, the first takes its ground first and the second the ground inside it
  // that the first leaves; the patch that takes the more of the point is its own (`which`), the other its `second`.
  // Each holds the points within its reach of its point; a flood's (its level in `b.z` or `b.w`, tape `NOT_LOW_M` where
  // none) only those whose ground lies under its level too, as the core lays it (`inside::patch_ground`): how far inside
  // it a point lies is the lesser of how far inside its reach and how far under its level's contour, along the ground's
  // slope (`low_inside`), in squares. The ground is the samples' (rock_flows.wgsl `coarse_ground`), which the core lays the
  // patch by, not the fine ground: on a flat plain the level lies a few cm from the samples' heights, and the fine
  // ground's hollows under it would show the patch's plants in another patch's ground.
  let low1 = b.z > NOT_LOW_LEAST_M;
  let low2 = b.w > NOT_LOW_LEAST_M && b.y > 0.0;
  var ground = vec3f(0.0);
  if (low1 || low2) { ground = coarse_ground(at); }
  let tilts = textureLoad(cover_field_tex, q, PLACES_LAYER + 2, 0);
  let under = vec2f(low_inside(b.z, tilts.xy, o - a.xy, ground, side), low_inside(b.w, tilts.zw, o - vec2f(a.w, b.x), ground, side));
  var inside = held(a.z - length(o - a.xy), under.x, low1);
  var t = 0.0;
  if (b.y > 0.0) {
    let deep = held(b.y - length(o - vec2f(a.w, b.x)), under.y, low2);
    // (How far the point lies inside the second and outside the first, the lesser, is found on the ground unwarped:
    // the warp's fine noise folds the line between two patches so tightly that the zone about it would shrink to a few
    // metres.)
    let plain = at / side - vec2f(q);
    let between = min(held(b.y - length(plain - vec2f(a.w, b.x)), under.y, low2), -held(a.z - length(plain - a.xy), under.x, low1));
    t = meet(at, e, between * side, PATCH_MEET_M, PATCH_MEET_SOFT, 0.0, 0.0, PATCH_FINGER_M, PATCH_NOISE + 3);
    out.near = 1.0 - abs(2.0 * t - 1.0);
    if (t > 0.0 && t < 1.0) {
      let u = 0.5 + 0.5 * ragged(at, e, PATCH_CLUMP_M, PATCH_CLUMP_OCTAVES, PATCH_CLUMP_STREAM);
      t = smoothstep(u - PATCH_CLUMP_EASE, u + PATCH_CLUMP_EASE, t);
    }
    inside = max(inside, deep);
  }
  if (inside * side <= -2.0 * PATCH_EDGE_M) { return out; }
  // (A point under a flood patch's level is its own cell's along an axis whose cell across holds no land, or a flood
  // patch of its own: the drowned ground runs on to the shore and across the cells' edge, as the core lays it
  // (`inside::patch_ground`), and does not thin out to the cell across's living rest.)
  if ((low1 || low2) && inside > 0.0) {
    out.across *= vec2f(select(1.0, 0.0, drowned_or_dry(q + vec2i(out.step.x, 0))), select(1.0, 0.0, drowned_or_dry(q + vec2i(0, out.step.y))));
  }
  out.which = select(1, 2, t > 0.5);
  let own = clamp(1.0 - 2.0 * out.across, vec2f(0.0), vec2f(1.0));
  let both = meet(at, e, inside * side, PATCH_EDGE_M, 1.0, 0.0, 0.0, 2.0 * PATCH_EDGE_M, PATCH_NOISE) * own.x * own.y;
  out.share = both * max(t, 1.0 - t);
  out.second = both - out.share;
  return out;
}

// Set the point's cells and patch (`cell_patch`...) at `at`, seen at `e` m a pixel (`patch_of`; off the map: the
// first patch of no cell).
fn cell_patch_at(at: vec2f, e: f32) {
  let p = patch_of(at, e, false);
  cell_patch = p.which;
  patch_cell = p.cell;
  patch_share = p.share;
  other_share = p.second;
  patch_near = p.near;
  cell_across = p.step;
  across_share = p.across;
}

// The patch a mark's foot at `at` stands in, and its cell's square (x, y, z; -1 off the map): one look, not a share,
// so its plants are its patch's or the rest's alone, of one cell; each drawn by the share it takes there (`patch_of` at
// no size of a pixel, every scale of the margins' patches shown) against the foot's own draws, so the marks thin over a
// margin as the field does.
fn foot_patch(at: vec2f) -> vec3i {
  let p = patch_of(at, 0.0, true);
  if (p.cell.x < 0) { return vec3i(-1, 0, 0); }
  let place = vec2i(floor(at / FOOT_DRAW_M));
  let draw = vec3f(f32(lowbias(place, PATCH_NOISE) & 1023u), f32(lowbias(place, PATCH_NOISE + 1) & 1023u), f32(lowbias(place, PATCH_NOISE + 2) & 1023u)) / 1024.0;
  let cell = p.cell + vec2i(select(0, p.step.x, p.across.x > draw.x), select(0, p.step.y, p.across.y > draw.y));
  // (The patches are their own cell's: their shares are of the point and that cell's alone.)
  let mine = 1.0 / max((1.0 - p.across.x) * (1.0 - p.across.y), 1e-6);
  let first = all(cell == p.cell) && p.share * mine > draw.z;
  let second = all(cell == p.cell) && !first && (p.share + p.second) * mine > draw.z;
  return vec3i(select(select(0, 3 - p.which, second), p.which, first), cell);
}
// Set `cell_patch`, `patch_cell` and `patch_share` at a mark's foot at `at` (`foot_patch`, which it returns), and no
// cells across.
fn foot_patch_at(at: vec2f) -> vec3i {
  let p = foot_patch(at);
  cell_patch = max(p.x, 0);
  patch_cell = p.yz;
  patch_share = select(0.0, 1.0, p.x > 0);
  other_share = 0.0;
  patch_near = 0.0;
  across_share = vec2f(0.0);
  return p;
}

// Of patch `p` of the cell of square `q` (`foot_patch`): the dead walls flames left standing on it, kg a m² of its
// land, the height they stood to, m, and the years since they died (view/src/stands.rs `dead`); none off the map.
fn patch_dead(p: vec3i) -> vec3f {
  if (p.x < 0) { return vec3f(0.0); }
  let q = clamp(p.yz, vec2i(0), vec2i(land.map.yz) - 1);
  return vec3f(field_texel(q, DEAD_LAYER)[p.x], field_texel(q, DEAD_LAYER + 1)[p.x], field_texel(q, DEAD_LAYER + 2)[p.x]);
}

// Of patch `p` of the cell of square `q`: how its dead trunks lie, east and south (`Patch::fell`: the mean of the unit
// vectors from foot to top along the trunks a blast felled, none for one standing; its length the share lying).
fn patch_fell(p: vec3i) -> vec2f {
  if (p.x < 0) { return vec2f(0.0); }
  let q = clamp(p.yz, vec2i(0), vec2i(land.map.yz) - 1);
  return vec2f(field_texel(q, DEAD_LAYER + 3)[p.x], field_texel(q, DEAD_LAYER + 4)[p.x]);
}

// Whether dead walls stand on the rest of the cell of square `q` or of a cell across its nearer edges, `step` away
// (`dead_here`): where none does, the shares of the cells across weigh none.
fn walls_about(q: vec2i, step: vec2i) -> bool {
  var walls = false;
  for (var k = 0; k < 4; k++) {
    let c = clamp(q + vec2i(select(0, step.x, k % 2 == 1), select(0, step.y, k / 2 == 1)), vec2i(0), vec2i(land.map.yz) - 1);
    walls = walls || field_texel(c, DEAD_LAYER).x > 0.0;
  }
  return walls;
}

// The dead walls standing at the point the field is read at (`land_weights`), as `patch_dead` gives them: of the rest
// of its cell and of the cells across its edges by the share of the point each takes (`across_share`), and of its
// patch by its share; the heights and years weighed by the walls.
fn dead_here() -> vec3f {
  if (patch_cell.x < 0) { return vec3f(0.0); }
  var walls = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    let across = vec2<bool>(k % 2 == 1, k / 2 == 1);
    let w = select(1.0 - across_share.x, across_share.x, across.x) * select(1.0 - across_share.y, across_share.y, across.y);
    if (w <= 0.0) { continue; }
    let d = patch_dead(vec3i(0, patch_cell + vec2i(select(0, cell_across.x, across.x), select(0, cell_across.y, across.y))));
    walls += w * d.x * vec3f(1.0, d.y, d.z);
  }
  // The patches take their shares of the point from the rest of their own cell.
  if (patch_share > 0.0) {
    let own = patch_dead(vec3i(0, patch_cell));
    let d = patch_dead(vec3i(cell_patch, patch_cell));
    walls += patch_share * (d.x * vec3f(1.0, d.y, d.z) - own.x * vec3f(1.0, own.y, own.z));
    if (other_share > 0.0) {
      let o = patch_dead(vec3i(3 - cell_patch, patch_cell));
      walls += other_share * (o.x * vec3f(1.0, o.y, o.z) - own.x * vec3f(1.0, own.y, own.z));
    }
  }
  return vec3f(walls.x, walls.yz / max(walls.x, 1e-9));
}

// Layer l of the field of the patch `cell_patch` of its cell `patch_cell` (one past the first: its own,
// `PATCH_FIELDS`): its square's alone, not blended with its neighbours', whose cells' patches are not its.
fn patch_field(l: i32) -> vec4f { return patch_field_of(cell_patch, l); }
// Layer l of the field of patch `which` of the cell `patch_cell`.
fn patch_field_of(which: i32, l: i32) -> vec4f {
  if (l >= FIELD_LAYERS) { return made_texel(patch_cell, which, l); }
  return field_texel(patch_cell, PATCH_FIELDS + (which - 1) * FIELD_LAYERS + l);
}
// Layer l of the patches at the point alone, each by its share of them (`patch_share`, `other_share`), pulled toward
// their mean near their middle (`PATCH_PULL`).
fn patches_field(l: i32) -> vec4f {
  let f = patch_field(l);
  if (other_share <= 0.0 && patch_near <= 0.0) { return f; }
  let g = patch_field_of(3 - cell_patch, l);
  return mix(mix(f, g, other_share / (patch_share + other_share)), 0.5 * (f + g), PATCH_PULL * patch_near);
}

// Layer l of the field read as `plain` without the patch, with the patch's (`patch_field`) over the share of the
// point it takes.
fn with_patch(plain: vec4f, l: i32) -> vec4f {
  if (patch_share <= 0.0) { return plain; }
  return mix(plain, patches_field(l), patch_share + other_share);
}

// Set `land_plain` and `land_smooth` at `at`, m from the map's north-west corner (the patch is found after,
// `cell_patch_at`).
fn land_weights(at: vec2f) {
  let uv = at / (land.map.x * land.map.yz);
  land_plain = select(field_tap(uv, LAND_LAYER).x, 0.0, any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)));
  land_smooth = spline_field(at, LAND_LAYER).x;
}

// The field of layer l at `at` through its texels' centres as a B-spline (draw.wgsl `b_spline`), read in four bilinear
// reads in place of nine texels: along each axis the weights of the first two texels are read as one tap at their
// weighted mean (the GPU blends the two by it, Sigg and Hadwiger 2005), the third alone. The sampler holds the edge
// texel past the map's edge, as the texels' clamp did.
fn spline_field(at: vec2f, l: i32) -> vec4f {
  let c = b_spline(at / land.map.x - 0.5);
  let dims = vec2f(textureDimensions(cover_field_tex).xy);
  let pair = vec2f(c.wx.x + c.wx.y, c.wy.x + c.wy.y);
  let centre = vec2f(c.i) + 0.5;
  let near = (centre - vec2f(1.0) + vec2f(c.wx.y, c.wy.y) / pair) / dims;
  let far = (centre + vec2f(1.0)) / dims;
  return pair.x * pair.y * layer_tap(near, l)
    + pair.x * c.wy.z * layer_tap(vec2f(near.x, far.y), l)
    + c.wx.z * pair.y * layer_tap(vec2f(far.x, near.y), l)
    + c.wx.z * c.wy.z * layer_tap(far, l);
}

// The field of lattice l at `at`, m from the map's north-west corner: the colour its marks cover the ground with (a
// reflectance, premultiplied) and the share they cover, blended over the squares with land (`on_land`, `land_plain`);
// over the share of the point a patch past the first of its cell's cover takes (`patch_share`), that patch's
// (`with_patch`).
fn field_at(at: vec2f, l: i32) -> vec4f {
  let uv = at / (land.map.x * land.map.yz);
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec4f(0.0); }
  if (patch_share + other_share >= 1.0) { return patches_field(l); }
  return with_patch(on_land(layer_tap(uv, l), land_plain), l);
}

// The ground, m2, one mark of each lattice covers where the blend of the squares has `ground` of ground over `count` marks a cell
// (the layers `GROUND_LAYER` and `COUNT_LAYER`, which the ground job fills: lib/mark_ground.wgsl): their quotient, so the squares'
// marks weigh by their numbers, as the blend weighs the squares. None where no mark stands.
fn mark_grounds(ground: vec4f, count: vec4f) -> vec4f { return ground / max(count, vec4f(MARK_COUNT_LEAST)); }
// The least count a mark's mean ground is divided by, where no mark stands (`mark_grounds`).
const MARK_COUNT_LEAST = 1e-9;
// The ground one mark of each lattice covers at `at`, read as `field_at` reads the field: the marks' read at their feet and the field's far away read
// it alike (`mark_ground`, cover_field.wgsl `lattice_field`), so the marks near and the field far away stand on the same amount.
fn mark_ground_at(at: vec2f) -> vec4f { return mark_grounds(field_at(at, GROUND_LAYER), field_at(at, COUNT_LAYER)); }
// That of lattice l.
fn mark_ground(l: i32, at: vec2f) -> f32 { return mark_ground_at(at)[l]; }

// The share of the cover of each lattice and of the sward (`leafy_at(at)[l]`, the sward's fourth) that its leaves close at
// `at`: the ground their leaves close (`LEAVES_LAYER`) over the ground they cover, each blended as `field_at` blends it,
// so the share of a blend of squares is its leaves' over its cover, not a blend of their shares. 1 where none covers.
fn leafy_at(at: vec2f) -> vec4f {
  let cover = vec4f(field_at(at, 0).a, field_at(at, 1).a, field_at(at, 2).a, field_at(at, SWARD_LAYER).a);
  return select(vec4f(1.0), min(field_at(at, LEAVES_LAYER) / max(cover, vec4f(1e-6)), vec4f(1.0)), cover > vec4f(1e-6));
}

// The field of lattice l at uv, blended between its texels.
fn field_tap(uv: vec2f, l: i32) -> vec4f {
  let latest = textureSampleLevel(cover_field_tex, cover_field_sampler, uv, l, 0.0);
  if (between_share() >= 1.0) { return latest; }
  return between_amount(textureSampleLevel(cover_field_tex, cover_field_sampler, uv, l + field_layers(), 0.0), latest);
}
// The made layer `l` (`GROUND_LAYER`, `COUNT_LAYER`) of a cell's first patch at uv, blended between its texels.
fn made_tap(uv: vec2f, l: i32) -> vec4f {
  let at = l - FIELD_LAYERS;
  let latest = textureSampleLevel(cover_made_tex, cover_field_sampler, uv, at, 0.0);
  if (between_share() >= 1.0) { return latest; }
  return between_amount(textureSampleLevel(cover_made_tex, cover_field_sampler, uv, at + i32(textureNumLayers(cover_made_tex)) / 2, 0.0), latest);
}
// Layer l, of the field or made by the ground job, of the first patch at uv.
fn layer_tap(uv: vec2f, l: i32) -> vec4f {
  if (l >= FIELD_LAYERS) { return made_tap(uv, l); }
  return field_tap(uv, l);
}
// The share of the ground the trees' crowns cover at `at`, m from the map's corner, as the field holds it (`STANDS`): the one source the marks' plants
// (`mark_plant`) and the ground job's (mark_ground.wgsl) take it from.
fn crowns_at(at: vec2f) -> f32 { return min(field_tap(at / (land.map.x * land.map.yz), STANDS).a, 1.0); }

// The field of lattice l at `at` through its texels' centres as a B-spline read texel by texel (draw.wgsl `b_spline`)
// over the squares with land (`on_land`, `land_smooth`): no square shows in it, and no staircase of the GPU's blend. Over
// the share of the point a patch past the first of its cell's cover takes, that patch's (`with_patch`).
fn field_smooth(at: vec2f, l: i32) -> vec4f {
  if (patch_share + other_share >= 1.0) { return patches_field(l); }
  return with_patch(on_land(spline_field(at, l), land_smooth), l);
}
