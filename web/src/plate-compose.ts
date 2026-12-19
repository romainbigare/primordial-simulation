// Putting the slow layer's plates on the screen (docs: strategy "2.5 Composing a frame"). The screen is a list of cells: each a place at the depth shown
// with the chain of plates its pixels read (plate-focus.ts `drawCells`), and the focus field's lattice, which gives each pixel its level. One instanced
// draw (shaders/plates.wgsl) draws all of them from the plates' array texture under the season shown (season.ts), the cells' numbers laid in one reused data texture (the pattern of lines.ts),
// the lattice in one small float texture: no texture is made, and no array, in a frame that has no more cells than the last. A second small draw
// (shaders/plate_trees.wgsl) writes the trees' depth of the same cells, the bytes of the nearest texel and never a blend, into one screen-sized texture
// the live layer reads as it reads a picture's.
import { Draw, Gpu, Texture, notMade } from './gpu';
import { openSea } from './field-window';
import { squaresOf } from './ground-types';
import type { Grid } from './plate-grid';
import type { Screen } from './plate-choice';
import { type DrawCell, type Field } from './plate-focus';
import { half } from './canopy';
import { BIND, FALL_NOISE_CELL, PLATE_CELLS_ACROSS, PLATE_CELL_TEXELS, SNOW_RAMP } from './layout';
import { NOISE_SIDE } from './gpu-noise';

/** What the cells' places are worked out from: the ground's tiles' shape and the map (a `Grid` serves). */
export type Placing = Pick<Grid, 'meta' | 'map'>;

/** The floats of a cell in the data texture: `PLATE_CELL_TEXELS` texels of four. */
const CELL_FLOATS = 4 * PLATE_CELL_TEXELS;

/** What a draw shows (a composition): the cells, and the field whose lattice gives their pixels' levels. */
export interface Composition { cells: DrawCell[]; field: Field }

/** The texels across the fall noise's texture (shaders/fall_noise.wgsl): `FALL_NOISE_CELL` texels for each cell of the noise's period. */
const FALL_NOISE_SIDE = NOISE_SIDE * FALL_NOISE_CELL;

/** A data texture of cells, and the floats it is written from. */
interface Cells { texture: Texture; floats: Float32Array; sent: Float32Array | null; rows: number }

export class PlateCompose {
  private readonly composeInfo = new Float32Array(4);
  private colourCells: Cells | null = null;
  private depthCells: Cells | null = null;
  /** The trees' depth of the last `trees`: the screen's size in pixels. */
  private depth: Texture | null = null;
  private fadeTexture: Texture | null = null;
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  /** The lattice of the focus field as the card holds it (levels less the depth shown, 16-bit floats), its bits, and the stamp of the lattice they are of. */
  private lattice: { texture: Texture; bits: Uint16Array; stamp: number } | null = null;
  /** The textures the compose looks up that a program draws once (`bake`), by that program's name. */
  private readonly baked = new Map<string, { texture: Texture; drawn: boolean }>();

  /** `placing` says where a plate lies in squares (it changes with the world). */
  constructor(public placing: Placing) {}

  /** Draw the cells on `into` (null: the screen's canvas), filling it first with the open sea's colour: each cell as `colour`, the plates'
   * array, and `snow`, the plates' snow array, hold it under the season shown (`season`: its bindings for the plates' version, season.ts `binds`), mixed with its coarse source.
   * With `alpha` under 1 the cells are drawn over what `into` holds, covering it by `alpha` (a world change's fade), and it is not cleared. */
  screen(gpu: Gpu, colour: Texture, litColour: Texture, snow: Texture, view: Composition, sc: Screen, alpha: number, into: Texture | null, season: Draw['binds'], canopy = false, previous: Texture | null = null, share = 0): void {
    const { cells } = view, held = this.fill(gpu, (this.colourCells = this.room(gpu, this.colourCells, 'plate cells', cells.length)), cells, sc);
    const d = this.drawn;
    d.instances = cells.length; d.alpha = alpha;
    d.binds[BIND.plateCells] = held.texture; d.binds[BIND.plateColour] = colour; d.binds[BIND.plateLit] = litColour; d.binds[BIND.plateSnow] = snow; d.binds[BIND.plateColourSampler] = 'smooth'; d.binds[BIND.snowRamp] = this.bake(gpu, 'snow_ramp', SNOW_RAMP + 1, 1, {});
    d.binds[BIND.fallNoise] = this.bake(gpu, 'fall_noise', FALL_NOISE_SIDE, FALL_NOISE_SIDE, {}); d.binds[BIND.fallSampler] = 'tile';
    this.composeInfo[0] = canopy ? 1 : 0;
    this.composeInfo[1] = previous ? share : -1;
    d.binds[BIND.canopyPrevious] = previous ?? d.binds[BIND.snowRamp];
    d.binds[BIND.composeInfo] = this.composeInfo.buffer;
    Object.assign(d.binds, season);
    this.bindField(gpu, view.field, d);
    const p = gpu.pass(into, !canopy && alpha >= 1 ? [...openSea(), 1] : undefined);
    if (cells.length) p.draw('plates', d, canopy || alpha < 1);
    p.end();
  }

