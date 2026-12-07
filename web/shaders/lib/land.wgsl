// The live map at a point (web/src/land.ts): the ground from its tiles (web/src/ground.ts, tape/src/ground), which never
// change, and the state from the cells' table (tape/src/table.rs), blended between the squares' centres; then the laws
// inside a cell applied at the point, with the numbers the core sends: the ground's temperature along its height, the
// liquid that stands under its cells' level, the soil's liquid by the wetness index, a channel as wide as its own
// sample's discharge makes it (the samples' discharge, sent when it changed enough to show).
// Nothing depends on the view, a window or a tile: a place has the same colour after any pan or zoom.

struct Land {
  // Metres a square, squares across and down, the depth of a square.
  map: vec4f,
  // Texels along a tile's side inside its gutter, texels of the gutter, the depth the view is drawn at, and the most
  // steps along each axis by which a texel names its channel's sample (tape/src/ground/channels.rs `code`).
  tiles: vec4f,
  // The time since the tiles started, ms, the time a new tile fades in over, ms, the melting point of the frozen
  // cover, K (0: none), and the discharge per metre a css pixel takes past which a channel shows as a line, m³/s per m.
  time: vec4f,
  // The soil's liquid departs by this per unit of the wetness index, m; ground with this depth of liquid is half wet, m;
  // a point whose loose ground is under this share of the depth a kind's roots need holds none of it
  // (`Physics::rooted_from`); a flood's liquid over the banks no deeper than this is a thin running sheet whose flow
  // gathers into the channels, m (`FLOODED_LEAST_M`): deeper, the flood covers them.
  soil: vec4f,
  // A channel's width and depth: each a factor, m, times its discharge in m³/s to a power.
  channel: vec4f,
  // The terrain's samples across and down, their depth, and the pixels drawn a css pixel.
  samples: vec4f,
  // The length a texel's place along its channel is kept modulo, m (tape/src/ground/channels.rs `ALONG_WRAP_M`), how
  // many times the mean flow the flood that shapes a channel's bed passes (tape/src/ground/bends.rs `FLOOD`), the share
  // of its bed's width a channel's water takes at its mean flow (`FLOOD` to the power minus `STATION_EXP`), and what a
  // flood's liquid carries, g/m³ (core/src/flow/runoff `SHEET_LOAD_G`).
  reach: vec4f,
  // The line a channel is drawn as from afar (tape/src/ground/channels.rs `LINE_PX`): its css pixels where its
  // discharge is the one that shows, the power of its discharge over that it widens by, and the most times.
  line: vec4f,
  // The clock between two frames of the world (web/src/between.ts, between.wgsl): the share, the world's time shown, days,
  // the real time, s, and the rows one frame of the table takes.
  between: vec4f,
}
@group(0) @binding(8) var<uniform> land: Land;
// The tiles kept, a layer each: of each texel the ground's height, m, as the sum of two 16-bit floats (to a millimetre),
// the wetness index, and the distance to its channel's line, m, signed by the side; and that channel's sample, as its
// step from the sample that holds the texel's centre (0: none), one more than the pond it lies in (0: none), of the
// line's nearest point how far along the channel it lies, m (modulo `land.reach.x`), and the signed distance to the
// nearest channel's line without its bends, m.
@group(0) @binding(9) var atlas: texture_2d_array<f32>;
@group(0) @binding(13) var areas: texture_2d_array<f32>;
// The page of the tiles (web/src/ground.ts `makePage`): in its first row its window at the view's depth (first column
// and row, tiles across and down) and the coarsest depth with its tiles across and down; then, of each tile of the
// window, row by row, and under them of each of the coarsest tiles: the layer drawn there and the layer it fades in
// over (-1: none).
@group(0) @binding(10) var pages: texture_2d<f32>;
// Of each layer: its tile's depth, column and row, and when it came, ms; in the second row, 1 where its tile is made of
// the samples edits have moved since (`moved_at`).
@group(0) @binding(11) var tile_of: texture_2d<f32>;
// The cells' table: `PLANES` planes of a texel a square, one under the other, then the ponds' rows (`between_table_rows`
// in all), and the same of the frame before under them.
@group(0) @binding(12) var table: texture_2d<f32>;
// What runs through each of the terrain's samples, m³/s, and what its channel's liquid carries, g/m³ (tape/src/table.rs
// `discharge` and `load`), how far edits moved its ground since the samples the page's ground is made of, m
// (wasm/src/lib.rs `preview`), and what the plumes in the bodies of liquid carry there, g/m³ (web/src/land.ts), a
// texel a sample; the same of the frame before under them (`flows_of`).
@group(0) @binding(17) var flows: texture_2d<f32>;
// What a flood left on each of the samples: the depth of its liquid there, m, the debris it laid, kg/m², and the reach of its silt, 0..1 (web/src/land.ts); the same of the frame before under them (`flood_of`).
@group(0) @binding(30) var flood_tex: texture_2d<f32>;

// The table's planes: the terrain's mean height over the cell, m, its ground's temperature, K, how fast its air cools
// with height, K/m, and its ice, m; its standing liquid's level, its lowest ground and the depth that stands, m, and
// the liquid in its pores, m; what its pores hold full, m, the level of the wetness index its soil's liquid departs
// about, the share of its area that is land and the wetness index from which its land is saturated (the core's
// `inside::wet_ground`); the ground's own colour and its share of the sea; the land's ice, m, and in its third number
// the year's rain on it, m (mark.wgsl `desert_share`); the byte of the layer drawn and the share of organic matter of
// its loose ground, and in the last numbers of the layer's plane the land's ground temperature, K, and its mean height,
// m; and its cell's shares of coarse and fine grain over those of its samples as drawn (rock.wgsl `grain_at`). (The
// bed's colour comes with the ground: rock.wgsl `bed_make_at`.)
const GROUND = 0; const LIQUID = 1; const SOIL = 2; const SURFACE = 3; const LAND_ICE = 4; const VIEW = 5; const GRAIN_SHIFT = 6;
const PLANES = 7;
// Where no liquid stands near a point, its surface is taken this far below the ground, m.
const NO_LIQUID_M = 1000.0;
// Between texels of one channel its signed distance changes by at most the distance between them (√2 texels across a
// diagonal; a little more for the 16-bit floats): four texels whose signed distances differ by more and change sign
// hold two channels, or the two sides of a line's end, and are blended by their distances alone.
const SAME_LINE_TEXELS = 1.5;
// Half a texel's diagonal, in texels.
const HALF_DIAGONAL = 0.71;
// A texel no channel reaches holds a distance to a line past this, m (tape/src/ground/channels.rs `NO_CHANNEL_M`).
const NO_LINE_M = 3.0e4;
// Between texels of one stretch of a channel's line the place along it changes by a few texels at most (more on the
// inside of a bend, where the line's points lie closer than the texels): texels farther apart along it than this many
// hold another stretch, or another channel, and are not blended.
const SAME_STRETCH_TEXELS = 6.0;
// A channel's bed is a parabola across it, whose mean depth is two thirds of its depth at the middle.
const BED_MIDDLE = 1.5;

