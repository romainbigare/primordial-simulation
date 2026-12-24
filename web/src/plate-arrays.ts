// The array textures the slow layer's plates are drawn into, made once (docs: strategy "2.2 Memory and format"): the plates' colour (its alpha the share of a texel the woody crowns cover,
// lib/season.wgsl), the premultiplied cover in the same slots, the ground's snow of each plate (a layer for each slot), the trees' depth
// of the plates that have trees (lib/live_depth.wgsl bytes) and the numbers of the moving water of those that have water (lib/motion.wgsl). The two
// side arrays hold fewer layers than the colour array, so a slot of the colour array names its side layers through a `SideMap`.
import { type Format, Gpu, TOUCH_SCREEN, Texture } from './gpu';
import type { DrawCell } from './plate-focus';
import { PLATE_SIDE } from './plate-grid';
import { SideMap } from './plate-side';
import { LAYERS_POINTER, LAYERS_TOUCH, WATER_LAYERS, plateSlots } from './plate-budget';

/** The trees' layer a plate with no trees reads: blank (zeros). */
export const NO_TREES = 0;

/** The layers a plate holds: its slot's (colour, cover, snow), its trees' (`NO_TREES`: none) and its water's (null: none). */
export interface Layers { slot: number; trees: number; water: number | null }

/** The side layers taken from a slot that held them. */
export interface Stolen { trees: number; water: number; inUse: { trees: number; water: number } }

export class PlateArrays {
  readonly colour: Texture;
  readonly canopy: Texture;
  readonly trees: Texture;
  /** The ground's snow of each slot's plate: where its snow comes and how it is lit (lib/season.wgsl `snow_texel`), two bytes a texel. */
  readonly snow: Texture;
  private waterA: Texture | null = null;
  private waterB: Texture | null = null;
  /** One layer of each format, through which a layer is copied to another of its array: no card call reads and writes one texture. */
  private readonly scratch = new Map<Format, Texture>();
  private readonly treesOf: SideMap;
  private readonly waterOf: SideMap;

  /** The plates the colour array holds. */
  readonly slots: number;

  /** Arrays as large as the device's memory for the plates and the card allow. */
  constructor(private readonly gpu: Gpu, budget: 'normal' | 'cache' | 'matched' = 'normal') {
    const limit = TOUCH_SCREEN ? LAYERS_TOUCH : LAYERS_POINTER, maximum = gpu.maxLayers();
    this.slots = plateSlots(limit, maximum, budget !== 'normal');
    // The matched diagnostic changes requested storage alone. Both runs address the same layers.
    const allocated = budget === 'matched' ? plateSlots(limit, maximum, false) : this.slots;
    this.colour = gpu.texture('plates', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', allocated, 1, true);
    this.canopy = gpu.texture('plate canopy', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', allocated, 1, true);
    this.snow = gpu.texture('plate snow', PLATE_SIDE, PLATE_SIDE, 'rg8unorm', allocated, 1, true);
    this.trees = gpu.texture('plate trees', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', allocated + 1, 1, true);
    this.treesOf = new SideMap(this.slots + 1, NO_TREES + 1);
    this.waterOf = new SideMap(WATER_LAYERS);
  }

  /** Water textures are made only when a plate needs moving water. */
  get motionA(): Texture { return this.waterA ??= this.gpu.texture('plate water', PLATE_SIDE, PLATE_SIDE, 'rgba8unorm', WATER_LAYERS, 1, true); }
  get motionB(): Texture { return this.waterB ??= this.gpu.texture('plate ripples', PLATE_SIDE, PLATE_SIDE, 'rg8unorm', WATER_LAYERS, 1, true); }

  /** Both channels of the current field are resident when a water plate has been drawn. */
  get current(): { a: Texture; b: Texture } | null {
    return this.waterA && this.waterB ? { a: this.waterA, b: this.waterB } : null;
  }

  /** The layer of the trees' array that slot `slot` of the colour array reads: its own, or the blank one where its plate has no trees. */
  side(slot: number): number { return this.treesOf.of(slot) ?? NO_TREES; }

  /** The layer of the water arrays slot `slot` holds (null: its plate has no moving water). */
  water(slot: number): number | null { return this.waterOf.of(slot); }

  /** How many layers of the trees' and of the water's arrays were taken from a plate that still held them (its plate then shows without trees, or without moving water), and how many of those from a plate on the screen (`inUse`). */
  stolen(): Stolen { return { trees: this.treesOf.stolen, water: this.waterOf.stolen, inUse: { trees: this.treesOf.stolenInUse, water: this.waterOf.stolenInUse } }; }

  /** The trees' layer of slot `slot`, taken for its plate drawn at `frame`. */
  takeTrees(slot: number, frame: number): number { return this.treesOf.take(slot, frame); }

  /** The water layer of slot `slot`, taken for its plate drawn at `frame`. */
  takeWater(slot: number, frame: number): number { return this.waterOf.take(slot, frame); }

  /** Slot `slot` is shown at `frame`: its side layers are used then too. */
  touch(slot: number, frame: number): void { this.treesOf.touch(slot, frame); this.waterOf.touch(slot, frame); }

  /** Slot `slot` holds no plate any more: its side layers are free. */
  release(slot: number): void { this.treesOf.release(slot); this.waterOf.release(slot); }

  /** The cells with each plate named by its tree layer, or null when every linked layer is blank. */
  treeCells(cells: DrawCell[]): DrawCell[] | null {
    let hasTrees = false;
    const mapped = cells.map(c => ({ ...c, chain: c.chain.map(l => {
      const slot = l.slot < 0 ? l.slot : this.side(l.slot);
      if (slot > NO_TREES) hasTrees = true;
      return { ...l, slot };
    }) }));
    return hasTrees ? mapped : null;
  }

  /** Copy the plate of the layers `from` into those of `to`: the colour, the cover and the snow, the trees' depth (the blank layer's zeros where `from` has none) where `to` has trees, and the water where it has
   * water, cleared to none where `from` has none. */
  copy(gpu: Gpu, from: Layers, to: Layers): void {
    for (const t of [this.colour, this.canopy, this.snow]) this.copyLayer(gpu, t, from.slot, to.slot);
    if (to.trees !== NO_TREES) this.copyLayer(gpu, this.trees, from.trees, to.trees);
    if (to.water === null) return;
    if (from.water === null) gpu.pass([{ of: this.motionA, layer: to.water }, { of: this.motionB, layer: to.water }], [0, 0, 0, 0]).end();
    else for (const t of [this.motionA, this.motionB]) this.copyLayer(gpu, t, from.water, to.water);
  }

  private copyLayer(gpu: Gpu, of: Texture, from: number, to: number): void {
    let through = this.scratch.get(of.format);
    if (!through) this.scratch.set(of.format, through = gpu.texture('plate copy', PLATE_SIDE, PLATE_SIDE, of.format, 1, 1, true));
    gpu.copy({ of, layer: from }, through);
    gpu.copy(through, { of, layer: to });
  }

  /** Every side layer is free (a lost context, a new world). */
  clear(): void { this.treesOf.clear(); this.waterOf.clear(); }

  /** The arrays are let go. */
  drop(gpu: Gpu): void { [this.colour, this.canopy, this.snow, this.trees, this.waterA, this.waterB, ...this.scratch.values()].forEach(t => { if (t) gpu.drop(t); }); }
}
