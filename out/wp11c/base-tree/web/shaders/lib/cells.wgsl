// The cells of the plant cover's lattices of marks in view (cover.wgsl): each lattice lies fixed in the world, one mark
// a cell at a place hashed from the cell (`place`); what each mark is, decided once a frame for each cell in view
// (mark.wgsl `decide`, marks.wgsl), is kept in textures a texel a cell, with the cells whose marks reach into each
// cell (`reach_of`, reach.wgsl), and read by every pixel the marks may cover.


struct Cover {
  // The draw's corner in the world, m from the map's north-west corner; metres a device pixel; w is not read.
  corner: vec4f,
  // The metres a pixel of the screen takes, which the detail drawn is chosen by (x; the target's pixel may be larger
  // where a plate is drawn at the pixels of its own texel, web/src/plate-draw.ts), and how many times as steep the map reads the
  // tiles' slope (y; colour.wgsl `Earth.look`.x, web/src/land.ts `slopeRead`).
  seen: vec4f,
  // The reflectance of the walls the cover builds: its stems (wasm `meta`); and the kinds a square holds (the world's
  // variety, wasm `meta`'s `tiles.kinds`).
  walls: vec4f,
  // The tile the draw decides (marks.wgsl, reach.wgsl): the first texel of its slot in the atlas of the tiles (x, y), whether trunks lie felled in it (z), and its lattice (w).
  here: vec4i,
  // Of each lattice: its cell at the draw's corner (its fraction; its whole number is `base`), its cell's side, m, and
  // the rows south of a pixel a plant on it may stand in.
  grid: array<vec4f, COVER_LATTICES>,
  // Of each lattice: the cells a mark reaches from its own (x; lattices.ts `REACH`), the cells a pixel looks at about its own where trunks lie felled (y: `FELL_REACH` on the trees'
  // lattice, else the same), and the steps of a cell a box counts its extents in, where they do not (z) and where they do (w).
  reach: array<vec4f, COVER_LATTICES>,
  base: array<vec4i, COVER_LATTICES>,
  // Of each lattice, two vec4i: the first tile a draw's cells lie in (x, y; of `TILE_CELLS` cells a side), and which of the four tiles from it (across, then down) hold trunks felled (bit n, w);
  // then the slots of those four tiles in the atlas (-1: none).
  tiles: array<vec4i, COVER_LATTICES * 2>,
}
@group(0) @binding(1) var<uniform> cover: Cover;
// The marks of the cells of the tiles in view (marks.wgsl): a texel a cell, each what `decide` decided of the mark in it as four words (`Mark`), a
// texture of four bytes a texel for each (`MARK_WORDS`; bytes, which every GPU draws into): one more than its square
// and kind (0: none), as a whole number, the bits of the share that shows, so it comes back to the bit, the shares of
// the ground at its foot a byte each (its snow and fresh char, mark_plant.wgsl `ground_shares`), and the box it covers about
// its foot (`mark_box`), as a whole number.
@group(0) @binding(5) var marks_kind: texture_2d<f32>;
@group(0) @binding(6) var marks_shows: texture_2d<f32>;
@group(0) @binding(7) var marks_snow: texture_2d<f32>;
@group(0) @binding(22) var marks_box: texture_2d<f32>;
const MARK_WORDS = 4;
// The marks' textures are the atlas of the tree tiles (web/src/tree-tiles.ts): a slot of `TILE_TEXELS` texels a side holds a tile, the cells of `TILE_BLOCKS` blocks of `BLOCK_CELLS`
// cells a side, with a block of cells about them on every side (the marks of the cells whose marks reach into it), `TREE_COLS` slots across.
const TILE_CELLS = TILE_BLOCKS * BLOCK_CELLS;
// Of each cell in view, the cells about it whose marks reach into it (`reach_of`, drawn after the marks by reach.wgsl),
// a word of four bytes a texel.
@group(0) @binding(23) var marks_reach: texture_2d<f32>;
// The cells a pixel looks at reach this many before the cell that holds the draw's corner (the farthest a mark reaches,
// textures.ts `markMargin`).
fn margin(l: i32) -> i32 { return i32(select(cover.reach[l].x, cover.reach[l].y, tile_felled)); }

