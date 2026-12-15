// The trees' tiles: the marks of each lattice (lattices.ts), decided once for a version of the world into a tile, and read by every plate and level that draws trees there. A tile is
// `TILE_BLOCKS` x `TILE_BLOCKS` blocks of `BLOCK_CELLS` cells a side of one lattice, fixed in the world (the cell of whole number c is in tile floor(c / `TILE_CELLS`)), held in a slot of an atlas of
// textures with a block of cells about it on every side (the marks of the cells whose marks reach into its own). A block is decided once (marks, then reach: lib/cells.wgsl `reach_of` reads the marks
// of the cells about a cell, so a block's reach waits for the marks of the blocks about it), in the order the plates that read it ask. A plate waits for the blocks it reads, not for its tiles.
// A tile's slot is kept by the plates' own store (plate-store.ts: rank, the version it is of), so a tile is a function of its place and the version it is made for.
import { type Gpu, type Texture } from './gpu';
import { BLOCK_CELLS, TILE_BLOCKS, TILE_TEXELS, TREE_COLS } from './layout';
import { FELL_REACH, LATTICES, ROWS_MOST } from './lattices';
import { type MapOf, type TileMeta } from './ground-types';
import { type Grid, type PlateAt, type Squares, TOUCH_GROUND_STEP, groundDepth, groundTiles, texelM } from './plate-grid';
import { PlateStore } from './plate-store';

/** The cells a tile has a side (its own, the block of cells about it not counted). */
export const TILE_CELLS = TILE_BLOCKS * BLOCK_CELLS;
/** The blocks a slot has a side: the tile's and a block more on each side. */
const SLOT_BLOCKS = TILE_BLOCKS + 2;
/** The slots of the atlas down it (across it, `TREE_COLS`): 24 of 1.8 MB, the tiles a view of a phone reads and room for a pan. */
const TREE_ROWS = 4;
export const TREE_SLOTS = TREE_COLS * TREE_ROWS;
/** The cells about a cell its pixel's size touches, at most (a mark shows from two pixels, a mark is at most 2.5 cells wide: `CROWN_FIRST_PX`, lattices.ts), and the cells a pixel looks at past those (a felled trunk's, the rows
 * south): all of them fall within a block, so the block about a block decides every mark a block's reach reads. */
const TOUCH_CELLS_MOST = 2;
if (TILE_TEXELS !== SLOT_BLOCKS * BLOCK_CELLS) throw new Error(`a slot of the trees' atlas is ${SLOT_BLOCKS * BLOCK_CELLS} texels a side, the layout ${TILE_TEXELS} (web/shade/src/layout.rs)`);
if (BLOCK_CELLS < FELL_REACH + ROWS_MOST + TOUCH_CELLS_MOST) throw new Error(`a block of ${BLOCK_CELLS} cells does not hold the cells a pixel looks at about its own`);

/** A tile's place, named as a plate's is (`PlateAt`): its lattice in `depth`, its column and row of tiles in `x` and `y`. */
export type TileAt = PlateAt;

/** The first and last cell (whole numbers, counted from the world's corner) of lattice `l` that the metres `from` to `to` touch, grown by `grow` cells each side. */
export function cellsOver(l: number, from: number, to: number, grow: number): [number, number] {
  return [Math.floor(from / LATTICES[l]) - grow, Math.floor(to / LATTICES[l]) + grow];
}

/** The tiles of lattice `l` that the cells `x` and `y` (first and last each) lie in, inside the map (`cells`: cells of the lattice across and down the map), row by row. */
export function tilesOf(l: number, x: [number, number], y: [number, number], cells: [number, number]): TileAt[] {
  const out: TileAt[] = [], per = (c: number) => Math.floor(c / TILE_CELLS);
  for (let ty = Math.max(per(y[0]), 0); ty <= Math.min(per(y[1]), per(cells[1] - 1)); ty++) {
    for (let tx = Math.max(per(x[0]), 0); tx <= Math.min(per(x[1]), per(cells[0] - 1)); tx++) out.push({ depth: l, x: tx, y: ty });
  }
  return out;
}

/** The cells of lattice `l` across and down the map. */
export function mapCells(g: Grid, l: number): [number, number] { return [Math.ceil((g.map.w * g.map.cell_m) / LATTICES[l]), Math.ceil((g.map.h * g.map.cell_m) / LATTICES[l])]; }

