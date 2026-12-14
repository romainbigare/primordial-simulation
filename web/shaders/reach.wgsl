// uses: draw.wgsl cells.wgsl
// Of each cell of a block of a tree tile, the cells about it whose marks reach into it (lib/cells.wgsl `reach_of`),
// worked out once after the marks of the block and of the blocks about it are decided (marks.wgsl; web/src/tree-tiles.ts), a texel a cell as
// the marks' are, so a pixel of the cover (cover.wgsl) looks only at those.

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let t = vec2i(floor(v.px));
  let l = cover.here.w;
  here_tile(l);
  return word_bytes(reach_of(l, vec2f(t - cover.here.xy - vec2i(BLOCK_CELLS))));
}
