// The array textures the slow layer's plates are drawn into, made once (docs: strategy "2.2 Memory and format"): the plates' colour, the trees' depth
// of the plates that have trees (lib/live_depth.wgsl bytes) and the numbers of the moving water of those that have water (lib/motion.wgsl). The two
// side arrays hold fewer layers than the colour array, so a slot of the colour array names its side layers through a `SideMap`. The colour array has
// layers past the slots' for the plates whose moving water is lit at the real time (beat.ts): the screen shows such a layer in place of the plate's own.
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import type { Cell } from './plate-choice';
import { PLATE_SIDE } from './plate-grid';
import { SideMap } from './plate-side';
import { MarkSet } from './textures';

/** Layers of the plates' colour array (a plate each, 258 x 258 texels of 4 bytes: 0.27 MB a layer), the plates' own and those that hold plates lit at the real time. A phone holds 256, 68 MB: the plates in view (72 at
 * most on a tall screen), the ancestors of those, the base that stays, and room for a pan; WebGL2 guarantees 256 layers to an array, so a screen with
 * a pointer holds twice as many only where the card allows them (a desktop's maximum is 2048). */
const PLATES_PHONE = 256, PLATES_DESKTOP = 512;
/** The share of the colour array's layers the trees' depth array holds: only the plates at the depths where the cover's marks show (the few finest, near the
 * view) have trees; the layer 0 is blank and shared by every plate that has none. */
const TREES_SHARE = 0.5;
/** The share of the colour array's layers each of the water arrays holds: only plates in view that hold moving water (a river, a lake) need numbers. */
const WATER_SHARE = 0.28;
/** The trees' layer a plate with no trees reads: blank (zeros). */
export const NO_TREES = 0;

export class PlateArrays {
  readonly colour: Texture;
  readonly trees: Texture;
  readonly motionA: Texture;
  readonly motionB: Texture;
  /** The two targets the water's numbers of a plate with no moving water are written to, and nothing reads (the live map is drawn into three targets always). */
  readonly sink: { of: Texture; layer: number }[];
  /** The textures the marks of the plate being drawn are decided into, one set for each copy of the map in it (a plate's marks are its own: no other decision can take them away). */
  readonly marks: MarkSet[] = [];
  private readonly treesOf: SideMap;
  private readonly waterOf: SideMap;
  private readonly litOf: SideMap;

  /** The plates the colour array holds (its layers but those of the plates lit). */
  readonly slots: number;

  /** Arrays as large as the screen and the card allow. */
  constructor(gpu: Gpu) {
    const total = Math.min(TOUCH_SCREEN ? PLATES_PHONE : PLATES_DESKTOP, gpu.maxLayers()), layers = (share: number) => Math.max(2, Math.round(total * share));
    this.slots = total - layers(WATER_SHARE);
    this.colour = gpu.texture('plates', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', total, 1, true);
    this.trees = gpu.texture('plate trees', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', layers(TREES_SHARE) + 1, 1, true);
    this.motionA = gpu.texture('plate water', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', layers(WATER_SHARE), 1, true);
    this.motionB = gpu.texture('plate water', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', layers(WATER_SHARE), 1, true);
    const sink = gpu.texture('plate sink', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', 2, 1, true);
    this.sink = [{ of: sink, layer: 0 }, { of: sink, layer: 1 }];
    this.treesOf = new SideMap(this.trees.layers, NO_TREES + 1);
    this.waterOf = new SideMap(this.motionA.layers);
    this.litOf = new SideMap(this.motionA.layers);
  }

  /** The layer of the trees' array that slot `slot` of the colour array reads: its own, or the blank one where its plate has no trees. */
  side(slot: number): number { return this.treesOf.of(slot) ?? NO_TREES; }

  /** The layer of the water arrays slot `slot` holds (null: its plate has no moving water). */
  water(slot: number): number | null { return this.waterOf.of(slot); }

  /** The layer of the colour array that holds slot `slot`'s plate lit at the real time, or null where it holds none. */
  lit(slot: number): number | null { const l = this.litOf.of(slot); return l === null ? null : this.slots + l; }

  /** The lit layer of slot `slot`, taken for a beat at `frame`. */
  takeLit(slot: number, frame: number): number { return this.slots + this.litOf.take(slot, frame); }

  /** How many plates hold a lit layer. */
  litCount(): number { return this.litOf.held; }

  /** Slot `slot` gives its lit layer back (the beat could not draw it).  */
  dropLit(slot: number): void { this.litOf.release(slot); }

  /** The marks' textures for copy `copy` of the map in the plate being drawn. */
  marksOf(copy: number): MarkSet { return (this.marks[copy] ??= new MarkSet()); }

  /** The trees' layer of slot `slot`, taken for its plate drawn at `frame`. */
  takeTrees(slot: number, frame: number): number { return this.treesOf.take(slot, frame); }

  /** The water layer of slot `slot`, taken for its plate drawn at `frame`. */
  takeWater(slot: number, frame: number): number { return this.waterOf.take(slot, frame); }

  /** Slot `slot` is shown at `frame`: its side layers are used then too. */
  touch(slot: number, frame: number): void { this.treesOf.touch(slot, frame); this.waterOf.touch(slot, frame); this.litOf.touch(slot, frame); }

  /** Slot `slot` holds no plate any more: its side layers are free. */
  release(slot: number): void { this.treesOf.release(slot); this.waterOf.release(slot); this.litOf.release(slot); }

  /** The cells with each fine source named by its layer of the trees' array, for `PlateCompose.trees` (which reads the layer `fine.slot` of the array it is given). */
  treeCells(cells: Cell[]): Cell[] { return cells.map(c => ({ ...c, fine: { ...c.fine, slot: this.side(c.fine.slot) } })); }

  /** The cells with each source that has a lit layer named by it, for the colour draw (`PlateCompose.screen`). */
  litCells(cells: Cell[]): Cell[] {
    const lit = (s: Cell['fine']) => ({ ...s, slot: this.lit(s.slot) ?? s.slot });
    return cells.map(c => ({ ...c, fine: lit(c.fine), coarse: lit(c.coarse), edge: lit(c.edge) }));
  }

  /** Every side layer is free (a lost context, a new world). */
  clear(): void { this.treesOf.clear(); this.waterOf.clear(); this.litOf.clear(); }

  /** The arrays are let go. */
  drop(gpu: Gpu): void { this.marks.forEach(m => m.drop(gpu)); [this.colour, this.trees, this.motionA, this.motionB, this.sink[0].of].forEach(t => gpu.drop(t)); }
}