// The tile being read or decided: the texel of the atlas a cell's is, as the cell's whole number plus this, and whether trunks lie felled in it (`use_tile`, `here_tile`).
var<private> tile_shift: vec2i = vec2i(0);
var<private> tile_felled: bool = false;

// The tile that holds the cell `id` of lattice l, and whether the draw holds it: the texel of the cell is its whole number plus `shift`; `felled`: trunks lie felled in the tile.
struct TileRead { shift: vec2i, felled: bool, here: bool }
fn tile_holding(l: i32, id: vec2i) -> TileRead {
  let none = TileRead(vec2i(0), false, false);
  let t = cover.tiles[2 * l];
  var q = id / TILE_CELLS;
  if (id.x < 0 && id.x % TILE_CELLS != 0) { q.x -= 1; }
  if (id.y < 0 && id.y % TILE_CELLS != 0) { q.y -= 1; }
  let r = q - t.xy;
  if (r.x < 0 || r.x > 1 || r.y < 0 || r.y > 1) { return none; }
  let n = r.y * 2 + r.x;
  let slot = cover.tiles[2 * l + 1][n];
  if (slot < 0) { return none; }
  let origin = vec2i(slot % TREE_COLS, slot / TREE_COLS) * TILE_TEXELS;
  return TileRead(origin + vec2i(BLOCK_CELLS) - q * TILE_CELLS, ((t.w >> u32(n)) & 1) == 1, true);
}
// Read the cells about the cell `cell` of lattice l (counted from the draw's base) from the tile that holds it: false where no tile of the draw does.
fn use_tile(l: i32, cell: vec2f) -> bool {
  let t = tile_holding(l, cover.base[l].xy + vec2i(cell));
  tile_shift = t.shift; tile_felled = t.felled;
  return t.here;
}
// Decide into the tile `cover.here` names: the cells are counted from the tile's first (`cover.base`), after the block of cells about it.
fn here_tile(l: i32) {
  tile_shift = cover.here.xy + vec2i(BLOCK_CELLS) - cover.base[l].xy;
  tile_felled = cover.here.z == 1;
}

// A cheaper hash for the first look at a cell (`lowbias`): one word, read as three of 11, 11 and 10 bits.
fn place(c: vec2i, k: i32) -> vec3f {
  let x = lowbias(c, k);
  return vec3f(f32(x & 2047u) / 2048.0, f32((x >> 11u) & 2047u) / 2048.0, f32(x >> 22u) / 1024.0);
}

// A byte is drawn this far past its own level, in levels, so it is stored as itself whether the GPU rounds a colour to
// the nearest level or down.
const BYTE_LIFT = 0.25;

// Word x as its four bytes, each a level of 255.
fn word_bytes(x: u32) -> vec4f {
  return (vec4f(f32(x & 255u), f32((x >> 8u) & 255u), f32((x >> 16u) & 255u), f32(x >> 24u)) + BYTE_LIFT) / 255.0;
}

// A mark as decided (mark.wgsl `decide`): one more than its code, its square, kind and place (0: none), as a whole
// number; the share of it that shows, the depth of the liquid over its foot, m (0: on land), and the light and the
// shade its ground takes (mark_foot.wgsl `Foot`), kept in one word (`shows_word`); the shares of the ground at its foot
// (`ground_shares`); the box it covers about its foot (`mark_box`), a whole number under 2^24; and its plant's colour
// draw (mark_plant.wgsl `tint_draw`) and the share of the trees' crowns over its foot (mark.wgsl `crowns_over`), 0..1 each,
// kept in `LOOK_STEPS` steps in the box's word's top byte, four bits each.
struct Mark { code: u32, shows: f32, depth: f32, lit: f32, shade: f32, ground: vec4f, box: f32, tint: f32, under: f32 }
const NO_MARK = Mark(0u, 0.0, 0.0, 1.0, 1.0, vec4f(0.0), 0.0, 0.0, 0.0);
const LOOK_STEPS = 15.0;
// A mark's share that shows, its light and its shade are kept in `SHOWS_STEPS` steps, seven bits each, the light and
// the shade from 0 to `LIGHT_MOST`; the depth of the liquid over its foot in steps of `DEPTH_STEP_M`, eleven bits (to
// 20 m).
const SHOWS_STEPS = 127.0; const LIGHT_MOST = 2.5; const DEPTH_STEP_M = 0.01; const DEPTH_STEPS = 2047.0;
// The word of a mark's share, light, shade and depth (`Mark`).
fn shows_word(m: Mark) -> u32 {
  let q = vec4u(round(vec4f(m.shows, m.lit / LIGHT_MOST, m.shade / LIGHT_MOST, 0.0) * SHOWS_STEPS));
  let d = u32(min(round(m.depth / DEPTH_STEP_M), DEPTH_STEPS));
  return min(q.x, 127u) | (min(q.y, 127u) << 7u) | (min(q.z, 127u) << 14u) | (d << 21u);
}

