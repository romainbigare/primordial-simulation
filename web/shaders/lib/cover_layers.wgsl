// The plant cover as a field (web/src/canopy.ts `CoverField`), drawn in the live map's ground (land.wgsl) where its
// plants take too few pixels to be drawn as marks (cover.wgsl): of each lattice of marks the colour its plants cover
// the ground with and the share they cover, blended between the squares' centres, at their mean, the ground between
// darkened by their shadows; and the herbs as a sward with their flowers, at every scale. So the far and the near pictures come from
// the same numbers. Nothing stands where liquid stands over the roots or under snow.

struct CoverLook {
  // Of each lattice: its cell's side, m (0: no square holds it), and 1 where any of its marks takes enough pixels to show
  // (each by the width of its lattice's marks where it stands, the rest is the field, `lattice_field`); w is not read.
  sides: vec4f, shown: vec4f,
  // How strongly its marks cover the map; y, z and w are not read.
  look: vec4f,
}
@group(0) @binding(14) var<uniform> cover_look: CoverLook;
// The field of the latest frame in its layers, then the field of the frame before in as many layers after them
// (`field_layers`); the layers of the plants' colours, shares, heights and roots, of the patches' fields and of the
// dead walls (their weight, height, years and lie) blend between the frames (`field_texel`, `field_tap`: amounts); where
// the patches lie is the latest's alone.
@group(0) @binding(15) var cover_field_tex: texture_2d_array<f32>;
@group(0) @binding(16) var cover_field_sampler: sampler;
// The layers the ground job makes (lib/mark_ground.wgsl), `MADE_LAYERS` for each patch of a cell (the first patch's, then the others'), for the latest frame, then
// for the frame before in as many layers after them: a texture of their own, which the job writes and the field it reads (the crowns, the rain) is not.
@group(0) @binding(47) var cover_made_tex: texture_2d_array<f32>;
// The layers of the field of one frame.
fn field_layers() -> i32 { return i32(textureNumLayers(cover_field_tex)) / 2; }
// Layer l of the field at texel q, between the frame before and the latest.
fn field_texel(q: vec2i, l: i32) -> vec4f {
  let latest = textureLoad(cover_field_tex, q, l, 0);
  if (between_share() >= 1.0) { return latest; }
  return between_amount(textureLoad(cover_field_tex, q, l + field_layers(), 0), latest);
}
// The made layer `l` (`GROUND_LAYER`, `COUNT_LAYER`) of the patch `which` of a cell (0: the first), at texel q, between the frame before and the latest.
fn made_texel(q: vec2i, which: i32, l: i32) -> vec4f {
  let at = which * MADE_LAYERS + l - FIELD_LAYERS;
  let latest = textureLoad(cover_made_tex, q, at, 0);
  if (between_share() >= 1.0) { return latest; }
  return between_amount(textureLoad(cover_made_tex, q, at + i32(textureNumLayers(cover_made_tex)) / 2, 0), latest);
}

