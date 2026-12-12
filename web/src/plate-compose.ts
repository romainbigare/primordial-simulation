// Putting the slow layer's plates on the screen (docs: strategy "2.5 Composing a frame"). The screen is a list of cells: each a plate of the
// depth shown (or of its nearest resident ancestor) with the part of that plate its rectangle of the screen shows, and a second, coarser
// source it is mixed with by a weight that follows the zoom (plate-choice.ts `choose` makes them). One instanced draw (shaders/plates.wgsl)
// draws all of them from the plates' array texture, the cells' numbers laid in one reused data texture (the pattern of lines.ts): no texture
// is made, and no array, in a frame that has no more cells than the last. A second small draw (shaders/plate_trees.wgsl) writes the trees' depth
// of the same cells, the bytes of the nearest texel and never a blend, into one screen-sized texture the live layer reads as it reads a picture's.
import type { Camera } from './gesture';
import { Draw, Gpu, Texture } from './gpu';
import { openSea } from './field-window';
import { MapOf, TileMeta, squaresOf } from './ground-types';
import { BIND, PLATE_CELLS_ACROSS, PLATE_CELL_TEXELS } from './layout';

/** A plate: its depth (the ground's quadtree, `squaresOf`), column and row. */
export interface PlateAt { depth: number; x: number; y: number }
/** A rectangle: west, north, east, south. */
export type Squares = [number, number, number, number];
/** A place a plate's picture is read from: its layer of the plates' array, the part of the plate's content (0..1 across it) the cell
 * shows, and how many levels coarser than asked it is. */
export interface Source { slot: number; uv: Squares; soft: number }
/** A cell of the screen: the plate it stands for, the copy of the map (a globe's wrap) it lies in, the source of its colour, the coarser
 * source it is mixed with and the coarse one's weight (0: the fine source alone, 1: the coarse alone). */
export interface Cell { at: PlateAt; copy: number; fine: Source; coarse: Source; mix: number }
/** The screen the cells are composed on: the camera (css px a square, and the map's corner), its size (css px), the pixels a css px takes, and
 * the css px of the west edge of each copy of the map. */
export interface Screen { cam: Camera; w: number; h: number; dpr: number; copies: number[] }
/** What the cells' places are worked out from: the ground's tiles' shape and the map. */
export interface Placing { meta: TileMeta; map: MapOf }

/** The floats of a cell in the data texture: `PLATE_CELL_TEXELS` texels of four. */
const CELL_FLOATS = 4 * PLATE_CELL_TEXELS;

/** A data texture of cells, and the floats it is written from. */
interface Cells { texture: Texture; floats: Float32Array; rows: number }

export class PlateCompose {
  private colourCells: Cells | null = null;
  private depthCells: Cells | null = null;
  /** The trees' depth of the last `trees`: the screen's size in pixels. */
  private depth: Texture | null = null;
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };

  /** `placing` says where a plate lies in squares (it changes with the world). */
  constructor(public placing: Placing) {}

  /** Draw the cells on `into` (null: the screen's canvas), filling it first with the open sea's colour: each cell as `colour`, the plates'
   * array, holds it, mixed with its coarse source. With `alpha` under 1 the cells are drawn over what `into` holds, covering it by
   * `alpha` (a world change's fade), and it is not cleared. */
  screen(gpu: Gpu, colour: Texture, cells: Cell[], sc: Screen, alpha: number, into: Texture | null): void {
    const held = this.fill(gpu, (this.colourCells = this.room(gpu, this.colourCells, 'plate cells', cells.length)), cells, sc);
    const d = this.drawn;
    d.instances = cells.length; d.alpha = alpha;
    d.binds[BIND.plateCells] = held.texture; d.binds[BIND.plateColour] = colour; d.binds[BIND.plateColourSampler] = 'smooth';
    const p = gpu.pass(into, alpha >= 1 ? [...openSea(), 1] : undefined);
    if (cells.length) p.draw('plates', d, alpha < 1);
    p.end();
  }

  /** The trees' depth of the cells: each pixel holds the bytes of the nearest texel of its cell's fine source in `trees`, the plates' array
   * of depth (a layer for each layer of the plates' colour), and none (zeros) where no cell lies. The texture is the screen's size in pixels
   * and kept between calls. */
  trees(gpu: Gpu, trees: Texture, cells: Cell[], sc: Screen): Texture {
    const w = Math.round(sc.w * sc.dpr), h = Math.round(sc.h * sc.dpr);
    if (this.depth?.w !== w || this.depth?.h !== h) {
      if (this.depth) gpu.drop(this.depth);
      this.depth = gpu.texture('plate trees', w, h, 'rgba8unorm', 1, 1, true);
    }
    const held = this.fill(gpu, (this.depthCells = this.room(gpu, this.depthCells, 'plate tree cells', cells.length)), cells, sc);
    const d = this.drawn;
    d.instances = cells.length; d.alpha = 1;
    d.binds[BIND.plateCells] = held.texture; d.binds[BIND.plateDepth] = trees;
    const p = gpu.pass(this.depth, [0, 0, 0, 0]);
    if (cells.length) p.draw('plate_trees', d, false);
    p.end();
    return this.depth;
  }

  /** The textures it holds are let go. */
  drop(gpu: Gpu): void {
    for (const c of [this.colourCells, this.depthCells]) if (c) gpu.drop(c.texture);
    if (this.depth) gpu.drop(this.depth);
    this.colourCells = this.depthCells = this.depth = null;
  }

  /** A data texture of `held`'s kind with room for `n` cells: the same one while it holds them, else one of twice the rows asked or held. */
  private room(gpu: Gpu, held: Cells | null, label: string, n: number): Cells {
    const rows = Math.max(1, Math.ceil(n / PLATE_CELLS_ACROSS));
    if (held && held.rows >= rows) return held;
    if (held) gpu.drop(held.texture);
    const most = Math.max(rows, 2 * (held?.rows ?? 0));
    return { texture: gpu.texture(label, PLATE_CELLS_ACROSS * PLATE_CELL_TEXELS, most, 'rgba32float'), floats: new Float32Array(most * PLATE_CELLS_ACROSS * CELL_FLOATS), rows: most };
  }

  /** Lay the cells' numbers (lib/plate_cells.wgsl) in `into` and send them. A cell's rectangle is worked out from the squares of its plate
   * alone, so two cells that share an edge hold the same numbers for it and the draw lays no pixel between them. */
  private fill(gpu: Gpu, into: Cells, cells: Cell[], sc: Screen): Cells {
    const { meta, map } = this.placing, k = sc.cam.s * sc.dpr, oy = sc.cam.oy * sc.dpr, f = into.floats;
    cells.forEach((c, n) => {
      const side = squaresOf(meta, map, c.at.depth), ox = sc.copies[c.copy] * sc.dpr, o = n * CELL_FLOATS;
      f[o] = ox + c.at.x * side * k; f[o + 1] = oy + c.at.y * side * k;
      f[o + 2] = ox + (c.at.x + 1) * side * k; f[o + 3] = oy + (c.at.y + 1) * side * k;
      f.set(c.fine.uv, o + 4); f.set(c.coarse.uv, o + 8);
      f[o + 12] = c.fine.slot; f[o + 13] = c.coarse.slot; f[o + 14] = c.mix;
    });
    gpu.write(into.texture, f);
    return into;
  }
}
