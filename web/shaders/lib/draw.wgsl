// A draw of the map's renderer (web/src/gpu/): a rectangle of the target filled by a program's fragment stage. Every
// program reads it at binding 0 and has the vertex stage of lib/quad.wgsl (web/shade adds it) unless its own text has
// one. With the helpers every program may use.

struct Draw {
  // The target's size, px; the sign of its rows (-1 where the back end keeps a target's rows bottom up, WebGL2 drawing
  // into a texture, so every target's first row is its top); how strongly the draw covers what is under it, 0..1.
  size: vec2f, flip: f32, alpha: f32,
  // The rectangle drawn, px from the target's top-left corner: x, y, w, h.
  rect: vec4f,
  // What the rectangle shows of its source, in the source's uv: from (x, y) at its top-left corner to (z, w).
  src: vec4f,
  // x: the metres a pixel takes in the draw (`least_e`; 0 where the draw does not say).
  least: vec4f,
}
@group(0) @binding(0) var<uniform> draw: Draw;

// `n`, as a bound of a loop the compiler cannot take for a fixed one (a target is never narrower than none), so it
// keeps the loop rolled: Apple's Metal compiler unrolls fixed loops, and a large body unrolled (the live map's layers,
// the marks' kinds) took it minutes on a phone, holding back every frame behind it.
fn rolled(n: i32) -> i32 { return n + min(i32(draw.size.x), 0); }

// The sign that turns a screen derivative (`dpdy`) into the change down the target's rows: the card counts the rows of
// the canvas upwards and a texture's (kept with `flip` -1) downwards, so `rows_down() * dpdy(x)` is the change of `x`
// from one row of the target to the next below it, whichever target is drawn on.
fn rows_down() -> f32 { return -draw.flip; }

struct Varying {
  @builtin(position) pos: vec4f,
  // The point of the source, uv, and of the target, px from its top-left corner.
  @location(0) uv: vec2f,
  @location(1) px: vec2f,
}

const PI = 3.14159265;
// The light from the north-west, 15 degrees over the horizon (a unit vector to the sun: east, south, up): a low sun,
// under which the heights cast long shades (style.wgsl `relief_shade`). The ground's rock holds each sample's horizon
// toward the north-west (view/src/ground/horizon.rs).
const LIGHT = vec3f(-LIGHT_SIDE, -LIGHT_SIDE, LIGHT_UP);
// How a round dome seen from above is lit at its point `d` (from its middle, in its radius, east and south): the sun's
// light on its face (Lambert), whose normal is (d, the rest of a unit up), 1 at the flat ground's `LIGHT.z`. A crown
// (crowns.wgsl `dome_lit`) and a small stone (stone.wgsl `stone_speck`) are lit by it alike.
fn dome_lambert(d: vec2f) -> f32 { return dot(vec3f(d, sqrt(max(1.0 - dot(d, d), 0.0))), LIGHT); }
// The light a dome gets on the mean over its face: the up part of its normal averages 2/3 over a round dome seen from above.
// Every dome's light is read about it (`dome_lit`, `dome_relative`), so a dome drawn one by one has the mean light its
// share of the ground is given when it is not drawn.
const DOME_MEAN = 2.0 / 3.0 * LIGHT.z;
// The light at the point `d` of a dome over the dome's mean: 1 on the mean.
fn dome_relative(d: vec2f) -> f32 { return dome_lambert(d) / DOME_MEAN; }

// Where no liquid stands near a point, its surface is taken this far below the ground, m.
const NO_LIQUID_M = 1000.0;