// What a point's ground holds: its height, m, its slope east and south, its wetness index, and the distance to its
// channel's line, m, its slope east and south; the sample of the channel of the texel nearest it (-1: none) and the
// least distance of that texel to its line, m (from its nearest point); and the highest level of the ponds of the four texels about it, m (`-NO_LIQUID_M`: none), the share of
// the point's weight on those of them in a pond, and the fetch of the highest, m (`pond_of`): its liquid stands at
// that level over the ground drawn, so a shore runs smooth between the texels where the ground crosses the level; the distance to the channel's line signed by
// the side the point lies on, m; of the line's nearest point, how far along the channel it lies, m (modulo
// `land.reach.x`, blended across the texels of its stretch); of the channel's line without its bends (its valley's
// line with its wander, tape/src/ground/bends.rs) and how
// far the line has swung from the line without bends in its bend there, m, signed as the side its outer bank lies on
// (`lean`; none where the texels do not hold both lines); and the side of the texels it is read from, m.
struct Tiled { h: f32, slope: vec2f, twi: f32, d: f32, d_slope: vec2f, channel: vec2i, ends: f32, water: vec3f, sd: f32, along: f32, lean: f32, texel: f32 }

// A channel's bends are drawn fully where their wavelength takes at least `BEND_PX.y` pixels of the screen, and not at
// all under `BEND_PX.x`: a line drawn from afar is several pixels wide, and a bend whose turns are tighter than it is
// wide reads as the teeth of a saw (a bend turns on about a fifth of its length). The tiles hold them whole where
// their texels show them (tape/src/ground/lines.rs `BEND_HELD`, under these at the depth a view is drawn at), so the
// bends drawn are the same from every depth of the tiles: a zoom that changes the depth moves none.
const BEND_PX = vec2f(24.0, 72.0);
// The metres a pixel of the screen takes in the draw, which the bends are drawn by (`bends_shown`): each program that
// reads the ground sets it first (0: the bends the tiles hold, whole).
var<private> bends_e: f32 = 0.0;
// The share of the bends of wavelength `length` m drawn (`BEND_PX`).
fn bends_shown(length: f32) -> f32 {
  if (bends_e <= 0.0) { return 1.0; }
  return ease(BEND_PX.x * bends_e, BEND_PX.y * bends_e, length);
}

// The sample texel `n` of the tile of depth `depth` at column and row `tile` names by `code` (tape/src/ground/channels.rs
// `code`): the sample that holds the texel's centre, stepped along each axis; none (-1) for 0.
fn sample_of(n: vec2i, depth: f32, tile: vec2f, code: i32) -> vec2i {
  if (code <= 0) { return vec2i(-1); }
  let most = i32(land.tiles.w);
  let side = 2 * most + 1;
  let texel = vec2i(tile) * i32(land.tiles.x) - i32(land.tiles.y) + n;
  let own = vec2i(floor((vec2f(texel) + 0.5) * exp2(land.samples.z - depth)));
  return own + vec2i((code - 1) % side, (code - 1) / side) - most;
}

