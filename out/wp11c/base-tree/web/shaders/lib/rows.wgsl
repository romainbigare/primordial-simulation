// A row of the live layer's row table (web/src/live-rows.ts): `texels` texels side by side, rows laid across the texture, as
// many in a line as fit; the texture's width says how many.

// The texel `k` of row `n` of the table `rows` of `texels` texels a row.
fn row_texel(rows: texture_2d<f32>, n: u32, k: i32, texels: i32) -> vec4f {
  let across = u32(textureDimensions(rows).x) / u32(texels);
  return textureLoad(rows, vec2i(i32(n % across) * texels + k, i32(n / across)), 0);
}
