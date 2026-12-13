// The live map at a point (web/src/land.ts): the ground from its tiles (web/src/ground.ts, view/src/ground), which never
// change, and the state from the cells' table (view/src/table.rs), blended between the squares' centres; then the laws
// inside a cell applied at the point, with the numbers the core sends: the ground's temperature along its height, the
// liquid that stands under its cells' level, the soil's liquid by the wetness index, a channel as wide as its own
// sample's discharge makes it (the samples' discharge, sent when it changed enough to show).
// Nothing depends on the view, a window or a tile: a place has the same colour after any pan or zoom.

struct Land {
  // Metres a square, squares across and down, the depth of a square.
  map: vec4f,
  // Texels along a tile's side inside its gutter, texels of the gutter, the depth the view is drawn at, and the most
  // steps along each axis by which a texel names its channel's sample (view/src/ground/channels.rs `code`).
  tiles: vec4f,
  // The melting point of the frozen cover, K (0: none), and the discharge per metre a css pixel takes past which a
  // channel shows as a line, m³/s per m.
  shows: vec4f,
  // The soil's liquid departs by this per unit of the wetness index, m; ground with this depth of liquid is half wet, m;
  // a point whose loose ground is under this share of the depth a kind's roots need holds none of it
  // (`Physics::rooted_from`); a flood's liquid over the banks no deeper than this is a thin running sheet whose flow
  // gathers into the channels, m (`FLOODED_LEAST_M`): deeper, the flood covers them.
  soil: vec4f,
  // A channel's width and depth: each a factor, m, times its discharge in m³/s to a power.
  channel: vec4f,
  // The terrain's samples across and down, their depth, and the pixels drawn a css pixel.
  samples: vec4f,
  // The length a texel's place along its channel is kept modulo, m (view/src/ground/channels.rs `ALONG_WRAP_M`), how
  // many times the mean flow the flood that shapes a channel's bed passes (view/src/ground/bends.rs `FLOOD`), the share
  // of its bed's width a channel's water takes at its mean flow (`FLOOD` to the power minus `STATION_EXP`), and what a
  // flood's liquid carries, g/m³ (core/src/flow/runoff `SHEET_LOAD_G`).
  reach: vec4f,
  // The line a channel is drawn as from afar (view/src/ground/channels.rs `LINE_PX`): its css pixels where its
  // discharge is the one that shows, the power of its discharge over that it widens by, and the most times.
  line: vec4f,
  // The clock between two frames of the world (web/src/between.ts, between.wgsl): the share in the frames of a generation, the share in the frames the flows hold, the world's time shown, days (the flows' share is `y`),
  // the real time, s, and the rows one frame of the table takes.
  between: vec4f,
  // How far a thing's shadow runs south and as far east a metre of its height in the frame's month (web/src/sun.ts `shadowRun`); y, z and w are not read.
  sun: vec4f,
}
@group(0) @binding(8) var<uniform> land: Land;
// How far a thing's shadow runs south and as far east a metre of its height: long in winter, short in summer.
fn shadow_run() -> f32 { return land.sun.x; }
// The tiles kept, a layer each: of each texel the ground's height, m, as the sum of two 16-bit floats (to a millimetre),
// the wetness index, and the distance to its channel's line, m, signed by the side; and that channel's sample, as its
// step from the sample that holds the texel's centre (0: none), one more than the pond it lies in (0: none), of the
// line's nearest point how far along the channel it lies, m (modulo `land.reach.x`), and the signed distance to the
// nearest channel's line without its bends, m.
@group(0) @binding(9) var atlas: texture_2d_array<f32>;
@group(0) @binding(13) var areas: texture_2d_array<f32>;
// The page of the tiles (web/src/ground.ts `makePage`): in its first row its window at the view's depth (first column
// and row, tiles across and down) and the coarsest depth with its tiles across and down; then, of each tile of the
// window, row by row, and under them of each of the coarsest tiles: the layer drawn there (-1: none).
@group(0) @binding(10) var pages: texture_2d<f32>;
// Of each layer: its tile's depth, column and row; in the second row, 1 where its tile is made of
// the samples edits have moved since (`moved_at`).
@group(0) @binding(11) var tile_of: texture_2d<f32>;
// The cells' table: `PLANES` planes of a texel a square, one under the other, then the ponds' rows (`between_table_rows`
// in all), and the same of the frame before under them.
@group(0) @binding(12) var table: texture_2d<f32>;
// What runs through each of the terrain's samples, m³/s, and what its channel's liquid carries, g/m³ (view/src/table.rs
// `discharge` and `load`), how far edits moved its ground since the samples the page's ground is made of, m
// (wasm/src/lib.rs `preview`), and what the plumes in the bodies of liquid carry there, g/m³ (web/src/land.ts), a
// texel a sample; the same of the frame before under them (`flows_of`).
@group(0) @binding(17) var flows: texture_2d<f32>;
// What a flood left on each of the samples: the depth of its liquid there, m, the debris it laid, kg/m², and the reach of its silt, 0..1 (web/src/land.ts); the same of the frame before under them (`flood_of`).
@group(0) @binding(30) var flood_tex: texture_2d<f32>;

