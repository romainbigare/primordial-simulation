// The array textures the slow layer's plates are drawn into, made once (docs: strategy "2.2 Memory and format"): the plates' colour (its alpha the share of a texel the woody crowns cover,
// lib/season.wgsl), the premultiplied cover in the same slots, the ground's snow of each plate (a layer for each slot), the trees' depth
// of the plates that have trees (lib/live_depth.wgsl bytes) and the numbers of the moving water of those that have water (lib/motion.wgsl). The two
// side arrays hold fewer layers than the colour array, so a slot of the colour array names its side layers through a `SideMap`. A separate array holds
// plates whose moving water is lit at the real time (beat.ts).
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import type { DrawCell, Link } from './plate-focus';
import { PLATE_SIDE } from './plate-grid';
import { SideMap } from './plate-side';
import { LAYERS_POINTER, LAYERS_TOUCH, WATER_LAYERS, slotsFor } from './plate-budget';

/** The trees' layer a plate with no trees reads: blank (zeros). */
export const NO_TREES = 0;

/** The side layers taken from a slot that held them. */
export interface Stolen { trees: number; water: number; inUse: { trees: number; water: number } }

export class PlateArrays {
  readonly colour: Texture;
  readonly canopy: Texture;
  private litTexture: Texture | null = null;
  readonly trees: Texture;
  /** The ground's snow of each slot's plate: where its snow comes and how it is lit (lib/season.wgsl `snow_texel`), two bytes a texel. */
  readonly snow: Texture;
  private waterA: Texture | null = null;
  private waterB: Texture | null = null;
  private readonly treesOf: SideMap;
  private readonly waterOf: SideMap;
  private readonly litOf: SideMap;

  /** The plates the colour array holds. */
  readonly slots: number;

  /** Arrays as large as the device's memory for the plates and the card allow (`slotsFor`). */
  constructor(private readonly gpu: Gpu) {
    this.slots = Math.min(slotsFor(TOUCH_SCREEN ? LAYERS_TOUCH : LAYERS_POINTER), gpu.maxLayers() - 1);
    this.colour = gpu.texture('plates', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', this.slots, 1, true);
    this.canopy = gpu.texture('plate canopy', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', this.slots, 1, true);
    this.snow = gpu.texture('plate snow', PLATE_SIDE, PLATE_SIDE, 'rg8unorm', this.slots, 1, true);
    this.trees = gpu.texture('plate trees', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', this.slots + 1, 1, true);
    this.treesOf = new SideMap(this.trees.layers, NO_TREES + 1);
    this.waterOf = new SideMap(WATER_LAYERS);
    this.litOf = new SideMap(WATER_LAYERS);
  }

  /** Water textures are made only when a plate needs moving water. */
  get motionA(): Texture { return this.waterA ??= this.gpu.texture('plate water', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', WATER_LAYERS, 1, true); }
  get motionB(): Texture { return this.waterB ??= this.gpu.texture('plate water', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', WATER_LAYERS, 1, true); }
  get litColour(): Texture { return this.litTexture ??= this.gpu.texture('plate light', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', WATER_LAYERS, 1, true); }

  /** No negative slot can name lit water until the first light pass allocates it. */
  lightSource(): Texture { return this.litTexture ?? this.colour; }

  /** The layer of the trees' array that slot `slot` of the colour array reads: its own, or the blank one where its plate has no trees. */
  side(slot: number): number { return this.treesOf.of(slot) ?? NO_TREES; }

  /** The layer of the water arrays slot `slot` holds (null: its plate has no moving water). */
  water(slot: number): number | null { return this.waterOf.of(slot); }

  /** The lit array layer for slot `slot`, or null where it holds none. */
  lit(slot: number): number | null { return this.litOf.of(slot); }

  /** The lit layer of slot `slot`, taken for a beat at `frame`. */
  takeLit(slot: number, frame: number): number { return this.litOf.take(slot, frame); }

  /** How many layers of the trees' and of the water's arrays were taken from a plate that still held them (its plate then shows without trees, or without moving water), and how many of those from a plate on the screen (`inUse`). */
  stolen(): Stolen { return { trees: this.treesOf.stolen, water: this.waterOf.stolen, inUse: { trees: this.treesOf.stolenInUse, water: this.waterOf.stolenInUse } }; }

  /** How many plates hold a lit layer. */
  litCount(): number { return this.litOf.held; }

  /** Slot `slot` gives its lit layer back (the beat could not draw it).  */
  dropLit(slot: number): void { this.litOf.release(slot); }

  /** The trees' layer of slot `slot`, taken for its plate drawn at `frame`. */
  takeTrees(slot: number, frame: number): number { return this.treesOf.take(slot, frame); }

  /** The water layer of slot `slot`, taken for its plate drawn at `frame`. */
  takeWater(slot: number, frame: number): number { return this.waterOf.take(slot, frame); }

  /** Slot `slot` is shown at `frame`: its side layers are used then too. */
  touch(slot: number, frame: number): void { this.treesOf.touch(slot, frame); this.waterOf.touch(slot, frame); this.litOf.touch(slot, frame); }

  /** Slot `slot` holds no plate any more: its side layers are free. */
  release(slot: number): void { this.treesOf.release(slot); this.waterOf.release(slot); this.litOf.release(slot); }

  /** The cells with each plate of a chain named by its layer of the trees' array, for `PlateCompose.trees` (which reads the layer `slot` of the array it is given). */
  treeCells(cells: DrawCell[]): DrawCell[] { return cells.map(c => ({ ...c, chain: c.chain.map(l => ({ ...l, slot: l.slot < 0 ? l.slot : this.side(l.slot) })) })); }

  /** The cells with each plate of a chain that has a lit layer named by it, for the colour draw (`PlateCompose.screen`); a plate's snow is read from its slot all the same. */
  litCells(cells: DrawCell[]): DrawCell[] {
    const lit = (l: Link): Link => {
      const layer = l.slot < 0 ? null : this.lit(l.slot);
      return { ...l, slot: layer === null ? l.slot : -1 - layer, snow: l.slot };
    };
    return cells.map(c => ({ ...c, chain: c.chain.map(lit) }));
  }

  /** Every side layer is free (a lost context, a new world). */
  clear(): void { this.treesOf.clear(); this.waterOf.clear(); this.litOf.clear(); }

  /** The arrays are let go. */
  drop(gpu: Gpu): void { [this.colour, this.canopy, this.snow, this.trees, this.litTexture, this.waterA, this.waterB].forEach(t => { if (t) gpu.drop(t); }); }
}