// The ground of layer `layer` at `at`, m from the map's north-west corner, blended between the texels' centres (its
// slope that blend's); with `spline`, its height and slope through them as a Catmull-Rom spline (so light on a slope
// drawn over many pixels a texel shows no creases). `t` is the layer's row of `tile_of`.
fn read_tile(layer: i32, t: vec4f, at: vec2f, spline: bool) -> Tiled {
  let texel = land.map.x / exp2(t.x - land.map.w);
  let q = at / texel - (t.yz * land.tiles.x - land.tiles.y) - 0.5;
  let i = vec2i(floor(q));
  let f = q - floor(q);
  let last = i32(textureDimensions(atlas).x) - 1;
  let a = clamp(i, vec2i(0), vec2i(last));
  let b = clamp(i + 1, vec2i(0), vec2i(last));
  let c00 = textureLoad(atlas, a, layer, 0);
  let c10 = textureLoad(atlas, vec2i(b.x, a.y), layer, 0);
  let c01 = textureLoad(atlas, vec2i(a.x, b.y), layer, 0);
  let c11 = textureLoad(atlas, b, layer, 0);
  let top = mix(c00, c10, f.x);
  let bottom = mix(c01, c11, f.x);
  let o = mix(top, bottom, f.y);
  // The channel's signed distance blended across its line (exact for a straight one), unless the four texels hold more
  // than one channel; its slope, and the distance itself.
  let raw = vec4f(c00.w, c10.w, c01.w, c11.w);
  var sd = raw;
  let lo = min(min(sd.x, sd.y), min(sd.z, sd.w));
  let hi = max(max(sd.x, sd.y), max(sd.z, sd.w));
  if (lo < 0.0 && hi > 0.0 && hi - lo > SAME_LINE_TEXELS * texel) { sd = abs(sd); }
  let sx = mix(sd.x, sd.y, f.x);
  let sy = mix(sd.z, sd.w, f.x);
  let full = mix(sx, sy, f.y);
  let full_slope = vec2f(mix(sd.y - sd.x, sd.w - sd.z, f.y), sy - sx) / texel;
  // The channel's sample of the texel nearest the point.
  let a4 = array<vec4f, 4>(textureLoad(areas, a, layer, 0), textureLoad(areas, vec2i(b.x, a.y), layer, 0), textureLoad(areas, vec2i(a.x, b.y), layer, 0), textureLoad(areas, b, layer, 0));
  let at4 = array<vec2i, 4>(a, vec2i(b.x, a.y), vec2i(a.x, b.y), b);
  let corner = select(0, 1, f.x > 0.5) + select(0, 2, f.y > 0.5);
  let channel = sample_of(at4[corner], t.x, t.yz, i32(a4[corner].x + 0.5));
  let ends = max(abs(raw[corner]) - HALF_DIAGONAL * texel, 0.0);
  // The ponds the four texels lie in: their highest level, the share of the point's weight on them, and the highest's
  // fetch.
  let ponds = vec4i(i32(a4[0].y + 0.5), i32(a4[1].y + 0.5), i32(a4[2].y + 0.5), i32(a4[3].y + 0.5)) - 1;
  var pond4 = array<vec2f, 4>();
  if (all(ponds == vec4i(ponds.x))) { let one = pond_of(ponds.x); pond4 = array<vec2f, 4>(one, one, one, one); }
  else { pond4 = array<vec2f, 4>(pond_of(ponds.x), pond_of(ponds.y), pond_of(ponds.z), pond_of(ponds.w)); }
  let levels = vec4f(pond4[0].x, pond4[1].x, pond4[2].x, pond4[3].x);
  let bilinear = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  let wet = select(vec4f(0.0), vec4f(1.0), ponds >= vec4i(0));
  let high = max(max(levels.x, levels.y), max(levels.z, levels.w));
  var highest = 0;
  for (var n = 1; n < 4; n++) { if (levels[n] > levels[0] && levels[n] >= high) { highest = n; } }
  let water = vec3f(high, dot(bilinear, wet), pond4[highest].y);
  // The place along the channel: the nearest texel's, blended with those of the others that hold the same stretch of
  // the line (their places taken the short way round the length they are kept modulo).
  // (In a draw from afar (draw.wgsl `least_e`), where no bed's shape shows, the nearest texel's as it is, and no swing.)
  let own = a4[corner].z;
  var along = own;
  let shaped = !unseen(BED_VARY * BED_MOST_M);
  if (shaped) {
    var line = vec2f(0.0);
    for (var n = 0; n < 4; n++) {
      let step = a4[n].z - own - land.reach.x * round((a4[n].z - own) / land.reach.x);
      if (abs(step) <= SAME_STRETCH_TEXELS * texel) { line += bilinear[n] * vec2f(step, 1.0); }
    }
    along = own + line.x / line.y;
  }
  // The line without its bends, blended as the line's own; the line stands off it by the difference of the two
  // signed distances (exact where they run side by side): its swing in its bend.
  var cd = vec4f(a4[0].w, a4[1].w, a4[2].w, a4[3].w);
  let c_lo = min(min(cd.x, cd.y), min(cd.z, cd.w));
  let c_hi = max(max(cd.x, cd.y), max(cd.z, cd.w));
  if (c_lo < 0.0 && c_hi > 0.0 && c_hi - c_lo > SAME_LINE_TEXELS * texel) { cd = abs(cd); }
  let cx = mix(cd.x, cd.y, f.x);
  let cy = mix(cd.z, cd.w, f.x);
  let calm = mix(cx, cy, f.y);
  // The line as far as its bends show at the draw's pixels (`bends_shown`): between the line the tiles hold, with its
  // bends whole, and the line without them.
  let both = c_hi < NO_LINE_M && hi < NO_LINE_M;
  let bent = select(1.0, bends_shown(bend_length_of(channel)), both);
  let signed = mix(calm, full, bent);
  let d_slope = sign(signed) * mix(vec2f(mix(cd.y - cd.x, cd.w - cd.z, f.y), cy - cx) / texel, full_slope, bent);
  let lean = select(0.0, calm - signed, shaped && both);
  // Without the spline, the slope of the heights blended between the four texels.
  let h4 = vec4f(c00.x + c00.y, c10.x + c10.y, c01.x + c01.y, c11.x + c11.y);
  let plain_slope = vec2f(mix(h4.y - h4.x, h4.w - h4.z, f.y), mix(h4.z - h4.x, h4.w - h4.y, f.x)) / texel;
  if (!spline) { return Tiled(o.x + o.y, plain_slope, o.z, abs(signed), d_slope, channel, ends, water, signed, along, lean, texel); }
  // (The four texels about the point were read above.)
  let h = spline_of(layer, i, f, array<vec4f, 4>(c00, c10, c01, c11), true);
  return Tiled(h.x, h.yz / texel, o.z, abs(signed), d_slope, channel, ends, water, signed, along, lean, texel);
}

// The height of layer `layer` of the tiles through its texels from `i` - 1 to `i` + 2 along each axis as a Catmull-Rom
// spline at `f` (0..1) past texel `i`, m, and its change a texel east and south; the four texels about the point given
// as `inner` where `read` (else read here).
fn spline_of(layer: i32, i: vec2i, f: vec2f, inner: array<vec4f, 4>, read: bool) -> vec3f {
  let last = i32(textureDimensions(atlas).x) - 1;
  let w = catmull_rom(f);
  let dw = catmull_rom_slope(f);
  var h = vec3f(0.0);
  for (var y = 0; y < 4; y++) {
    for (var x = 0; x < 4; x++) {
      var c: vec4f;
      if (read && x >= 1 && x <= 2 && y >= 1 && y <= 2) { c = inner[(x - 1) + 2 * (y - 1)]; }
      else { c = textureLoad(atlas, clamp(i + vec2i(x - 1, y - 1), vec2i(0), vec2i(last)), layer, 0); }
      let v = c.x + c.y;
      h += v * vec3f(w[x].x * w[y].y, dw[x].x * w[y].y, w[x].x * dw[y].y);
    }
  }
  return h;
}

// The level of pond `p` (-1: none), m, and its fetch, m: from the rows of the table under its planes, two ponds a
// texel (its level, its fetch); the level far below any ground for none (no body holds it, or the texel lies in no
// pond).
// Between the frames a pond's level and fetch blend; one that no body held (or holds) in the frame before (or latest)
// switches at the pond's own time (`between_label`).
fn pond_texel(p: i32) -> vec2f {
  let w = i32(land.map.y);
  let q = p / 2;
  let at = vec2i(q % w, PLANES * i32(land.map.z) + q / w);
  let cur = textureLoad(table, at, 0);
  let latest = select(cur.xy, cur.zw, p % 2 == 1);
  if (between_share() >= 1.0) { return latest; }
  let old = textureLoad(table, at + vec2i(0, between_table_rows()), 0);
  let prev = select(old.xy, old.zw, p % 2 == 1);
  if (prev.x <= -NO_LIQUID_M || latest.x <= -NO_LIQUID_M) { return select(prev, latest, between_share() >= between_switch_at(vec2i(p, 0))); }
  return mix(prev, latest, between_share());
}
fn pond_of(p: i32) -> vec2f { return select(pond_texel(p), vec2f(-NO_LIQUID_M, 0.0), p < 0); }