  /** Mix two transparent canopy versions before laying them over the landscape. */
  fade(gpu: Gpu, colour: Texture, snow: Texture, kept: Composition, next: Composition, sc: Screen, share: number, oldSeason: Draw['binds'], newSeason: Draw['binds']): void {
    const w = Math.round(sc.w * sc.dpr), h = Math.round(sc.h * sc.dpr);
    if (this.fadeTexture && (this.fadeTexture.w !== w || this.fadeTexture.h !== h)) this.endFade(gpu);
    const previous = this.fadeTexture ??= gpu.texture('plate fade', w, h, 'rgba8unorm', 1, 1, true);
    gpu.pass(previous, [0, 0, 0, 0]).end();
    this.screen(gpu, colour, colour, snow, kept, sc, 1, previous, oldSeason, true);
    this.screen(gpu, colour, colour, snow, next, sc, 1, null, newSeason, true, previous, share);
  }

  /** Release the temporary version after its fade. */
  endFade(gpu: Gpu): void { if (this.fadeTexture) gpu.drop(this.fadeTexture); this.fadeTexture = null; }

  /** The texture of `w` x `h` texels that program `name` draws once, once it is made (until then it is empty, and so is the programs' first frame). */
  private bake(gpu: Gpu, name: string, w: number, h: number, binds: Draw['binds']): Texture {
    const b = this.baked.get(name) ?? { texture: gpu.texture(name, w, h, 'rgba8unorm', 1, 1, true), drawn: false };
    this.baked.set(name, b);
    if (!b.drawn && !notMade(gpu, [name]).length) {
      const p = gpu.pass(b.texture, [0, 0, 0, 1]);
      p.draw(name, { rect: [0, 0, w, h], binds }, false);
      p.end();
      b.drawn = true;
    }
    return b.texture;
  }

  /** The trees' depth of the cells: each pixel holds the bytes of the nearest texel of its cell's fine source in `trees`, the plates' array
   * of depth (a layer for each layer of the plates' colour), and none (zeros) where no cell lies. The texture is the screen's size in pixels
   * and kept between calls. */
  trees(gpu: Gpu, trees: Texture, view: Composition, sc: Screen): Texture {
    const { cells } = view;
    const w = Math.round(sc.w * sc.dpr), h = Math.round(sc.h * sc.dpr);
    if (this.depth?.w !== w || this.depth?.h !== h) {
      if (this.depth) gpu.drop(this.depth);
      this.depth = gpu.texture('plate trees', w, h, 'rgba8unorm', 1, 1, true);
    }
    const held = this.fill(gpu, (this.depthCells = this.room(gpu, this.depthCells, 'plate tree cells', cells.length)), cells, sc);
    const d = this.drawn;
    d.instances = cells.length; d.alpha = 1;
    d.binds[BIND.plateCells] = held.texture; d.binds[BIND.plateDepth] = trees;
    this.bindField(gpu, view.field, d);
    const p = gpu.pass(this.depth, [0, 0, 0, 0]);
    if (cells.length) p.draw('plate_trees', d, false);
    p.end();
    return this.depth;
  }

