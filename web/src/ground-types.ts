// The ground's tiles as shapes: what a tile is, what the page reads of one, the page that names them for the GPU, the
// numbers they share, and where a tile lies (its squares, its key).

/** The texels a side of a block of a tile's summary of the channels its texels name (ground-near.ts), and the samples of a block it keeps (a block that names more is held to need the channels always). */
export const CHANNEL_BLOCK = 8, CHANNEL_SLOTS = 4;
/** The tiles of the ground as the core makes them (wasm/src/frames.rs `meta`): texels a side inside the gutter, texels of
 * the gutter along each edge, the rows of the list of pieces of line a tile holds, the depths from the coarsest to the finest, the most steps along each axis by which a
 * texel names its channel's sample, the length its place along its channel is kept modulo, m, numbers of a row of the
 * cells' table (of a cell, of a kind, of its patches' places and of their dead walls), and the reflectance of the walls the cover builds. */
export interface TileMeta { size: number; gutter: number; list_rows: number; depths: [number, number]; step_most: number; along_wrap: number; row: number; kind_row: number; place_row: number; dead_row: number; walls: [number, number, number] }
/** Whose ground the tiles are of: a new island's, made from its seed, size, band of latitudes (south, north) and
 * whether its large shape is drawn from the seed (wasm/src/ground.rs `ground`); or a saved world's, the parts its ground
 * is made of (`ground_of_parts`, from the world's worker, `ground_parts`: the relief, terrain, map and laws, not the world). */
export type GroundOf = { seed: number; size: number; band: [number, number]; drawn: boolean } | { parts: ArrayBuffer };
/** The map the tiles are of: squares across and down, metres a square and the depth of a square. */
export interface MapOf { w: number; h: number; cell_m: number; square_depth: number }

/** Tiles kept on the GPU at most: a view touches at most `VIEW_TILES` at its depth and a quarter as many at the one
 * above, and the coarsest; the rest is room for a pan. Each takes about 1.5 MB on the card (`pieceRows`: 22 bytes a texel of
 * the ground's planes and about 6 under them for the pieces of its lines), so 56 take about 91 MB. */
export const MOST_TILES = 56;
/** Of a tile, 16-bit floats a texel: the first plane four (the height as two, the wetness index, the signed distance to
 * its channel's line), the second four (that channel's sample, as its step from the texel's own, and one more than the
 * pond the texel lies in; 0: none; how far along its channel's line the texel lies, and its distance to that channel's line without its bends),
 * the third two (the sample of the nearest line of another channel, as the second's, and the distance to it); then the pieces of line the
 * first plane's distances are to (view/src/ground/segment.rs): whole rows of the areas' texture under the second plane. */
export const PLANE_A = 4, PLANE_B = 4, PLANE_C = 2;

/** The rows the pieces of line may take under a tile's second plane in the areas' texture, `side` texels a row: the places of the texels
 * (four to a texel) and the list's `listRows`; and the rows of them a tile of `halves` 16-bit floats holds (as many as it needs). */
export const pieceRows = (side: number, listRows: number) => side / 4 + listRows;
export const piecesHeld = (halves: number, side: number) => (halves - (PLANE_A + PLANE_B + PLANE_C) * side * side) / (4 * side);

/** The walk's own tiles (`navTile`, walk-nav.ts) are of the depth this many above a square's: texels of a square's side over
 * 2 to this power (8 m for a 2 km square), the one depth, whatever the view is drawn at, so a body's way never depends on
 * where the page looks. */
export const NAV_DEPTH_STEPS = 8;
/** The walk's tiles kept at most (a tile takes `NAV_TILE_BYTES` of the page's memory: 16 take 12 MB), and asked for at once. */
export const NAV_TILES = 16;

/** A tile's key: its depth, row and column, as one number. */
export const KEY_ROW = 1 << 12;
const KEY_DEPTH = KEY_ROW * KEY_ROW;
export const keyOf = (depth: number, x: number, y: number) => depth * KEY_DEPTH + y * KEY_ROW + x;

/** A tile of the ground's quadtree by its depth, column and row: the tile itself, or the plate of the map that covers the
 * same squares (plate-grid.ts). */
