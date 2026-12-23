// The ground window over the view (web/src/map.ts `groundWindow`), read by the waves (wave.wgsl) and the blast's shock
// (meteor_shock.wgsl): a program that uses this declares `fine_tex`, the window's texels (red, green: the height; blue: the
// depth of the liquid standing on it, shaders/shore.wgsl).

// The window's texels the point `at` (m from the map's corner) lies among, the share of the way to the next, and whether it
// lies inside the window.
struct Fine { i: vec2i, f: vec2f, inside: bool, share: f32 }
fn fine_at(at: vec2f, window: vec4f) -> Fine {
  let n = f32(textureDimensions(fine_tex).x);
  let q = (at - window.xy) / max(window.zw, vec2f(1e-3)) * n - 0.5;
  let i = vec2i(floor(q));
  let inside = window.z > 0.0 && all(q >= vec2f(0.0)) && all(q < vec2f(n - 1.0));
  // (Its share fades out over `FINE_BAND` texels at its edge, where the page's coarse squares take over: no seam shows.)
  let to_edge = min(min(q.x, q.y), min(n - 1.0 - q.x, n - 1.0 - q.y));
  return Fine(i, q - floor(q), inside, select(0.0, ease(0.0, FINE_BAND, to_edge), inside));
}
// The window's share fades out over this many texels at its edge.
const FINE_BAND = 24.0;
// The ground's height there, m, and the depth of the liquid standing on it, m (bilinear over the window's texels).
fn fine_ground(c: Fine) -> vec2f {
  var out = vec2f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let t = textureLoad(fine_tex, c.i + o, 0) * 255.0;
    let w = select(1.0 - c.f.x, c.f.x, o.x == 1) * select(1.0 - c.f.y, c.f.y, o.y == 1);
    let d = t.b / 255.0;
    out += w * vec2f((t.r * 256.0 + t.g) / 65535.0 * 4096.0 - 256.0, 64.0 * d * d);
  }
  return out;
}