// The layers of the field after the lattices' (layout.wgsl, written from web/shade/src/layout.rs; paint.ts `FIELD`): the herbs' sward and their flowers, and the part of
// the sward and of the lattice of stands (`STANDS`, the trees') that is its first kind.
// Of each lattice and the sward (red, green, blue, alpha): its plants' mean height, m, the share of the ground they
// cover where their roots hold (their cover over the core's `Cover::rooted`) and the mean depth of loose ground their
// roots need, m (`Cover::need`; none where they are held everywhere) (paint.ts `Paint.putStand`).
// Of each lattice: its marks' mean width, m (canopy.ts `FIELD.wide`), and the share of the ground its shadows fall on
// (`FIELD.shade`), which they darken by `CROWN_SHADOW` (draw.wgsl); in its fourth number the share of
// the ground under crowns whose leaves fall this month (canopy.ts `leavesFalling`).
// Of each square, 1 where its cell holds land or a kind stands in it (canopy.ts `FIELD.land`); a square with neither
// holds 0 in every layer. A blend between the squares' centres is over the squares with cover alone, their weights
// made whole (`on_land`): a square with none is no bare ground beside them. A blend whose cover's squares weigh less
// than `LAND_LEAST` is none (it lies out in the liquid, where no cover is drawn).
const LAND_LEAST = 1e-3;
// Of the sward and of the lattice of stands, what the kinds but the first make (canopy.ts `FIELD`).
// Of the plants that stand in liquid (canopy.ts `FIELD.wet`): the share of the cover that is of kinds the core stands
// on the ground under liquid there, the depth they stand in (down to their line), m, and the herbs' depth and height, m.
// Of each lattice and the sward, the share of the ground their leaves close (canopy.ts `FIELD.leaves`): a lattice's own
// layer holds the ground its crowns cover as their wood holds them, all year, so its clumps keep their places, near and
// far; as far as they stand bare its crowns are drawn seen through, and shade less (`leafy_at`: the share of the cover
// in leaf, the ratio of the two blends; `cover_field`, `lattice_field`; mark.wgsl `crowns_over`).
// The patches of a cell's cover (the core's `cover::PATCHES`, laws.md 3): a square's field above is its cell's first
// patch's, made of that patch's kinds; the field has `FIELD_LAYERS` layers a patch. Then two layers of where its
// cell's other patches lie (canopy.ts `PLACES`: where the edit that made each lay, the core's `Patch::foot`: a circle
// about its brush's centre, which may lie outside the cell, and in the second layer's z and w the level each lies
// under, m, where it is the cell's lowest ground, a flood's; -1e4 for none), five of the dead walls on each of its patches, their height, the years
// since they died (canopy.ts `DEAD`, `patch_dead`) and how they lie, east and south (from `DEAD_LAYER` + 3: the core's
// `Patch::lie`, a unit vector foot to top along each trunk a blast felled, none for one standing, meaned: its length
// the share lying), and from `PATCH_FIELDS` the field of each other patch, made of its own kinds, `FIELD_LAYERS` layers
// each (canopy.ts `patchLayer`).
// A patch is the ground of its cell nearest its point (the core's `inside::patch_ground`): a disc about the point, cut by
// its cell's edges. It is drawn on ground warped by up to `PATCH_WARP` of a square's side along the slope of noise
// `PATCH_LOBES` of a side across, and a share `PATCH_FINE.x` of that along noise `PATCH_FINE.y` times finer, each way
// no farther than `PATCH_WARP_MOST` of a side (under half: the cell a point is drawn in is one of the four about it),
// eased into that bound (a tanh), not cut at it, so no stretch of ground moves by one same step (a cut warp would draw
// a cell's edge there as a straight line, moved by the bound): so a patch's edge and its cell's are winding lines, its size its own (the edge of a burn or of a gap follows the
// ground and the stands about it, not a circle or a square), and on the mean each patch keeps its share of the ground.
const PATCH_WARP = 0.16; const PATCH_LOBES = 0.55; const PATCH_FINE = vec2f(0.35, 4.0); const PATCH_WARP_MOST = 0.4;
// A patch meets the rest of its cell over a margin `PATCH_EDGE_M` either way of its edge, and a cell's ground its
// neighbour's over `CELL_EDGE_M` (ragged.wgsl `meet`, the patches of each from twice that across, noise streams from
// `PATCH_NOISE`): the stands of a gap or a burn thin into those about it over the whole margin, and a cell's numbers
// are its mean over its square, its edge no line on the ground. A mark's foot draws its patch and its cell by the
// share each takes there, with its own draw fixed at its place to `FOOT_DRAW_M`.
const PATCH_EDGE_M = 250.0; const CELL_EDGE_M = 500.0; const PATCH_NOISE = 213; const FOOT_DRAW_M = 0.01;
// Two patches of one cell that touch meet over a zone `PATCH_MEET_M` m either way of where they are equally deep
// (ragged.wgsl `meet`, its own noise stream after the margins'), fading over `PATCH_MEET_SOFT` of it and fingered by
// the patches of every size down to the pixel: both are read there, each by its share, so two stands of different
// kinds interlock with a mixed zone and stray clumps on both sides, not along a drawn line. Inside the zone the two
// share the ground in clumps from `PATCH_CLUMP_M` across down to the pixel (each point the one its share passes the
// clumps' number for, ragged.wgsl `ragged`, `PATCH_CLUMP_OCTAVES` octaves made about even over 0..1, eased over
// `PATCH_CLUMP_EASE` of it), not as a blend of colours; and near the middle of the zone each is drawn `PATCH_PULL` of
// the way to the two's mean (`patch_near`: 1 where they take the point evenly), so two neighbours' hues meet. The
// zone's fingers start at `PATCH_FINGER_M` across (a quarter of the zone's width): larger ones would bend the line
// where the two are equally deep, which is all but straight (two discs' radii less their distances), only over
// kilometres, and seen near it would read as a ruled line through the stands.
const PATCH_FINGER_M = 75.0;
const PATCH_MEET_M = 150.0; const PATCH_MEET_SOFT = 1.0; const PATCH_CLUMP_M = 60.0; const PATCH_CLUMP_OCTAVES = 3;
const PATCH_CLUMP_EASE = 0.2; const PATCH_CLUMP_STREAM = 460; const PATCH_PULL = 0.3;
// Kinds grow in stands of their own: a plant is of its square's first kind (canopy.ts `Paint`) where a smooth draw fixed
// in the world, mixed with `STAND_MIX` of the plant's own draw, falls within the first kind's share; so a kind's stands
// are patches about as large as the noise's cells (`STAND_M` the trees', `SWARD_STAND_M` the herbs') with mixed edges,
// and each kind keeps its share (draw.wgsl `noise_turned`, made even over 0..1).
const STAND_M = 60.0; const SWARD_STAND_M = 5.0; const STAND_MIX = 0.35;
// Far away a canopy's tone varies gently: the stands fade into their mean where a pixel takes from `STAND_CALM_E` to
// twice as many m (a view some kilometres across), so only real differences (forest and meadow, leafy and bare, turned
// and green) show there. Nearer, a stand shows its kinds' patches where its single trees will show them, so they do
// not appear as the view comes near.
const STAND_CALM_E = 8.0;
// Thin ground is poor: the herbs cover from `THIN_COVER` of their share where the loose ground is `THIN_FROM_M` m deep
// or less to all of it from `THIN_TO_M` m, so the ground's own colour shows through toward the bed's.
const THIN_COVER = 0.25; const THIN_FROM_M = 0.05; const THIN_TO_M = 0.5;
// The light the trees leave the kinds below on the mean of a square is counted no less than this, so a square its
// trees close does not heap its low kinds on its last open ground.
const LIT_LEAST = 0.05;
// Snow lies on the trees' crowns as on the ground under them, up to this share of their colour seen from afar (the
// evergreen ones hold it; the bare ones are thin and dark).
const CANOPY_SNOW = 0.35;
