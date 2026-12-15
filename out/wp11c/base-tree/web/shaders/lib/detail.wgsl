// The ground's detail up close (web/src/detail.ts): photographs of ground seen from above and tiles of ground cover
// rendered from 3D models as the map sees it (tex.wgsl `CARPETS_FROM`), each a layer of `detail_tex` with its
// mips down to its mean, laid on the map at its real size and read as a change around the colour the world gives the
// ground: the image over its mean. From afar the mips average the image to its mean, so the ground's colour there is
// the world's alone; near, the same colour shows its leaves, stones, cracks, grass and sticks. No repeat shows: a
// photograph is laid in hexagons, each turned and shifted by its own draw (`detail`), a tile of cover (whose things
// stand up the screen) in patches each shifted by its own draw (`carpet`).

// Of each photograph laid as detail (`detail`): its side in the world, m (web/textures/SOURCES.md), and its own stream
// of noise.
const DETAIL_M = array<f32, PHOTOS>(2.0, 50.0, 1.3, 3.0, 2.0, 15.0, 1.3, 2.2, 2.9, 1.3, 2.3, 2.07, 2.0, 2.35, 4.0, 3.0, 2.0, 2.17, 1.2);
const DETAIL_NOISE = array<i32, PHOTOS>(100, 102, 103, 101, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 185, 186, 187, 188, 184);
fn detail_m(t: i32) -> f32 { return DETAIL_M[t]; }
fn detail_noise(t: i32) -> i32 { return DETAIL_NOISE[t]; }
// The streams of noise of the tiles of cover: their patches' shifts and their seams' waves (`carpet`), each tile its own.
const CARPET_SHIFTS = 108; const CARPET_WAVES = 110;
// A photograph's hexagons are `DETAIL_HEX` times its side across, and meet over `DETAIL_EDGE` of their weights.
const DETAIL_HEX = 1.0; const DETAIL_EDGE = 0.12;
const CARPET_PATCH = 1.7; const CARPET_SEAM = 0.02; const CARPET_WAVE = 0.06;
// An image's own hue shows this much (the rest of its change is its lightness alone): the world gives the colour; a
// tile of cover's more (`CARPET_HUE`), its green plants on brown ground.
const DETAIL_HUE = 0.55; const CARPET_HUE = 0.95;

// The change image `t` of the array gives a colour: `a` and `b` its two layings, blended by noise `w`.
fn change_of(t: i32, a: vec3f, b: vec3f, w: f32, hue: f32) -> vec3f {
  let ratio = mix(a, b, w) / max(photo_mean(t), vec3f(1e-3));
  return mix(vec3f(dot(ratio, LUMA)), ratio, hue);
}

// Layer t of a tile of cover in patch `l` (of a lattice `CARPET_PATCH` tiles wide), shifted by the patch's draw x and,
// where nothing on the tile stands up (`flat`), turned by it: a half turn or none, and up to `FLAT_TILT` radians either
// way, so its wind ripples keep their line. `g` tiles a pixel.
const FLAT_TILT = 0.3;
fn carpet_patch(t: i32, l: Lat, x: u32, flat: bool, g: f32) -> vec3f {
  let turn = select(0.0, PI * f32((x >> 20u) & 1u) + FLAT_TILT * (f32(x >> 21u) / 1024.0 - 1.0), flat);
  let r = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn));
  let shift = vec2f(f32(x & 1023u), f32((x >> 10u) & 1023u)) / 1024.0;
  return photo(t, r * (l.f * CARPET_PATCH) + shift, r * vec2f(g, 0.0), r * vec2f(0.0, g));
}

// The change tile of cover c gives the ground's colour at the pixel, at e m a pixel. The tile is laid in patches
// `CARPET_PATCH` tiles wide, each shifted (and a flat tile turned) by its own draw (`carpet_patch`), in two lattices of
// patches half a patch apart: the pixel shows the patch of the lattice whose middle it is nearer, the two meeting by
// their heights (ragged.wgsl `height_mix`) over a seam `CARPET_SEAM` wide (of a patch), wavy by `CARPET_WAVE`, so no
// repeat shows and a pixel shows one patch's grass and stones, not the mean of two.
fn carpet(c: i32, e: f32) -> vec3f {
  let s = carpet_m(c);
  if (unseen(s)) { return vec3f(1.0); }
  let t = CARPETS_FROM + c;
  let pa = lat_axes(CARPET_PATCH * s, vec2f(0.0));
  let pb = lat_axes(CARPET_PATCH * s, vec2f(0.5));
  // How far the pixel lies inside its patch of each lattice (0 at its edge, 0.5 at its middle); away from the seam a
  // pixel reads one patch alone.
  let inside_a = min(min(pa.f.x, 1.0 - pa.f.x), min(pa.f.y, 1.0 - pa.f.y));
  let inside_b = min(min(pb.f.x, 1.0 - pb.f.x), min(pb.f.y, 1.0 - pb.f.y));
  let wave = CARPET_WAVE * noise_l(lat_turned(0.5 * s, vec2f(0.3)), CARPET_WAVES + c).x;
  let d = (inside_b - inside_a + wave) / CARPET_SEAM;
  if (d <= -CLAIMS_WITHIN) { return change_of(t, carpet_patch(t, pa, lowbias(pa.i, CARPET_SHIFTS + c), c == SNOW_CARPET, e / s), vec3f(0.0), 0.0, CARPET_HUE); }
  let b = carpet_patch(t, pb, lowbias(pb.i, CARPET_SHIFTS + c), c == SNOW_CARPET, e / s);
  if (d >= CLAIMS_WITHIN) { return change_of(t, b, b, 1.0, CARPET_HUE); }
  let a = carpet_patch(t, pa, lowbias(pa.i, CARPET_SHIFTS + c), c == SNOW_CARPET, e / s);
  let mean = max(dot(photo_mean(t), LUMA), 1e-3);
  return change_of(t, a, b, height_mix(d, dot(a, LUMA) / mean, dot(b, LUMA) / mean), CARPET_HUE);
}

