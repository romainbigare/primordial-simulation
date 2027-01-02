// Project a ground anchor on the very triangles used for terrain and picking.
// draw.src holds the sine and cosine of the camera elevation and the field size
// in CSS pixels. With no surface the view stays in the plan.
@group(0) @binding(51) var ridge_nodes: texture_2d<f32>;

fn ridge_row(point: vec2f) -> f32 {
  if (draw.src.x == 0.0) { return point.y; }
  let size = textureDimensions(ridge_nodes);
  let grid = saturate(point / draw.src.zw) * vec2f(size - 1u);
  let p = vec2i(min(vec2u(grid), size - 2u));
  let f = grid - vec2f(p);
  let a = textureLoad(ridge_nodes, p, 0).x;
  let b = textureLoad(ridge_nodes, p + vec2i(1, 0), 0).x;
  let c = textureLoad(ridge_nodes, p + vec2i(0, 1), 0).x;
  let d = textureLoad(ridge_nodes, p + vec2i(1, 1), 0).x;
  let height = select(d + (1.0 - f.x) * (c - d) + (1.0 - f.y) * (b - d),
    a + f.x * (b - a) + f.y * (c - a), f.x + f.y <= 1.0);
  return (point.y - 0.5 * draw.src.w) * draw.src.x - height * draw.src.y;
}
