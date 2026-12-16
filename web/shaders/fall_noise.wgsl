// uses: draw.wgsl water.wgsl style.wgsl season.wgsl
// The noise the leaves fall by (web/src/plate-compose.ts `bake`, plates.wgsl `fallen`): one period of the noise of stream `LEAF_FALL_STREAM`, 0..1, `FALL_NOISE_CELL` texels a cell,
// drawn once. The compose reads it between its texels, where it worked the noise out for each pixel.

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let p = (floor(v.px.xy) + 0.5) / f32(FALL_NOISE_CELL);
  return vec4f(0.5 + 0.5 * noise(p, LEAF_FALL_STREAM).x, 0.0, 0.0, 1.0);
}