/** The squares tile `t` covers (its own cells, not the block about them). */
export function tileSquares(g: Grid, t: TileAt): Squares {
  const side = (TILE_CELLS * LATTICES[t.depth]) / g.map.cell_m;
  return [t.x * side, t.y * side, (t.x + 1) * side, (t.y + 1) * side];
}

/** The depth of the plates whose texel is nearest lattice `l`'s cell, on a log scale: the plates whose ground a tile of the lattice is decided over. */
function treeDepth(g: Grid, l: number): number {
  const far = (d: number) => Math.abs(Math.log(texelM(g, d) / LATTICES[l]));
  let best = g.meta.depths[0];
  for (let d = best; d <= g.top; d++) if (far(d) < far(best)) best = d;
  return best;
}

/** The finest texels, m, a ground tile lays a channel's line with: the coarsest ground texel any lattice's decision reads (`treeDepth`, `groundDepth`) on the map at the touch screen's ground step, whatever screen the page runs on, so the water and every plant read one line at every zoom and on every device. One number for a world, handed to the makers of the ground's tiles (ground.ts). */
export function lineTexelM(meta: TileMeta, map: MapOf): number {
  const g: Grid = { meta, map, top: meta.depths[0], groundStep: TOUCH_GROUND_STEP, room: { slots: Infinity, w: 0, h: 0 } };
  while (texelM(g, g.top) > Math.min(...LATTICES)) g.top++;
  return Math.max(...LATTICES.map((_, l) => texelM(g, groundDepth(g, treeDepth(g, l)))));
}

/** The ground tile `t` is decided over: the squares of its cells and the block of cells about them (`rect`), and the ground tiles at the ground depth of the plates of `treeDepth` under it (`tiles`). */
export function tileGround(g: Grid, t: TileAt): { rect: Squares; tiles: PlateAt[] } {
  const own = tileSquares(g, t), grow = (BLOCK_CELLS * LATTICES[t.depth]) / g.map.cell_m;
  return { rect: [own[0] - grow, own[1] - grow, own[2] + grow, own[3] + grow], tiles: groundTiles(g, treeDepth(g, t.depth), own, grow * g.map.cell_m) };
}

/** The blocks (in a slot's: 0 is the block about the tile before its first) of a tile that lie over its cells `x` and `y` (first and last each, counted from the world's corner), the tile's cells only. Null where none. */
function blocksOver(t: TileAt, x: [number, number], y: [number, number]): Blocks | null {
  const first = [t.x * TILE_CELLS, t.y * TILE_CELLS], at = (c: number, axis: number) => Math.min(Math.max(c - first[axis], 0), TILE_CELLS - 1);
  if (x[1] < first[0] || x[0] >= first[0] + TILE_CELLS || y[1] < first[1] || y[0] >= first[1] + TILE_CELLS) return null;
  return [1 + Math.floor(at(x[0], 0) / BLOCK_CELLS), 1 + Math.floor(at(y[0], 1) / BLOCK_CELLS), 1 + Math.floor(at(x[1], 0) / BLOCK_CELLS), 1 + Math.floor(at(y[1], 1) / BLOCK_CELLS)];
}

/** A range of a slot's blocks: first column and row, last column and row, each inclusive. */
export type Blocks = [number, number, number, number];
/** The blocks a draw reads of a tile: those over the cells it reads, whose reach words it reads (`reach`) and, with the block about each, whose marks they read (`marks`). Null where it reads none. */
export function blocksRead(t: TileAt, x: [number, number], y: [number, number]): { marks: Blocks; reach: Blocks } | null {
  const reach = blocksOver(t, x, y);
  return reach && { reach, marks: [reach[0] - 1, reach[1] - 1, reach[2] + 1, reach[3] + 1] };
}

/** A rectangle of the atlas to draw a pass into (x, y, w, h texels) and what to do once it is drawn: the blocks in it are decided. */
export interface BlockRect { pass: 'marks' | 'reach'; rect: number[]; landed: () => void }

/** What a slot's tile has decided: of each block of the slot, whether its marks and its reach words are. */
interface Held { marks: Uint8Array; reach: Uint8Array; felled: boolean }