// Cell value `k` (a plane of the table) of the square at column and row c, the nearest on the map, between the frame
// before and the latest. Every number of the table is an amount and blends, but the sign of the ground's air fall
// (plane `GROUND`, third number: negative marks a sea's square, web/src/land.ts), a label that switches at the
// square's own time.
fn cell(k: i32, c: vec2i) -> vec4f {
  let n = vec2i(i32(land.map.y), i32(land.map.z));
  let q = clamp(c, vec2i(0), n - 1);
  let at = vec2i(q.x, k * n.y + q.y);
  let latest = textureLoad(table, at, 0);
  if (between_share() >= 1.0) { return latest; }
  let prev = textureLoad(table, at + vec2i(0, between_table_rows()), 0);
  var out = between_amount(prev, latest);
  if (k == GROUND && (prev.z < 0.0) != (latest.z < 0.0)) { out.z = between_label(prev.z, latest.z, q); }
  return out;
}

// The four squares about a point `s` squares from the map's corner, between whose centres it is blended, and its weight
// in each.
struct Corners { at: array<vec2i, 4>, w: vec4f }
fn corners(s: vec2f) -> Corners {
  let p = s - 0.5;
  let i = vec2i(floor(p));
  let f = p - floor(p);
  return Corners(array<vec2i, 4>(i, i + vec2i(1, 0), i + vec2i(0, 1), i + vec2i(1, 1)), vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y));
}
fn blended(k: i32, c: Corners) -> vec4f {
  return c.w.x * cell(k, c.at[0]) + c.w.y * cell(k, c.at[1]) + c.w.z * cell(k, c.at[2]) + c.w.w * cell(k, c.at[3]);
}

// Cell value `k` at a point `s` squares from the map's corner, through the squares' centres as a B-spline (draw.wgsl
// `b_spline`): smooth across their edges, where `blended` creases.
fn cells_smooth(k: i32, s: vec2f) -> vec4f {
  let c = b_spline(s - 0.5);
  var sum = vec4f(0.0);
  for (var n = 0; n < B_TAPS; n++) { sum += b_weight(c, n) * cell(k, b_texel(c, n)); }
  return sum;
}

// The layers the page names at `at`, m from the map's north-west corner: of its tile at the view's depth inside its
// window, else of its coarsest tile.
fn page_at(at: vec2f) -> vec4f {
  let window = textureLoad(pages, vec2i(0, 0), 0);
  let c = vec2i(floor(at / (land.map.x * land.tiles.x / exp2(land.tiles.z - land.map.w)))) - vec2i(window.xy);
  if (all(c >= vec2i(0)) && all(c < vec2i(window.zw))) { return textureLoad(pages, c + vec2i(0, 1), 0); }
  return coarse_page(at);
}
// The layers the page names at `at` of its coarsest tile.
fn coarse_page(at: vec2f) -> vec4f {
  let window = textureLoad(pages, vec2i(0, 0), 0);
  let coarse = textureLoad(pages, vec2i(1, 0), 0);
  let k = clamp(vec2i(floor(at / (land.map.x * land.tiles.x / exp2(coarse.x - land.map.w)))), vec2i(0), vec2i(coarse.yz) - 1);
  return textureLoad(pages, k + vec2i(0, 1 + i32(window.w)), 0);
}

// How fast the fall line turns at `at`, m from the map's north-west corner, radians a metre, on the ground of the
// coarsest tiles (their slope through the texels as a spline, `spline_of`, at the point and a half texel east and
// south of it: smooth, as the spline's slope is, where its curvature would step at each texel's edge): the turn over
// the scale of the squares, the same at every zoom and for the marks as for the ground; none before any tile came.
fn fall_turn(at: vec2f) -> f32 {
  let page = coarse_page(at);
  if (page.x < 0.0) { return 0.0; }
  let layer = i32(page.x);
  let t = textureLoad(tile_of, vec2i(layer, 0), 0);
  let texel = land.map.x / exp2(t.x - land.map.w);
  let none = array<vec4f, 4>(vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0));
  var n: array<vec2f, 3>;
  for (var k = 0; k < 3; k++) {
    let q = (at + 0.5 * texel * vec2f(f32(k == 1), f32(k == 2))) / texel - (t.yz * land.tiles.x - land.tiles.y) - 0.5;
    let s = spline_of(layer, vec2i(floor(q)), q - floor(q), none, false).yz;
    n[k] = s / max(length(s), 1e-9);
  }
  return length(vec2f(length(n[1] - n[0]), length(n[2] - n[0]))) / (0.5 * texel);
}

// The ground at `at` where no tile came yet: the cells' mean heights, flat.
fn flat_ground(at: vec2f) -> Tiled {
  return Tiled(blended(GROUND, corners(at / land.map.x)).x, vec2f(0.0), 0.0, NO_LIQUID_M, vec2f(0.0), vec2i(-1), NO_LIQUID_M, vec3f(-NO_LIQUID_M, 0.0, 0.0), NO_LIQUID_M, 0.0, 0.0, land.map.x);
}

// The ground at `at`, m from the map's north-west corner (`read_tile`, with `spline`): from the tile the page names
// there, fading in over the one before it; before any tile came, the cells' mean heights, flat.
fn ground_at(at: vec2f, spline: bool) -> Tiled {
  let page = page_at(at);
  if (page.x < 0.0) { return flat_ground(at); }
  let row = textureLoad(tile_of, vec2i(i32(page.x), 0), 0);
  let shown = with_moved(read_tile(i32(page.x), row, at, spline), i32(page.x), at);
  let came = row.w;
  let w = clamp((land.time.x - came) / land.time.y, 0.0, 1.0);
  if (w >= 1.0 || page.y < 0.0) { return shown; }
  let under = with_moved(read_tile(i32(page.y), textureLoad(tile_of, vec2i(i32(page.y), 0), 0), at, spline), i32(page.y), at);
  return Tiled(mix(under.h, shown.h, w), mix(under.slope, shown.slope, w), mix(under.twi, shown.twi, w), mix(under.d, shown.d, w), mix(under.d_slope, shown.d_slope, w), shown.channel, shown.ends, mix(under.water, shown.water, w), mix(under.sd, shown.sd, w), shown.along, shown.lean, shown.texel);
}