// The table's planes (`GROUND` to `GRAIN_SHIFT`, `PLANES`: lib/layout.wgsl): the terrain's mean height over the cell, m, its ground's temperature, K, how fast its air cools
// with height, K/m, and its ice, m; its standing liquid's level, its lowest ground and the depth that stands, m, and
// the liquid in its pores, m; what its pores hold full, m, the level of the wetness index its soil's liquid departs
// about, the share of its area that is land and the wetness index from which its land is saturated (the core's
// `inside::wet_ground`); the ground's own colour and its share of the sea; the land's ice, m, and in its third number
// the year's rain on it, m (mark_plant.wgsl `desert_share`); the byte of the layer drawn and the share of organic matter of
// its loose ground, and in the last numbers of the layer's plane the land's ground temperature, K, and its mean height,
// m; and its cell's shares of coarse and fine grain over those of its samples as drawn (rock.wgsl `grain_at`). (The
// bed's colour comes with the ground: rock.wgsl `bed_make_at`.)
// Where no liquid stands near a point, its surface is taken this far below the ground, m.
const NO_LIQUID_M = 1000.0;
// Between texels of one channel its signed distance changes by at most the distance between them (√2 texels across a
// diagonal; a little more for the 16-bit floats): a texel whose signed distance differs from the nearest texel's by more
// holds another channel, and is left out of the blend (`same_line_of`); four texels that differ by more and change sign
// about a line's end are blended by their distances alone.
const SAME_LINE_TEXELS = 1.5;
// Half a texel's diagonal, in texels.
const HALF_DIAGONAL = 0.71;
// A texel no channel reaches holds a distance to a line past this, m (view/src/ground/channels.rs `NO_CHANNEL_M`).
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
// line with its wander, view/src/ground/bends.rs) and how
// far the line has swung from the line without bends in its bend there, m, signed as the side its outer bank lies on
// (`lean`; none where the texels do not hold both lines); and the side of the texels it is read from, m.
struct Tiled { h: f32, slope: vec2f, twi: f32, d: f32, d_slope: vec2f, channel: vec2i, ends: f32, water: vec3f, sd: f32, along: f32, lean: f32, texel: f32 }

// A channel's bends are drawn fully where their wavelength takes at least `BEND_PX.y` pixels of the screen, and not at
// all under `BEND_PX.x`: a line drawn from afar is several pixels wide, and a bend whose turns are tighter than it is
// wide reads as the teeth of a saw (a bend turns on about a fifth of its length). The tiles hold them whole where
// their texels show them (view/src/ground/lines.rs `BEND_HELD`, under these at the depth a view is drawn at), so the
// bends drawn are the same from every depth of the tiles: a zoom that changes the depth moves none.
const BEND_PX = vec2f(24.0, 72.0);