// The change photograph t gives the ground's colour at the pixel, at e m a pixel: 1 where it averages to its mean. It
// is laid in hexagons (`hexes`, Mikkelsen 2022), each turned by any angle and shifted by its own draw (a photograph
// from above has no up), the hexagons about the pixel meeting by their heights (`hex_mix`): a stochastic tiling
// (Heitz and Neyret 2018), so no repeat shows and the mean stays the photograph's.
fn detail(t: i32, e: f32) -> vec3f { return detail_turned(t, e, 0.0, 2.0 * PI); }
// The same, each hexagon turned by its own draw within `spread` radians about a way that swings by up to a half turn
// along noise `swing_m` m across (0: none), read at the hexagon (a turn is one for all its pixels).
// A photograph finer than any pixel of the program's draws shows (draw.wgsl `unseen`) gives its mean: no change, read
// from no texel.
fn detail_turned(t: i32, e: f32, swing_m: f32, spread: f32) -> vec3f {
  let s = detail_m(t);
  if (unseen(s)) { return vec3f(1.0); }
  var h = hexes(DETAIL_HEX * s, DETAIL_EDGE);
  let least = hex_least(h);
  let mean = max(dot(photo_mean(t), LUMA), 1e-3);
  var c = array<vec3f, 3>(vec3f(1.0), vec3f(1.0), vec3f(1.0));
  for (var k = 0; k < 3; k++) {
    if (h.w[k] < least) { continue; }
    let x = lowbias(h.at[k], detail_noise(t));
    var a = spread * f32(x & 1023u) / 1024.0;
    if (swing_m > 0.0) { a += PI * noise(vec2f(h.at[k]) * (DETAIL_HEX * s / swing_m), RIPPLE_WAYS).x - 0.5 * spread; }
    let r = mat2x2f(cos(a), sin(a), -sin(a), cos(a));
    let shift = vec2f(f32((x >> 10u) & 1023u), f32((x >> 20u) & 1023u)) / 1024.0;
    c[k] = photo(t, lat(r * (1.0 / s), shift).f, r * vec2f(e / s, 0.0), r * vec2f(0.0, e / s)) / mean;
  }
  let ratio = hex_mix(h, c[0], c[1], c[2]) * mean / max(photo_mean(t), vec3f(1e-3));
  return mix(vec3f(dot(ratio, LUMA)), ratio, DETAIL_HUE);
}

// The hexagons about the pixel (Mikkelsen 2022, hex-tiling): over a lattice of equal-sided triangles whose hexagons
// are `m` m across, the three corners of the pixel's triangle (`at`) and the pixel's weight in each over `edge`
// (`w`: the corner whose weight is largest by `CLAIMS_WITHIN` alone claims it).
struct Hexes { at: array<vec2i, 3>, w: vec3f }
fn hexes(m: f32, edge: f32) -> Hexes {
  // The triangle lattice: the plane skewed so its triangles are equal-sided, 2 sqrt 3 cells a hexagon's side.
  let skew = mat2x2f(1.0, 0.0, -0.57735027, 1.15470054) * (2.0 * 1.7320508 / m);
  let l = lat(skew, vec2f(0.0));
  let z = 1.0 - l.f.x - l.f.y;
  let up = select(0, 1, z < 0.0);
  let sg = 2.0 * f32(up) - 1.0;
  let w = vec3f(-z * sg, f32(up) - l.f.y * sg, f32(up) - l.f.x * sg) / edge;
  return Hexes(array<vec2i, 3>(l.i + vec2i(up, up), l.i + vec2i(up, 1 - up), l.i + vec2i(1 - up, up)), w);
}
// The least weight of a corner of `h` that claims the pixel.
fn hex_least(h: Hexes) -> f32 { return max(h.w.x, max(h.w.y, h.w.z)) - CLAIMS_WITHIN; }
// The changes `a`, `b` and `c` of the corners of `h` met by their heights (ragged.wgsl `claim`), so a pixel shows one
// image's grains, not the mean of three.
fn hex_mix(h: Hexes, a: vec3f, b: vec3f, c: vec3f) -> vec3f {
  let least = hex_least(h);
  let claims = vec3f(select(-1e6, claim(h.w.x, height_of(a)), h.w.x >= least), select(-1e6, claim(h.w.y, height_of(b)), h.w.y >= least),
    select(-1e6, claim(h.w.z, height_of(c)), h.w.z >= least));
  let top = max(claims.x, max(claims.y, claims.z));
  let k = vec3f(claim_weight(claims.x, top), claim_weight(claims.y, top), claim_weight(claims.z, top));
  return (k.x * a + k.y * b + k.z * c) / (k.x + k.y + k.z);
}

// Soil's images lie in patches about `SOIL_IMAGE_M` m across, each on a noise of its own (streams from `SOIL_NOISE`), and
// meet the images under them over `SOIL_EDGE` of that noise (made even, 0..1) by their heights (ragged.wgsl).
const SOIL_IMAGE_M = 2.5; const SOIL_EDGE = 0.06; const SOIL_NOISE = 180;
// An image that takes this much of what is left is the last (the rest is rounding).
const TAKES_ALL = 0.999;