// 0 at a, 1 at b, smooth between (a may be above b). Equal bounds make a step at them: none at them and below, all
// above (taken over `EASE_STEP`, so no division by none gives a number that is not one).
const EASE_STEP = 1e-30;
fn ease(a: f32, b: f32, x: f32) -> f32 {
  let t = clamp((x - a) / select(b - a, EASE_STEP, b == a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

// The metres a pixel takes in the draw, as the draw header says (0: not said). A plate's draw says its texel, the one
// size of every pixel in it (web/src/map-drawing.ts `drawMap`); the other programs that read the ground say none, and
// skip nothing. Detail that cannot show at that size is skipped by a branch every pixel of the draw takes alike: the
// picture is the same, and the GPU runs less code. A branch skips a part where the part's own share is none (`unseen`,
// `thing_unseen`, `speck_unseen`: the tests of `shows_at`, `as_thing` and `SPECK_PX`).
fn least_e() -> f32 { return draw.least.x; }

// Whether detail `size` m across shows at no pixel of the draw (`shows_at` is 0 from 0.75 of its size a pixel on).
fn unseen(size: f32) -> bool { return 0.75 * size <= least_e(); }

// The share of detail `size` m across that shows at `e` m a pixel: none below a pixel.
fn shows_at(size: f32, e: f32) -> f32 {
  if (unseen(size)) { return 0.0; }
  return 1.0 - ease(0.5 * size, 1.5 * size, 2.0 * e);
}

// The one rule for a thing drawn one by one (a plant's crown in the field, a tuft, a stone, a rock or a log): it shows
// as itself, against the mean of its ground, by this share of its contrast, from its size in pixels: none under
// `THING_PX.x` (it would be a speck: its colour is its ground's mean), all from `THING_PX.y`.
const THING_PX = vec2f(4.0, 8.0);
fn as_thing(size: f32, e: f32) -> f32 { return ease(THING_PX.x * e, THING_PX.y * e, size); }
// Whether a thing of `size` m shows at no pixel of the draw (`as_thing` is 0 up to `THING_PX.x` pixels).
fn thing_unseen(size: f32) -> bool { return size <= THING_PX.x * least_e(); }
// The rule for a plant's mark (living or dead), from fewer pixels: a crown is a round blot that reads as a plant from a
// pixel on, drawn from its model's small levels. A mark is a tree at its own place, so the marks take the place of the
// field's mean as the crown grows from `CROWN_FIRST_PX` pixels across (layout) to `.y`: none narrower (its place in
// the field is its cell's mean, cover_field.wgsl `lattice_field`), all from `.y`, and no tree moves at any zoom.
const CROWN_PX = vec2f(CROWN_FIRST_PX, 3.0);
fn as_crown(size: f32, e: f32) -> f32 { return ease(CROWN_PX.x * e, CROWN_PX.y * e, size); }
// Smaller than a thing's sprite, a stone is still drawn one by one as a speck (stone.wgsl `stone_speck`) and a tuft or a
// tussock as one (crowns.wgsl `specks`) from `SPECK_PX.x` pixels across, fully from `.y`; under that it melts into its mean.
const SPECK_PX = vec2f(1.0, 3.0);
// Whether a speck of `size` m shows at no pixel of the draw.
fn speck_unseen(size: f32) -> bool { return size <= SPECK_PX.x * least_e(); }

// The mix of the page's random words (lowbias32, Wellons 2018): every random number of the shaders is this mix of a
// cell and a stream, so the page has one family of hashes.
fn lowbias_mix(w: u32) -> u32 {
  var x = w;
  x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u;
  return x;
}

// A random word of the grid cell c and the stream k, fixed in the world.
fn lowbias(c: vec2i, k: i32) -> u32 {
  return lowbias_mix((u32(c.x) * 0x9E3779B1u) ^ (u32(c.y) * 0x85EBCA77u) ^ (u32(k) * 0xC2B2AE3Du));
}

// A random word of the point c of a 3D lattice and the stream k, fixed in the world.
fn lowbias3(c: vec3i, k: i32) -> u32 {
  return lowbias_mix((u32(c.x) * 0x9E3779B1u) ^ (u32(c.y) * 0x85EBCA77u) ^ (u32(c.z) * 0x27D4EB2Fu) ^ (u32(k) * 0xC2B2AE3Du));
}

// A random number 0..1 of the grid cell c and the stream k (`lowbias`).
fn unit(c: vec2i, k: i32) -> f32 { return f32(lowbias(c, k)) * (1.0 / 4294967296.0); }

// A random word's byte `k` (0..3) as a number 0..1.
fn byte_of(w: u32, k: u32) -> f32 { return f32((w >> (8u * k)) & 255u) * (1.0 / 255.0); }

// The place of the pixel being drawn, for detail finer than a float holds at a map's size (land.wgsl sets them): the
// world's origin of the draw, a whole multiple of 1024 m, and the point's distance from it, m. A position held as one
// float over tens of kilometres has steps of millimetres, which centimetre detail shows as rows and columns.
var<private> pix_origin: vec2f = vec2f(0.0);
var<private> pix_local: vec2f = vec2f(0.0);

// A point in a lattice: its cell and its place in it (0..1).
struct Lat { i: vec2i, f: vec2f }

// `x` with its mantissa cut to 12 bits.
fn bits12(x: f32) -> f32 { return bitcast<f32>(bitcast<u32>(x) & 0xfffff000u); }

// The lattice point of the pixel's place under the map `m` (cells a metre, along the world's axes, turned or not),
// shifted by `off` cells. The map's entries are cut to 12 bits, so `m` times the origin (a whole multiple of 1024 m, up
// to 12 bits too) is exact in a float: the cell comes from it whole and the rest from the small distance, to the
// float's last bit at any size of map and at any lattice, turned or not.
fn lat(m: mat2x2f, off: vec2f) -> Lat {
  let q = mat2x2f(vec2f(bits12(m[0].x), bits12(m[0].y)), vec2f(bits12(m[1].x), bits12(m[1].y)));
  let c = q * pix_origin;
  let whole = floor(c);
  let f = (c - whole) + q * pix_local + off;
  let k = floor(f);
  return Lat(vec2i(whole + k), f - k);
}

// The lattice of cells `size` m across along the world's axes, and turned by `TURN_A` radians (so a contour of its noise
// shows no square cells).
fn lat_axes(size: f32, off: vec2f) -> Lat { return lat(mat2x2f(1.0 / size, 0.0, 0.0, 1.0 / size), off); }
const TURN_A = 0.55; const EVEN_ONE = 0.95;
fn turned_map(size: f32) -> mat2x2f { return mat2x2f(cos(TURN_A), sin(TURN_A), -sin(TURN_A), cos(TURN_A)) * (1.0 / size); }
fn lat_turned(size: f32, off: vec2f) -> Lat { return lat(turned_map(size), off); }

// The gradients at lattice point c of stream k and at the point east of it (xy, zw), each of their two numbers -1..1
// (no trigonometry: the gradients need not be of one length for the noise to show no grid): read from a table of
// `NOISE_SIDE` lattice points a side the renderer makes from the random words of stream 0 (web/src/gpu-webgl2.ts
// `noiseTable`: two 16-bit halves of `lowbias` each, a texel holding its own point's and its east neighbour's), stream
// k reading it shifted by k times `NOISE_STREAM` points. One read of a small texture for two points, where a word took
// some tens of integer operations; the noise repeats every `NOISE_SIDE` of its cells (256 times its size).
@group(0) @binding(29) var noise_gradients: texture_2d<f32>;
const NOISE_SIDE = 256; const NOISE_STREAM = vec2i(97, 61);
fn gradient_pair(c: vec2i, k: i32) -> vec4f {
  return textureLoad(noise_gradients, (c + k * NOISE_STREAM) & vec2i(NOISE_SIDE - 1), 0);
}

// Gradient noise and its slope (Perlin 2002; slope as Quilez 2017).
// The caller supplies the four corner gradients, including any periodic wrapping.
fn gradient_at(f: vec2f, south: vec4f, north: vec4f) -> vec3f {
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let ga = south.xy;
  let gb = south.zw;
  let gc = north.xy;
  let gd = north.zw;
  let va = dot(ga, f);
  let vb = dot(gb, f - vec2f(1.0, 0.0));
  let vc = dot(gc, f - vec2f(0.0, 1.0));
  let vd = dot(gd, f - vec2f(1.0, 1.0));
  let m = va - vb - vc + vd;
  return vec3f(va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * m, ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * m + vec2f(vb, vc) - va));
}

// The full gradient table repeats every NOISE_SIDE lattice cells.
fn gradient_noise(l: Lat, k: i32) -> vec3f {
  return gradient_at(l.f, gradient_pair(l.i, k), gradient_pair(l.i + vec2i(0, 1), k));
}

// Noise of stream k at the lattice point `l`: gradient noise made wide (a spread of about 0.45, so
// `smoothstep(-EVEN_ONE, EVEN_ONE, n)` is even over 0..1 to within 3%), held within -1..1, and its slope.
const NOISE_GAIN = 2.55;
fn noise_l(l: Lat, k: i32) -> vec3f {
  let n = NOISE_GAIN * gradient_noise(l, k);
  return vec3f(clamp(n.x, -1.0, 1.0), n.yz);
}

// The same at p (in its grid's cells), for places seen from afar or coarse enough for a float.
fn noise(p: vec2f, k: i32) -> vec3f {
  let i = floor(p);
  return noise_l(Lat(vec2i(i), p - i), k);
}

// The same at `at` m over cells `size` m across, for a fine size at a place far from the map's corner: the noise repeats
// every `NOISE_SIDE` cells, so the place is taken within that period (a float holds it to the cell's last bit, where
// `at / size` alone is no float's step). Along the world's axes.
fn noise_far(at: vec2f, size: f32, k: i32) -> vec3f {
  let period = f32(NOISE_SIDE) * size;
  return noise((at - floor(at / period) * period) / size, k);
}

// Noise at p (in its grid's cells) of stream k turned off the grid's axes by `TURN_A` radians (`lat_turned`): -1..1,
// spread about 0.43 (even over 0..1 through `smoothstep(-EVEN_ONE, EVEN_ONE, n)`).
fn noise_turned(p: vec2f, k: i32) -> f32 {
  return noise(mat2x2f(cos(TURN_A), sin(TURN_A), -sin(TURN_A), cos(TURN_A)) * p, k).x;
}

// A quadratic B-spline through the centres of a texture's texels at `p` (texels from its corner, less half a texel),
// read texel by texel (`textureLoad`), nine texels a point: smooth across the texels' edges, and so is its change, so no
// texel's square shows, and never past their values. Not through the GPU's own blend between texels (Sigg and Hadwiger
// 2005): that takes its weights in 1/256 steps, so the field it gives is a fine staircase, and its change across a
// pixel, which eases edges, a grid of spikes. The texel nearest the point, the weights along each axis of the three
// texels from one before it, and the point from that texel (-0.5..0.5 along each axis).
struct BSpline { i: vec2i, wx: vec3f, wy: vec3f, t: vec2f }
fn b_spline(p: vec2f) -> BSpline {
  let i = round(p);
  let t = p - i;
  let w0 = 0.5 * (0.5 - t) * (0.5 - t);
  let w2 = 0.5 * (0.5 + t) * (0.5 + t);
  let w1 = 1.0 - w0 - w2;
  return BSpline(vec2i(i), vec3f(w0.x, w1.x, w2.x), vec3f(w0.y, w1.y, w2.y), t);
}
// Of the nine texels a B-spline `c` reads (`B_TAPS`, row by row from its north-west one), texel `n` and its weight.
const B_TAPS = 9;
fn b_texel(c: BSpline, n: i32) -> vec2i { return c.i + vec2i(n % 3 - 1, n / 3 - 1); }
fn b_weight(c: BSpline, n: i32) -> f32 { return c.wx[n % 3] * c.wy[n / 3]; }
// The change of that weight along each axis, per texel.
fn b_weight_slope(c: BSpline, n: i32) -> vec2f {
  let dx = vec3f(c.t.x - 0.5, -2.0 * c.t.x, c.t.x + 0.5);
  let dy = vec3f(c.t.y - 0.5, -2.0 * c.t.y, c.t.y + 0.5);
  return vec2f(dx[n % 3] * c.wy[n / 3], c.wx[n % 3] * dy[n / 3]);
}

// The weights of a uniform Catmull-Rom spline at `f` (0..1 along each axis) on the four points from the one before
// it, and their slopes.
fn catmull_rom(f: vec2f) -> array<vec2f, 4> {
  let f2 = f * f;
  let f3 = f2 * f;
  return array<vec2f, 4>(0.5 * (-f3 + 2.0 * f2 - f), 0.5 * (3.0 * f3 - 5.0 * f2 + 2.0), 0.5 * (-3.0 * f3 + 4.0 * f2 + f), 0.5 * (f3 - f2));
}
fn catmull_rom_slope(f: vec2f) -> array<vec2f, 4> {
  let f2 = f * f;
  return array<vec2f, 4>(0.5 * (-3.0 * f2 + 4.0 * f - 1.0), 0.5 * (9.0 * f2 - 10.0 * f), 0.5 * (-9.0 * f2 + 8.0 * f + 1.0), 0.5 * (3.0 * f2 - 2.0 * f));
}

// A frozen cover of this mean depth, m of ice, covers e^-1 less than all of the ground: about 3 cm of snow, the depth at
// which snow hides the ground's roughness (Yang and others 1997: cover = tanh(depth / 2.5 z0), z0 = 1 cm).
const COVER_ICE_M = 0.008;

// How much snow and ice lies on ground of `ice_m` m of it on average at `t` K, 0..1: as much as that depth covers
// (`COVER_ICE_M`), less where the point is warmer than the melting point of the frozen cover `melt` (fading over a
// kelvin either side; 0: none known, the ice alone): the cover melts there first.
fn snow_of(ice_m: f32, t: f32, melt: f32) -> f32 {
  // (tanh of a large number overflows in some shaders: past 10 it is 1 to the last bit of a 32-bit float.)
  return tanh(clamp(ice_m / COVER_ICE_M, 0.0, 10.0)) * unmelted(t, melt);
}

// The share of the frozen cover left at a point at `t` K where it melts at `melt` K (0: not known, all of it).
fn unmelted(t: f32, melt: f32) -> f32 { return select(1.0, 1.0 - ease(melt - 1.0, melt + 1.0, t), melt > 0.0); }

// The world fades into the open sea over this share of its narrower side from each of its edges: the map shows no edge
// where its own sea, shallower than the open sea, or its ice meets the sea beyond.
const EDGE_FADE_SHARE = 0.08;
// How much of the map's own colour the point `at` keeps in a world `size` across (both in one unit): none at the
// world's edges, all past `EDGE_FADE_SHARE` of its narrower side from them.
fn edge_kept(at: vec2f, size: vec2f) -> f32 {
  let near = min(min(at.x, size.x - at.x), min(at.y, size.y - at.y));
  return smoothstep(0.0, EDGE_FADE_SHARE * min(size.x, size.y), near);
}

// Lying snow holds this many times the depth of the ice it is made of: settled seasonal snow of about 300 kg/m³ against
// ice of 917 (Paterson 1994, from memory).
const SNOW_PER_ICE = 3.0;
// The depth of the snow on ground of `ice_m` m of frozen cover on average at `t` K (`snow_of`), m.
fn snow_depth(ice_m: f32, t: f32, melt: f32) -> f32 { return SNOW_PER_ICE * ice_m * unmelted(t, melt); }

// A crown's shadow darkens what lies under it by `CROWN_SHADOW`: it lets through the sky's light and what crowns scatter,
// about half of the sun's.

// Liquid standing shallower than this over the drawn ground is drawn as soaked ground, m: the drawn ground follows the
// samples within a few centimetres, so a body whose level lies that near its flat floor is a soaked basin, not water.
// From this depth on it is water, and a plant stands in it only down to its kind's line (the core's `Cover::line`, as
// deep under the level as it lies): one rule for the water drawn and for the plants.
const FILM_M = 0.05;
// Over the liquid's surface the ground draws water up through its pores (the capillary fringe), wet to e^-1 at this
// height, m (about half a metre in a loam; Bear 1972).
const FRINGE_M = 0.5;
// The share of a plant whose kind stands in liquid `reach` m deep (down to its line) that stands where liquid stands
// `depth` m deep: all of it on soaked ground under a film and in liquid shallower than that, none deeper.
fn stands_in(depth: f32, reach: f32) -> f32 { return select(1.0, 0.0, depth >= max(FILM_M, reach)); }
// Snow buries a plant `height` m tall as it reaches from `BURIED_FROM` of its height to all of it: a herb is gone under
// a deep snow, a tree stands in it.
const BURIED_FROM = 0.6;
// The share of a plant `height` m tall that shows over snow `snow_m` m deep.
fn above_snow(snow_m: f32, height: f32) -> f32 { return 1.0 - ease(BURIED_FROM * height, height, snow_m); }

// Light leaves the map as a screen shows it: every colour is worked in linear light (a reflectance times the light on
// the surface), then encoded once by the sRGB transfer curve (IEC 61966-2-1), at an exposure that shows sunlit flat
// ground of reflectance `1 / EXPOSURE` as full white (`EXPOSURE`, layout.wgsl).
// The transfer curve's toe is exact (linear, to `SRGB_TOE` of the screen's scale, `SRGB_TOE_LIGHT` of light); above it the curve is a fit that stays within a fifth of a step of the
// screen's 8 bits of the exact curve (web/test/srgb.test.mjs): light is `SRGB_LIGHT` (a degree 5 polynomial, constant first) of the screen's share, and the screen's share is
// `SRGB_SHARE` over the square root, fourth and eighth roots of light and light itself. A `pow` is two transcendental calls a channel and a branch.
const SRGB_TOE = 0.04045; const SRGB_TOE_LIGHT = 0.0031308;
const SRGB_LIGHT = array<f32, 6>(0.00093771, 0.03204989, 0.52457891, 0.65364805, -0.29360299, 0.08262592);
const SRGB_SHARE = vec4f(0.64258931, 0.71192099, -0.33680171, -0.01770165);
// Linear light `c` as the screen's share of full scale, 0..1.
fn srgb(c: vec3f) -> vec3f {
  let x = clamp(EXPOSURE * c, vec3f(0.0), vec3f(1.0));
  let r = sqrt(x);
  let r4 = sqrt(r);
  let r8 = sqrt(r4);
  return select(SRGB_SHARE.x * r + SRGB_SHARE.y * r4 + SRGB_SHARE.z * r8 + SRGB_SHARE.w * x, 12.92 * x, x <= vec3f(SRGB_TOE_LIGHT));
}

// The linear light that `srgb` shows as `s` (0..1), where it did not clip.
fn unsrgb(s: vec3f) -> vec3f {
  let poly = SRGB_LIGHT[0] + s * (SRGB_LIGHT[1] + s * (SRGB_LIGHT[2] + s * (SRGB_LIGHT[3] + s * (SRGB_LIGHT[4] + s * SRGB_LIGHT[5]))));
  return select(poly, s / 12.92, s <= vec3f(SRGB_TOE)) / EXPOSURE;
}

// The light of a texel of an image read as light (an sRGB texture, which the GPU reads back to light): `srgb`
// backwards, past its exposure.
fn exposed(light: vec3f) -> vec3f { return light / EXPOSURE; }