/** The atlas of the trees' tiles and the slots that hold them. */
export class TreeTiles {
  /** The slots: which holds which tile, of which version (plate-store.ts: a tile is whole as soon as it is taken, its blocks are decided as they are read). */
  readonly store = new PlateStore(TREE_SLOTS);
  private held: (Held | null)[] = new Array<Held | null>(TREE_SLOTS).fill(null);
  private made: { words: Texture[]; reach: Texture } | null = null;

  /** The atlas on `gpu`: a texture for each word of a mark and one for the reach words, made once. */
  atlas(gpu: Gpu): { words: Texture[]; reach: Texture } {
    if (!this.made) {
      const one = () => gpu.texture('trees atlas', TREE_COLS * TILE_TEXELS, TREE_ROWS * TILE_TEXELS, 'rgba8unorm', 1, 1, true);
      this.made = { words: [one(), one(), one(), one()], reach: one() };
    }
    return this.made;
  }

  /** The slot that holds tile `t` for a plate of version `version`: the one kept if it is not behind it (`behind`), else one taken, which holds no block yet. Null where every slot holds a tile the plate reads or
   * a tile of less rank than `t` (`rankOf`, least first: a slot is given up from the most). `felled`: trunks lie felled in the tile. A plate of the version pending is drawn aside, and so are its tiles (`aside` names the reach of a tile for the screen to read it:
   * the tiles it reads are never taken): they take the place of the tiles kept when the version is swapped in (`PlateStore.swap`), and the screen's tiles stay what the plates of the version shown read until then. */
  slot(t: TileAt, version: number, behind: (slot: number) => boolean, rankOf: (t: TileAt) => number, felled: boolean, aside: ((t: TileAt) => number) | null = null): number | null {
    const kept = aside ? this.store.aside(t) ?? this.store.best(t) : this.store.best(t);
    if (kept !== null && !behind(kept)) return kept;
    const slot = this.store.take(t, version, rankOf, aside !== null, aside ? s => aside(s) === 0 : undefined);
    if (slot === null) return null;
    this.store.whole(slot, t, version);
    this.held[slot] = { marks: new Uint8Array(SLOT_BLOCKS * SLOT_BLOCKS), reach: new Uint8Array(SLOT_BLOCKS * SLOT_BLOCKS), felled };
    return slot;
  }

  /** The tile held in `slot` (null: none). */
  at(slot: number): TileAt | null { return this.store.slot(slot)?.at ?? null; }

  /** Whether trunks lie felled in the tile of `slot`. */
  felled(slot: number): boolean { return this.held[slot]?.felled ?? false; }

  /** The first texel (x, y) of `slot` in the atlas. */
  origin(slot: number): [number, number] { return [(slot % TREE_COLS) * TILE_TEXELS, Math.floor(slot / TREE_COLS) * TILE_TEXELS]; }

  /** The rectangles of the atlas to draw to decide the blocks `want` of `slot`'s tile in `pass` that are not decided yet, a block row's run of them a rectangle. */
  missing(slot: number, pass: 'marks' | 'reach', want: Blocks): BlockRect[] {
    const held = this.held[slot]!, flags = pass === 'marks' ? held.marks : held.reach, [ox, oy] = this.origin(slot), out: BlockRect[] = [];
    const [c0, r0, c1, r1] = [Math.max(want[0], 0), Math.max(want[1], 0), Math.min(want[2], SLOT_BLOCKS - 1), Math.min(want[3], SLOT_BLOCKS - 1)];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (flags[r * SLOT_BLOCKS + c]) continue;
        let end = c;
        while (end + 1 <= c1 && !flags[r * SLOT_BLOCKS + end + 1]) end++;
        const first = c, last = end;
        out.push({ pass, rect: [ox + first * BLOCK_CELLS, oy + r * BLOCK_CELLS, (last - first + 1) * BLOCK_CELLS, BLOCK_CELLS], landed: () => { for (let k = first; k <= last; k++) flags[r * SLOT_BLOCKS + k] = 1; } });
        c = end;
      }
    }
    return out;
  }

  /** Every slot is free (a lost context, a new world). */
  clear(): void { this.store.clear(); this.held.fill(null); }

  /** The atlas is let go. */
  drop(gpu: Gpu): void { if (this.made) [...this.made.words, this.made.reach].forEach(t => gpu.drop(t)); this.made = null; this.clear(); }
}