export interface PlateAt { depth: number; x: number; y: number }
/** A rectangle of the map in squares: west, north, east and south edge. */
export type Squares = [number, number, number, number];

/** Squares a tile of `depth` spans. */
export const squaresOf = (meta: TileMeta, map: MapOf, depth: number): number => meta.size / 2 ** (depth - map.square_depth);
/** Tiles of `depth` across and down the map. */
export function across(meta: TileMeta, map: MapOf, depth: number): [number, number] { const s = squaresOf(meta, map, depth); return [Math.ceil(map.w / s), Math.ceil(map.h / s)]; }

/** A page of the tiles (`GroundTiles.pageFor`): the depth a draw reads and the coarsest; its window at that depth (first
 * column and row, tiles across and down); the coarsest tiles across and down; the texels a row; and its texels, four
 * numbers each, as land.wgsl `pages` reads them: a row of its head (the window, the coarsest depth and its tiles), then
 * of each tile of the window, then under them of each coarsest tile, the layer (the first number). */
export interface Page { depth: number; d0: number; window: [number, number, number, number]; coarse: [number, number]; across: number; data: Float32Array }

/** A tile kept: its depth, column and row, its layer of the atlas, the
 * number of the last demand that asked for it, and the ground's version (`gen`) and the version of the world's samples
 * it is made of. */
export interface Kept { depth: number; x: number; y: number; layer: number; asked: number; gen: number; version: number; lie: Lie }
/** What the page reads of a tile on the CPU (`groundAt`), a texel each, the tile's gutter included: the ground's height, m
 * (the tile's two height planes added, as land_tile.wgsl `read_tile` adds them), its wetness index (the first plane's third
 * number, `Tiled.twi`), and the pond the texel lies in (the tile's second plane's pond number; -1: none), whether any texel lies in a pond, and for each block of `CHANNEL_BLOCK` texels square (ground-near.ts) the samples its texels name and how near the line of their channel a point of the block may lie, m. The wetness index stays as the half the tile holds it as (`unhalf`
 * reads it), so a tile's copy takes 8 bytes a texel, not 12. */
export interface Lie { h: Float32Array; twi: Uint16Array; pond: Int16Array; ponded: boolean; near: Float32Array; sample: Int32Array }
/** What a plate's draw reads of the ground, for the parts its program may leave out (ground-parts.ts): the tiles it reads and the window of the map it draws, m from the map's north-west corner (west, north, east, south). */
export interface Reads { tiles: PlateAt[]; window: number[] }
/** What the walk reads of a tile of its own depth (`navTile`), a texel each, without the gutter: the ground's height, m, the
 * signed distance to its channel's line, m (`NO_CHANNEL_M` where none reaches), that channel's sample as the tile names it
 * (its step from the texel's own: view/src/ground/channels.rs `code`; 0: none) and the pond the texel lies in (-1: none);
 * `x` and `y` the tile's column and row, `texel` a texel's side, m. */
export interface NavLie { x: number; y: number; texel: number; h: Float32Array; sd: Float32Array; code: Uint16Array; pond: Int16Array }
/** The ground at a point as the page reads it on the CPU (`groundAt`): its height, m, its wetness index, the depth of the
 * liquid standing over it, m, and whether it lies in a pond at all (its depth then follows the ponds' levels). */
export interface GroundPoint { h: number; twi: number; liquid: number; ponded: boolean }
/** The relief the world built its samples from, and the version of those samples (wasm/src/world.rs `relief`,
 * `ground_version`). */
export interface Built { relief: Uint8Array; version: number }
/** What edits moved the ground since the samples of a version (wasm/src/shown.rs `preview`): the window of the
 * terrain's samples it tells (west column, north row, width, height), that version (`over`), whether it is a part (a
 * paint's: what lies outside its window stays as it was) or whole (nothing moved outside it), and of its samples row by
 * row how far each moved, m, and the depth of its loose ground once the samples are built again, m (`dh` and `loose`
 * are two views of one buffer: neither's `.buffer` is its own). */
export interface Preview { window: [number, number, number, number]; over: number; part: boolean; dh: Float32Array; loose: Float32Array }