// Word `w` of mark `m` (`decide`) as its four bytes (marks.wgsl): the ground's shares a byte each as they are, the
// others as the bytes of a 32-bit word.
fn mark_word(m: Mark, w: i32) -> vec4f {
  if (w == 2) { return (round(m.ground * 255.0) + BYTE_LIFT) / 255.0; }
  var x = m.code;
  if (w == 1) { x = shows_word(m); } else if (w == 3) { x = u32(m.box) | (u32(round(m.tint * LOOK_STEPS)) << 24u) | (u32(round(m.under * LOOK_STEPS)) << 28u); }
  return word_bytes(x);
}

// The word of four bytes, each a level of 255, read from a texel (`mark_word`).
fn word_of(b: vec4f) -> u32 {
  let v = vec4u(round(b * 255.0));
  return v.x | (v.y << 8u) | (v.z << 16u) | (v.w << 24u);
}

// The texel of the marks' textures that holds cell k of lattice l (counted from the draw's base), in the tile being read (`tile_shift`).
fn mark_texel(l: i32, k: vec2f) -> vec2i { return cover.base[l].xy + vec2i(k) + tile_shift; }

// The foot of the mark of cell k of lattice l, m from the draw's corner: its place in its cell (`place`).
fn mark_foot(l: i32, k: vec2f) -> vec2f {
  let g = cover.grid[l];
  return (k - g.xy) * g.z + place(cover.base[l].xy + vec2i(k), l).xy * g.z;
}

// The cells about cell k of lattice l whose marks may reach a pixel in it: of the cells a pixel would look at (its
// lattice's reach each way, `cover.reach`, and the rows south its tallest plants stand in), those whose mark
// stands and whose box (`mark_box`) meets the cell. Their least and most offsets across and down, each
// `REACH_BIAS` more, in five bits each over a first bit of 1; 0 where none reaches. A function of the decided marks
// alone, so it is worked out once for each cell of a tile (reach.wgsl) and read by each pixel (cover.wgsl
// `lattice`, which looks at the cells a pixel's own size touches).
const REACH_BIAS = 16;
fn reach_of(l: i32, k: vec2f) -> u32 {
  let g = cover.grid[l];
  let side = g.z;
  let r = margin(l);
  // The tile's own slot of the atlas: a cell past it is not decided.
  let first = cover.here.xy;
  let last = first + vec2i(TILE_TEXELS);
  // The cell's corners, m from the draw's corner.
  let lo = (k - g.xy) * side;
  let hi = lo + side;
  var least = vec2i(REACH_BIAS);
  var most = vec2i(-REACH_BIAS);
  for (var j = -r; j <= r + i32(g.w); j++) {
    for (var i = -r; i <= r; i++) {
      let c = k + vec2f(f32(i), f32(j));
      let t = mark_texel(l, c);
      if (any(t < first) || any(t >= last)) { continue; }
      if (word_of(textureLoad(marks_kind, t, 0)) == 0u) { continue; }
      let foot = mark_foot(l, c);
      if (!box_meets(word_of(textureLoad(marks_box, t, 0)), lo - foot, hi - foot, l, 0.0)) { continue; }
      least = min(least, vec2i(i, j));
      most = max(most, vec2i(i, j));
    }
  }
  if (most.x < least.x) { return 0u; }
  let b = vec4u(vec4i(least, most) + REACH_BIAS);
  return 1u | (b.x << 1u) | (b.y << 6u) | (b.z << 11u) | (b.w << 16u);
}