// The ground at `at` from its tile alone (`ground_at` without what edits moved since, and with no fade from the tile before
// it): for what reads no more of the flows (cover_field.wgsl `patch_of`, herd_marks.wgsl).
fn tile_at(at: vec2f) -> Tiled {
  let page = page_at(at);
  if (page.x < 0.0) { return flat_ground(at); }
  return read_tile(i32(page.x), textureLoad(tile_of, vec2i(i32(page.x), 0), 0), at, false);
}

// The height of the ground at `at`, m, and its slope east and south, from its tile alone (`tile_at`).
fn tile_height_at(at: vec2f) -> vec3f {
  let t = tile_at(at);
  return vec3f(t.h, t.slope);
}

// How far edits moved the ground at `at` since the samples the page's ground is made of, m, through the samples'
// centres as a B-spline (draw.wgsl `b_spline`: no sample's square shows in the shading), and its slope east and south.
fn moved_at(at: vec2f) -> vec3f {
  let side = land.map.x * land.map.y / land.samples.x;
  let c = b_spline(at / side - 0.5);
  let last = vec2i(land.samples.xy) - 1;
  var m = vec3f(0.0);
  for (var n = 0; n < B_TAPS; n++) {
    let v = textureLoad(flows, clamp(b_texel(c, n), vec2i(0), last), 0).z;
    m += v * vec3f(b_weight(c, n), b_weight_slope(c, n));
  }
  return vec3f(m.x, m.yz / side);
}

// The slope east and south of the land's mean heights of the squares (the table's `VIEW` plane) through their centres as
// a B-spline at `at`, m from the map's north-west corner: the fall of the ground over kilometres, smooth, with none
// of the valleys and steps of the tiles' ground.
fn land_fall_at(at: vec2f) -> vec2f {
  let c = b_spline(at / land.map.x - 0.5);
  var s = vec2f(0.0);
  for (var n = 0; n < B_TAPS; n++) { s += cell(VIEW, b_texel(c, n)).w * b_weight_slope(c, n); }
  return s / land.map.x;
}

// The ground `t` of layer `layer` at `at`, with what edits moved since, where its tile is made of the samples they
// moved (a tile made since holds it).
fn with_moved(t: Tiled, layer: i32, at: vec2f) -> Tiled {
  if (textureLoad(tile_of, vec2i(layer, 1), 0).x <= 0.0) { return t; }
  var g = t;
  let m = moved_at(at);
  g.h += m.x;
  g.slope += m.yz;
  return g;
}

// The liquid in the soil at a point of wetness index `twi` of a cell whose pores hold `pore` m and `pores` m full, its
// index's level `c` (inside/shares.rs `soil_held`): departed from the mean by `soil_m` per unit of the index over the
// level, within none and full; even where the pores hold none or are full, or where the cell's liquid lies evenly (the
// table's level 0, tape/src/table.rs: the laws found no level, `inside::WetGround::soil`).
fn soil_held(pore: f32, pores: f32, c: f32, twi: f32) -> f32 {
  if (pore <= 0.0 || pore >= pores || c == 0.0) { return pore; }
  return clamp(pore + land.soil.x * (twi - c), 0.0, pores);
}

// How saturated the ground at `at` is, 0..1 (TOPMODEL, Beven and Kirkby 1979): all of it in the water of a flowing
// channel, as wide as the channel law makes it on its discharge this month (the core's `inside::channel_share`: the
// flowing liquid is its table at the surface; rock.wgsl `discharge_at`, the drawn channel's own), about its line as
// drawn; elsewhere where its wetness index (`Tiled.twi`) reaches the index of saturation of its cells (the core's
// `inside::wet_ground`), blended over the cells about it that hold land (a cell of liquid alone has none), so the wet
// ground's edge is a line of the index, along the valleys, not a ring about a wet cell; the edge is spread over
// `SATURATED_EDGE` of the index under it. The blend is the B-spline through the cells' centres (draw.wgsl `b_spline`),
// each cell's weight kept where it holds land and the sum divided by the weights kept: where all hold land, the
// B-spline of the levels. Its value and its change are smooth across the centres, as the edge is narrow in the index
// and would draw any crease of the level as a straight line along the cells' rows and columns. (The page draws that
// water about any channel line its tiles hold, the law only about those that drain a channel's source,
// `inside::drains_source`: below it the law's channels are under a metre wide.)
const SATURATED_EDGE = 0.5;
fn saturated_at(at: vec2f) -> f32 {
  return saturated_of(ground_at(at, false), at);
}
// The same of the ground `g` at `at` (`ground_at`), where it is read already.
fn saturated_of(g: Tiled, at: vec2f) -> f32 {
  let q = discharge_at(g, at);
  if (q > 0.0 && g.d <= 0.5 * land.channel.x * pow(q, land.channel.y)) { return 1.0; }
  let c = b_spline(at / land.map.x - 0.5);
  var level = 0.0;
  var weight = 0.0;
  for (var n = 0; n < B_TAPS; n++) {
    let s = cell(SOIL, b_texel(c, n));
    let w = select(0.0, b_weight(c, n), s.z > 0.0);
    level += w * s.w;
    weight += w;
  }
  if (weight <= 0.0) { return 0.0; }
  return smoothstep(-SATURATED_EDGE, 0.0, g.twi - level / weight);
}

// The share of a tent of half-width 1 that lies below t (a pixel's footprint across a line).
fn tent(x: f32) -> f32 {
  let t = clamp(x, -1.0, 1.0);
  return select(1.0 - (1.0 - t) * (1.0 - t) / 2.0, (1.0 + t) * (1.0 + t) / 2.0, t <= 0.0);
}

