// The animals' lookup texture (lib/animals.wgsl `cell_box`): where each cell of each animal lies in the array of the sprites now, two texels a cell, written by the store
// (animal-store.ts) as packs come and go and read by the animals' programs. Four 32-bit floats a texel: a cell's layer, its corner in the layer (texels) and the side of
// its animal's frame at the size loaded, then its box's corner in the frame and its size. A cell whose pack is not loaded has a frame of 0.
import { Gpu, Texture } from './gpu';
import { ANIMAL_LOOKUP_ACROSS } from './layout';

/** The floats of a texel. */
const FLOATS = 4;

/** The lookup of `cells` cells. */
export class Lookup {
  private data: Float32Array;
  private rows: number;
  private tex = new WeakMap<Gpu, Texture>();
  private due = true;
  constructor(cells: number) {
    this.rows = Math.ceil((2 * cells) / ANIMAL_LOOKUP_ACROSS);
    this.data = new Float32Array(ANIMAL_LOOKUP_ACROSS * this.rows * FLOATS);
  }

  /** Cell `cell` is kept at `layer`, `x`, `y` of the array, its animal's frame `frame` texels a side, its box at `lox`, `loy` of the frame, `w` x `h` (none: it is not). */
  set(cell: number, kept: { layer: number; x: number; y: number; frame: number; lox: number; loy: number; w: number; h: number } | null): void {
    const at = 2 * cell * FLOATS;
    this.data.set(kept ? [kept.layer, kept.x, kept.y, kept.frame, kept.lox, kept.loy, kept.w, kept.h] : [0, 0, 0, 0, 0, 0, 0, 0], at);
    this.due = true;
  }

  /** The texture on `gpu`, sent anew where a cell changed since it was last asked for. */
  texture(gpu: Gpu): Texture {
    let t = this.tex.get(gpu);
    if (!t) { t = gpu.texture('animals lookup', ANIMAL_LOOKUP_ACROSS, this.rows, 'rgba32float'); this.tex.set(gpu, t); this.due = true; }
    if (this.due) { gpu.write(t, this.data); this.due = false; }
    return t;
  }
}