// The cells about a pixel's to look at for marks that reach it (`reach_of`): the least and most offsets across and
// down; none (the least past the most) where no mark reaches its cell k of lattice l. The word is read from the tile that holds the cell.
struct Reach { least: vec2i, most: vec2i }
fn reach_at(l: i32, k: vec2f) -> Reach {
  let t = tile_holding(l, cover.base[l].xy + vec2i(k));
  if (!t.here) { return Reach(vec2i(0), vec2i(-1)); }
  let w = word_of(textureLoad(marks_reach, cover.base[l].xy + vec2i(k) + t.shift, 0));
  if (w == 0u) { return Reach(vec2i(0), vec2i(-1)); }
  let b = vec4i(vec4u(w >> 1u, w >> 6u, w >> 11u, w >> 16u) & vec4u(31u)) - REACH_BIAS;
  return Reach(b.xy, b.zw);
}

// The mark lattice l decided for its cell k (`decide`), from the marks' textures, where it covers the point `d` m from
// its foot within a pixel `e` m (its box, `mark_box`), else none (`code` 0): one more than its code, its share, the
// depth of the liquid over its foot, its light and shade, its colour draw and the crowns over it (`Mark`;
// `decided_ground`: the rest of what was decided of it).
struct Seen { code: u32, shows: f32, depth: f32, lit: f32, shade: f32, tint: f32, under: f32 }
fn decided(l: i32, k: vec2f, d: vec2f, e: f32) -> Seen {
  let none = Seen(0u, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0);
  let t = mark_texel(l, k);
  let code = word_of(textureLoad(marks_kind, t, 0));
  if (code == 0u) { return none; }
  let box = word_of(textureLoad(marks_box, t, 0));
  if (!box_holds(box, d, l, e)) { return none; }
  let w = word_of(textureLoad(marks_shows, t, 0));
  let q = vec3f(vec3u(w, w >> 7u, w >> 14u) & vec3u(127u)) / SHOWS_STEPS;
  return Seen(code, q.x, f32(w >> 21u) * DEPTH_STEP_M, q.y * LIGHT_MOST, q.z * LIGHT_MOST, f32((box >> 24u) & 15u) / LOOK_STEPS, f32(box >> 28u) / LOOK_STEPS);
}

// The months since a plant a burn killed died, from its word's byte (mark_dead.wgsl `dead_word`).
fn dead_months(b: f32) -> f32 { return round(b * 255.0) - 1.0; }

// Of the mark lattice l decided for its cell k: the share of the ground at its foot under snow and the fire on its plant
// (mark_plant.wgsl `ground_shares`, its bytes as they are), read only where a plant stands there.
fn decided_ground(l: i32, k: vec2f) -> vec4f { return textureLoad(marks_snow, mark_texel(l, k), 0); }

// A box (mark_plant.wgsl `mark_box`) counts its extents in steps of its cell's side over `box_steps` (six bits each, 63 steps
// at most): 12, and where trunks lie felled on the trees' lattice, so reach `FELL_REACH` cells, coarser (lattices.ts `BOX_STEPS_FELLED`).
fn box_steps(l: i32) -> f32 { return select(cover.reach[l].z, cover.reach[l].w, tile_felled); }

// Whether the box `word` of a mark (`mark_box`) on lattice l holds the point `d` m from its foot, within a pixel `e` m.
fn box_holds(word: u32, d: vec2f, l: i32, e: f32) -> bool { return box_meets(word, d, d, l, e); }

// Whether the box `word` of a mark (`mark_box`) on lattice l meets the rectangle from `lo` to `hi` m from its foot, within
// a pixel `e` m.
fn box_meets(word: u32, lo: vec2f, hi: vec2f, l: i32, e: f32) -> bool {
  let x = vec4f(vec4u(word, word >> 6u, word >> 12u, word >> 18u) & vec4u(63u)) * (cover.grid[l].z / box_steps(l)) + e;
  return hi.x >= -x.x && lo.x <= x.y && hi.y >= -x.z && lo.y <= x.w;
}