// The share of a kind whose roots need `need` m of loose ground that holds where `loose` m lies (the cover's own rule,
// `cover::stand::rooted`, with its number `land.soil.z`): none from that share of its need down, all from its need up.
// Bare bed holds no liquid in pores and nothing to anchor a tall plant; the need of each kind is its slot's
// (`Cover::need`, tape/src/stands.rs). Where the loose depth changes by `spread` m across a pixel and that is more than
// the rule's own span, the edge is spread over it, as the share of water at a shore is (no speckle where the loose
// ground has fine patches).
fn rooted(loose: f32, need: f32, spread: f32) -> f32 {
  let none = land.soil.z;
  let middle = 0.5 * (1.0 + none) * need;
  let half = 0.5 * max((1.0 - none) * need, spread);
  return ease(middle - half, middle + half, loose);
}

// The state of the ground at a point: the depth of a flood's sheet over it (the live layer draws its water), and of the
// ponds' liquid standing over it and its height over that liquid's surface, m; how wet it is, 0..1; its temperature, K; the snow and ice on it, 0..1, as its cells' share left unmelted
// there (`snow_at` places it), and the snow's depth, m; how readily it sheds its snow (`snow_bares`; `snow_at` reads
// it); and the share of its pores the soil's liquid fills there, 0..1.
struct State { flood: f32, depth: f32, over: f32, wet: f32, t: f32, snow: f32, snow_m: f32, bares: f32, filled: f32 }

// Inside a cell its snow lies first where the ground holds it (`snow_bares`): high ground before low (colder: the air's
// fall with height; over `SNOW_RISE_M` a unit), slopes turned from the sun before those facing it (they melt first;
// `SNOW_SUNNY` a unit of slope toward the light), hollows before knobs (drift fills them; `SNOW_HOLLOW_M` of the
// relief's height a unit). The cell's share `s` covers where this index lies under `SNOW_SPREAD` ln(s / (1 - s)): of
// an index spread about 1 either way (a logistic one), the share s, so as much snow is drawn as the cell holds.
// The index is held softly within `SNOW_BARES_MOST` either way, so a cell's last few hundredths of snow lie nowhere,
// and no snow ends on the straight line where the blended share reaches none (a line through the squares' centres).
const SNOW_RISE_M = 40.0; const SNOW_SUNNY = 2.0; const SNOW_HOLLOW_M = 0.25; const SNOW_SPREAD = 1.0;
const SNOW_BARES_MOST = 3.0;

// How readily the ground of slope `slope` (east, south), `rise` m over its cells' mean and `knob` m over its relief's
// mean (relief.wgsl), sheds its snow: the lower, the longer it keeps it.
fn snow_bares(slope: vec2f, rise: f32, knob: f32) -> f32 {
  return SNOW_BARES_MOST * tanh((SNOW_SUNNY * sunward(slope) + knob / SNOW_HOLLOW_M - rise / SNOW_RISE_M) / SNOW_BARES_MOST);
}
// How far ground of slope `slope` (east, south; rise over run) faces the light, -1..1: its rise toward the light.
fn sunward(slope: vec2f) -> f32 { return clamp(dot(-slope, LIGHT.xy) / length(LIGHT.xy), -1.0, 1.0); }

// Drift fills a gully's broad hollows and the wind strips its spurs (gullies.wgsl `Gullies`): its snow lies as it
// would on ground `SNOW_FOLD_M` m higher at the bottom of its broad hollows (`fold`) and as much lower on their tops,
// and `SNOW_SPUR_M` m more either way from its floors to its spurs (`spur`), so the snow fills them in soft lobes.
const SNOW_FOLD_M = 300.0; const SNOW_SPUR_M = 80.0;
// The height, m, a point's gullies (spur, fold: 0 a floor .. 1 a spur) add to its ground's as its snow reads it.
fn gully_drift(spur: f32, fold: f32) -> f32 { return SNOW_FOLD_M * (1.0 - 2.0 * fold) + SNOW_SPUR_M * (1.0 - 2.0 * spur); }

// A snow line is ragged (ragged.wgsl `meet`): at its margin the snow breaks into drifts in hollows behind knobs, bare
// knobs first, at every scale from `SNOW_PATCH_M` down to the pixel, `SNOW_PATCHY` of the index either way (noise
// stream `SNOW_NOISE`), and lies in its own patches, thinning to none over `SNOW_THIN` of that swing at a patch's
// edge (a drift tapers, the ground showing through the thin snow). The melt moves the cells' share there, so the line
// where the snow melts with height is as ragged.
const SNOW_PATCH_M = 320.0; const SNOW_PATCHY = 2.5; const SNOW_NOISE = 80; const SNOW_THIN = 0.25;
// How far the index of the line the cell's share draws is held from its middle either way: past what the patches and
// the ground's index (`SNOW_BARES_MOST`) reach, so a share near none or all lies as none or all, and the change of the
// line across a pixel stays finite.
const SNOW_LINE_MOST = SNOW_BARES_MOST + 2.0 * SNOW_PATCHY;

// How far a point whose cells hold `share` of their ground under snow and whose ground sheds it as `bares`
// (`snow_bares`) lies past the line its snow ends at, in the index's units (into the snow).
fn snow_past(share: f32, bares: f32) -> f32 {
  let s = clamp(share, 1e-6, 1.0 - 1e-6);
  return clamp(SNOW_SPREAD * log(s / (1.0 - s)), -SNOW_LINE_MOST, SNOW_LINE_MOST) - bares;
}

// The snow at `at`, seen at `e` m a pixel, whose cells hold `share` of their ground under snow, `past` the line its snow
// ends at (`snow_past`), that changing by `px` across a pixel by the cells' share and by `grain` by the ground's index
// (`snow_bares`): 1 where it lies, 0 where not, the pixel's share at its edge. Where the cells' share falls to none
// its index falls steeply (a logarithm), and a zone of `MEET_LEAST_M` as wide as that change would swing the patches
// past all of the index's range: a thin rim of snow far out on bare ground. So the change counts as no more than the
// patches' own swing over that zone (`SNOW_PATCHY`).
fn snow_at(at: vec2f, e: f32, share: f32, past: f32, px: f32, grain: f32) -> f32 {
  if (share <= 0.0 || share >= 1.0) { return share; }
  return meet(at, e, past, SNOW_PATCHY, SNOW_THIN, min(px, SNOW_PATCHY * e / MEET_LEAST_M), grain, SNOW_PATCH_M, SNOW_NOISE);
}
// How much the ground's index (`snow_bares`) changes across a pixel by its relief finer than the tiles, whose height
// changes by `knob_px` m across it: at most the index's whole range.
fn bares_grain(knob_px: f32) -> f32 { return min(knob_px / SNOW_HOLLOW_M, 2.0 * SNOW_BARES_MOST); }

