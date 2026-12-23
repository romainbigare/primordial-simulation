// The clods' and the dust's atlas (textures/clods.webp, bake/clods.py), straight alpha, in the screen's shares, read by
// the soil and the dust (blow_soil.wgsl, blow_dust.wgsl): a cell holds a lump with its middle at the cell's middle and its
// radius `blow.clay.w` px; where a lump's picture is read, its mip level is the pixel's size (the atlas holds its levels).

@group(0) @binding(4) var boot_sampler: sampler;
@group(0) @binding(5) var clay_tex: texture_2d<f32>;

// How coarse a clod's picture is read at most (mip level): its cells' margins keep the neighbours out up to it.
const CLAY_LOD_MOST = f32(CLOD_MIPS - 1);