  /** The textures it holds are let go. */
  drop(gpu: Gpu): void {
    for (const c of [this.colourCells, this.depthCells]) if (c) gpu.drop(c.texture);
    if (this.depth) gpu.drop(this.depth);
    this.endFade(gpu);
    if (this.lattice) gpu.drop(this.lattice.texture);
    for (const b of this.baked.values()) gpu.drop(b.texture);
    this.baked.clear();
    this.colourCells = this.depthCells = this.depth = this.lattice = null;
  }

  /** A data texture of `held`'s kind with room for `n` cells: the same one while it holds them, else one of twice the rows asked or held. */
  private room(gpu: Gpu, held: Cells | null, label: string, n: number): Cells {
    const rows = Math.max(1, Math.ceil(n / PLATE_CELLS_ACROSS));
    if (held && held.rows >= rows) return held;
    if (held) gpu.drop(held.texture);
    const most = Math.max(rows, 2 * (held?.rows ?? 0));
    return { texture: gpu.texture(label, PLATE_CELLS_ACROSS * PLATE_CELL_TEXELS, most, 'rgba32float'), floats: new Float32Array(most * PLATE_CELLS_ACROSS * CELL_FLOATS), sent: null, rows: most };
  }

  /** Bind the lattice of `field` to the draw `d`, sent to the card if it is not the one the card holds. */
  private bindField(gpu: Gpu, field: Field, d: Draw): void {
    const { cols, rows, levels, n, stamp } = field.lattice;
    if (!this.lattice || this.lattice.texture.w < cols || this.lattice.texture.h < rows) {
      if (this.lattice) gpu.drop(this.lattice.texture);
      const w = Math.max(cols, this.lattice?.texture.w ?? 0), h = Math.max(rows, this.lattice?.texture.h ?? 0);
      this.lattice = { texture: gpu.texture('plate field', w, h, 'r16float'), bits: new Uint16Array(w * h), stamp: -1 };
    }
    const held = this.lattice;
    if (held.stamp !== stamp) {
      for (let b = 0; b < rows; b++) for (let a = 0; a < cols; a++) held.bits[b * held.texture.w + a] = half(levels[b * cols + a] - n);
      gpu.write(held.texture, held.bits);
      held.stamp = stamp;
    }
    d.binds[BIND.plateField] = held.texture; d.binds[BIND.plateFieldSampler] = 'smooth';
  }

  /** Lay the cells' numbers (lib/plate_cells.wgsl) in `into` and send them. A cell's rectangle is worked out from the squares of its plate
   * alone, so two cells that share an edge hold the same numbers for it and the draw lays no pixel between them. */
  private fill(gpu: Gpu, into: Cells, cells: DrawCell[], sc: Screen): Cells {
    const { meta, map } = this.placing, k = sc.cam.s * sc.dpr, oy = sc.cam.oy * sc.dpr, f = into.floats;
    cells.forEach((c, n) => {
      const side = squaresOf(meta, map, c.at.depth), ox = sc.copies[c.copy] * sc.dpr, o = n * CELL_FLOATS, depth = c.at.depth;
      f[o] = ox + c.at.x * side * k; f[o + 1] = oy + c.at.y * side * k;
      f[o + 2] = ox + (c.at.x + 1) * side * k; f[o + 3] = oy + (c.at.y + 1) * side * k;
      f[o + 4] = c.at.x; f[o + 5] = c.at.y; f[o + 6] = c.lx; f[o + 7] = c.ly;
      f[o + 8] = c.top - depth; f[o + 9] = c.zoom - depth; f[o + 10] = c.chain[4].slot; f[o + 11] = c.chain[5].slot;
      for (let i = 0; i < 4; i++) { f[o + 12 + i] = c.chain[i].slot; f[o + 16 + i] = c.chain[i].k; }
      f[o + 20] = c.chain[4].k; f[o + 21] = c.chain[5].k; f[o + 22] = side;
      for (let i = 0; i < 6; i++) f[o + 24 + i] = c.chain[i].snow ?? c.chain[i].slot;
    });
    // Water and live overlays often redraw the same geometry. Keep the exact
    // last upload per texture, including across fades and picture readbacks.
    if (into.sent) {
      let i = 0;
      const end = cells.length * CELL_FLOATS;
      while (i < end && into.sent[i] === f[i]) i++;
      if (i === end) return into;
      into.sent.set(f);
    } else into.sent = f.slice();
    gpu.write(into.texture, f);
    return into;
  }
}