// The height of ground `g`, cut `cut` m deep, over the level of the ponds about it, m (`NO_LIQUID_M`: none about it):
// it counts the more the less of the point is theirs.
fn over_ponds(g: Tiled, cut: f32) -> f32 {
  if (g.water.x <= -NO_LIQUID_M || g.water.y <= 0.0) { return NO_LIQUID_M; }
  return min(max(g.h - cut - g.water.x, 0.0) / g.water.y, NO_LIQUID_M);
}

// How far through the band of shallows round standing liquid a point of ground `g` lies, seen at `e` m a pixel: 0 where
// none stands over the ground drawn, 1 from the open water past the band on (style.wgsl `shore_rim`).
fn through_band(g: Tiled, e: f32) -> f32 {
  if (g.water.y <= 0.0) { return 0.0; }
  return shore_rim(standing(g), length(g.slope), e, LAKE_RIM_M);
}
// The depth of the liquid of the ponds about a point that stands over its ground `g` as drawn, m.
fn standing(g: Tiled) -> f32 { return max(g.water.x - g.h, 0.0) * g.water.y; }

// The depth of the sheet a surge left standing over the ground of height `h` at `at`, m, on ground that rises `slope` (rise
// over run): the level its water stood at (`flood_level`) over that ground, so the sheet ends where its surface meets the
// ground drawn, along every bump, hollow and slope, not along the samples. Where the flooded samples hold the point only in
// part (`FLOOD_REACH` of their weight, ragged by `FLOOD_RAGGED`) the water holds only the hollows, `FLOOD_HOLLOW_M` deeper
// than the samples' depth at most; where they hold less than `FLOOD_REACH.x` the sheet and the wet ground about it fade
// out together (`held`), so no straight edge of the samples' squares shows. Over ground above the surface it is the height
// over it, m, negative, fading to none past the reach; none (`-NO_LIQUID_M`) where no flooded sample holds the point. The
// mud the water lies on is never smooth: its ripples and clods lift and drop the surface over it by `FLOOD_MUD_M` (at the
// sizes `FLOOD_MUD_SIZE_M`), and the swash and the wrack move the line of the water over the ground by `FLOOD_WASH_M` m
// (at the sizes `FLOOD_WASH_SIZE_M`) whatever the ground's slope, and the reach of the samples by `FLOOD_WARP_M`, as far as
// a pixel at `e` m shows them: the line is ragged by metres, not by the centimetres a smooth bank would hold it to.
const FLOOD_SWASH_M = vec2f(0.08, 0.04); const FLOOD_MUD_M = vec2f(0.05, 0.02); const FLOOD_MUD_SIZE_M = vec2f(0.8, 0.25); const FLOOD_HOLLOW_M = 0.8; const FLOOD_REACH = vec2f(0.1, 0.5); const FLOOD_RAGGED = 0.3; const FLOOD_RAGGED_M = 60.0;
const FLOOD_WASH_M = vec3f(3.0, 1.0, 0.3); const FLOOD_WASH_SIZE_M = vec3f(14.0, 4.0, 1.2);
// How far the swash and the wrack move the flood's reach along the ground, m, at the sizes `FLOOD_WARP_SIZE_M`: where the
// ground is flat the line of the water follows the reach of the samples, a smooth curve, and it wanders by this much.
const FLOOD_WARP_M = vec3f(9.0, 2.5, 0.6); const FLOOD_WARP_SIZE_M = vec3f(34.0, 9.0, 2.4);
fn flood_warp(at: vec2f, e: f32) -> vec2f {
  var d = vec2f(0.0);
  for (var k = 0; k < rolled(3); k++) {
    let size = FLOOD_WARP_SIZE_M[k];
    d += FLOOD_WARP_M[k] * shows_at(size, e) * vec2f(noise_far(at, size, 180 + k).x, noise_far(at + 5.31 * size, size, 190 + k).x);
  }
  return d;
}
fn flood_over(at: vec2f, h: f32, slope: f32, e: f32) -> f32 {
  // (Far from the flooded samples the warp, a few metres against their 125 m, would change nothing: it is not drawn.)
  if (flood_level(at).z <= 0.0) { return -NO_LIQUID_M; }
  return flood_surface(flood_level(at + flood_warp(at, e)), at, h, slope, e);
}
// The same where the water's level `f` there (level, mean depth and reach, as `flood_level` gives them) is known: a moving
// flood's (lib/course.wgsl) stands against the ground as a sheet does.
fn flood_surface(f: vec3f, at: vec2f, h: f32, slope: f32, e: f32) -> f32 {
  if (f.z <= 0.0) { return -NO_LIQUID_M; }
  let held = ease(0.0, FLOOD_REACH.x, f.z);
  let reach = ease(FLOOD_REACH.x, FLOOD_REACH.y, f.z + FLOOD_RAGGED * noise(at / FLOOD_RAGGED_M, 17).x);
  // (The swash and the wrack lift and drop the surface by a few centimetres, at every scale from metres to decimetres: the
  // waterline wanders where the ground is smooth.)
  var over = f.x - h + FLOOD_SWASH_M.x * noise(at / 5.0, 110).x + FLOOD_SWASH_M.y * noise(at / 1.3, 111).x;
  for (var k = 0; k < rolled(2); k++) {
    let size = FLOOD_MUD_SIZE_M[k];
    over += FLOOD_MUD_M[k] * shows_at(size, e) * noise_far(at, size, 112 + k).x;
  }
  for (var k = 0; k < rolled(3); k++) {
    let size = FLOOD_WASH_SIZE_M[k];
    over += slope * FLOOD_WASH_M[k] * shows_at(size, e) * noise_far(at, size, 170 + k).x;
  }
  // (Ground the flood's level lies over, but the samples hold in part, is wet ground beside the water, not its edge.)
  let depth = select(over, min(over, f.y + FLOOD_HOLLOW_M) * reach * held, over >= 0.0);
  return depth - FLOOD_WET_M * (1.0 - reach) - NO_LIQUID_M * (1.0 - held);
}
// The ground beside a sheet's edge is wet (soaked and darkened) out to `FLOOD_WET_M` m over its surface, the more the
// nearer, at most `FLOOD_WET` of the way to soaked.
const FLOOD_WET_M = 0.6; const FLOOD_WET = 0.9;
// A sheet this shallow, m, is wet ground, not water: it shows as water from `FLOOD_FILM_M` of depth on.
const FLOOD_FILM_M = 0.15;

// The state at `at`, m from the map's north-west corner, on ground `g` whose bed a channel cuts
// `cut` m deep there (`depth_in`), whose forms the snow lies by stand `form.x` m over their mean and slope `form.yz`
// (the tiles' slope and relief.wgsl `Relief.drift`) and
// whose gullies hold its snow as ground `drift` m higher would (`gully_drift`): the cells' values blended between the
// squares' centres (`cs`), and the laws inside a cell applied at the point; `sheet` is the surge's sheet over the ground there (`flood_over`).
fn state_on(at: vec2f, g: Tiled, cs: Corners, cut: f32, form: vec3f, drift: f32, sheet: f32) -> State {
  // The cells' ground, and the share of it each one's frozen cover covers, blended: the shares, not the depths, so a
  // snowy cell beside a bare one draws its share falling across the space between their centres, not at once along a
  // line where the blended depth reaches what covers all (tanh saturates within a few centimetres).
  // Over land, the land's mean height, temperature and ice (the table's `LAND_ICE` and `VIEW` planes carry them, the open low ground's
  // coastal squares taking the land's nearest: web/src/land.ts `fromLand`); over standing liquid, the cells'.
  let dry = g.water.y <= 0.0 || g.h - cut > g.water.x;
  var ground = vec4f(0.0);
  var covered = 0.0;
  for (var k = 0; k < 4; k++) {
    var c = cell(GROUND, cs.at[k]);
    // A sea's square (its air's fall marked as -(it + 1), web/src/land.ts) gives a dry point the land's numbers.
    if (c.z < 0.0) {
      c.z = -c.z - 1.0;
      if (dry) { let v = cell(VIEW, cs.at[k]); c = vec4f(v.w, v.z, c.z, cell(LAND_ICE, cs.at[k]).x); }
    }
    ground += cs.w[k] * c;
    covered += cs.w[k] * snow_of(c.w, 0.0, 0.0);
  }
  // The liquid standing over the point: its ponds', flat at their levels over the ground under it (laws.md 1.2).
  // The soil's liquid of each cell about it at the point's wetness index, blended through the cells' centres as a
  // B-spline (draw.wgsl `b_spline`): its value and its change are smooth there, as the wet soil's colours switch over a
  // narrow edge of it and would draw any crease of the blend as a straight line along the cells' rows and columns.
  var held = 0.0;
  var pores = 0.0;
  let bs = b_spline(at / land.map.x - 0.5);
  for (var n = 0; n < B_TAPS; n++) {
    let ci = b_texel(bs, n);
    let w = b_weight(bs, n);
    let l = cell(LIQUID, ci);
    let s = cell(SOIL, ci);
    held += w * soil_held(l.w, s.x, s.y, g.twi);
    pores += w * s.x;
  }
  var p: State;
  // The sheet of a surge (`flood_over`, `sheet`), and the ground it wets beyond its edge. Its water is the live layer's
  // (web/src/flood-live.ts, the one path of a flood's water over the land): here it soaks the ground under it.
  let over_flood = sheet;
  p.flood = select(0.0, max(over_flood - FLOOD_FILM_M, 0.0), g.h - cut > 0.0);
  if (g.water.x > -NO_LIQUID_M && g.water.y > 0.0) {
    // Over the ponds' level, the height counts the more the less of the point is theirs, so a shore's fringe fades out
    // within a texel of the pond's last texel; under it, the depth shallows to none across that texel, so where the
    // ground drawn lies under the level past the pond's last texel the shore is a soft edge, not the texels' steps.
    p.depth = max(g.water.x - (g.h - cut), 0.0) * g.water.y;
  } else {
    p.depth = 0.0;
  }
  p.over = over_ponds(g, cut);
  // The ground's surface is as wet as its pores are full (moist soil darkens and a film shines on it only as its pores
  // fill: a soil holding some centimetres of liquid in half-empty pores looks dry), and soaked through under standing
  // liquid, half at `wet_depth` (`Physics::wetness`).
  p.filled = select(0.0, held / pores, pores > 0.0);
  let soaked_by = max(p.depth, p.flood);
  let under = soaked_by / (soaked_by + land.soil.y);
  p.wet = 1.0 - (1.0 - p.filled) * (1.0 - under);
  if (g.h - cut > 0.0) { p.wet = max(p.wet, FLOOD_WET * ease(-FLOOD_WET_M, 0.0, over_flood)); }
  // The ground's temperature is its cell's at the cell's mean height, less the air's fall with height above it.
  p.t = ground.y - ground.z * (g.h - ground.x);
  p.snow = covered * unmelted(p.t, land.time.z);
  p.snow_m = snow_depth(ground.w, p.t, land.time.z);
  p.bares = snow_bares(form.yz, g.h - ground.x + drift, form.x);
  return p;
}

// A plant's foot reads the sheet at a pixel no finer than this, m: it is the same sheet but for the mud's centimetres.
const FLOOD_PLANT_E = 1.0;
// The state at `at` on ground `g` as a plant's foot reads it (cover.wgsl), on the tiles' ground (no
// relief finer than them): the water of the point's channel stands over its bed too, and in the whole of the bed its
// floods cut (`channel_at`, widened at its mouth) the liquid is taken as deeper than any plant's roots reach: the core
// stands plants on its cells' land and on their ponds' ground, never in a channel's running water.
fn state_at(at: vec2f, g: Tiled, cs: Corners) -> State {
  let c = channel_at(g, discharge_at(g, at));
  let cut = depth_in(g, c);
  var p = state_on(at, g, cs, cut, vec3f(0.0, g.slope), 0.0, flood_over(at, g.h, length(g.slope), FLOOD_PLANT_E));
  p.depth = max(max(p.depth, cut), select(0.0, NO_LIQUID_M, g.d < c.bed));
  return p;
}
