// The map's shared shapes: the view, where a draw goes, what others draw over it.
import type { Draw, Gpu, HeldGpu, Pass, Texture } from './gpu';
import type { CoverDraw, CoverView } from './vegetation';
import type { CoverRecord } from './textures';
import type { Decide, Deciding } from './deciding';
import type { Grid, Squares } from './plate-grid';
import type { TileAt, TreeTiles } from './tree-tiles';
import type { Kinds } from './canopy';
import type { KindsShot } from './season';

/** The part of the map in view: its window in squares (clipped to the map), the pixels a square takes, and the zoom (1: the map fits). */
export interface View { x: number; y: number; w: number; h: number; s: number; zoom: number }

/** The picture of the map `MapView.picture` composed: its pixels (RGBA, rows from the top) and the box of the
 * canvas it covers (css px: x, y, w, h). */
export interface MapPicture { w: number; h: number; data: Uint8Array; box: [number, number, number, number] }

/** The plant cover, which the plates draw in their passes: it prepares the marks of a plate before its draw (`prepare`: where the map's corner is at (`ox`, `oy`)
 * css px, a square takes `s` css px, a css px `d` px of the target and `seen` px of the screen, the view is `W` x `H` css px, of which only the part `clip` of the
 * target is drawn, at `moment` (which gives the time its fire stands at), adding to `waiting` the programs it goes without) with the blocks of the trees' tiles it reads that are not decided (`decidingOf`, then
 * `decideSome` a batch's cells at a time), draws the marks (`drawDecided`), and gives what the ground draws of it (`under`, its bindings, a square taking `s` css px and a css px `seen` px of the screen). */
export interface GpuLayer {
  prepare(gpu: HeldGpu, v: CoverView, waiting: string[]): CoverDraw | null;
  decidingOf(gpu: HeldGpu, todo: Decide[]): Deciding;
  decideSome(gpu: HeldGpu, d: Deciding, limit: number): number;
  drawDecided(p: Pass, d: CoverDraw): void;
  /** The tiles of the trees a plate over the squares `rect`, its texel `mpp` m, of `rec`, reads. */
  treesRead(g: Grid, rect: Squares, mpp: number, rec: CoverRecord): TileAt[];
  /** The trees' tiles. */
  readonly tiles: TreeTiles;
  under(rec: CoverRecord): Draw['binds'];
  /** The latest generation of the cover on the card, made where a month was published since (a version begins on it); its number. */
  adopt(gpu: Gpu): number;
  /** Whether the generation `from` can be patched with the latest publish (the same kinds on the same map). */
  patchable(from: number): boolean;
  /** A generation made from `from` with the squares `squares` as the latest publish has them (a version of places); its number. */
  patch(gpu: Gpu, from: number, squares: Uint32Array): number;
  /** Give up the generations of the cover but those numbered in `keep`. */
  release(gpu: Gpu, keep: number[]): void;
  /** What a plate of generation `gen` reads of the cover (taken once when the plate begins; null: the generation is not alive). */
  record(gen: number, s: number, seen: number): CoverRecord | null;
  /** The cover of the latest frame (none: no cover is drawn), and the clock's frame (`between.frames`) it was published for. */
  cover(): Kinds | null;
  coverFrame(): number;
  /** What the season reads of the kinds generation `gen` was made of (season.ts; null: the generation is not alive or holds no cover). */
  shot(gen: number): KindsShot | null;
  /** The period, ms, at which what the layer draws moves in real time (none: it holds still): the map is drawn anew at it (`betweenSoon`). */
  moving?(): number | null;
}

/** A window of the ground (`Map.groundWindow`): the rect it holds (m), its texels a side and the texture of them, row by row
 * from the north-west: red and green the height as a 16-bit number (1/16 m over -256 m), blue the depth of the liquid standing over
 * the ground as a square root of its share of 64 m (shaders/shore.wgsl). */
export interface GroundWindow { rect: [number, number, number, number]; n: number; texture: Texture; ground: string; at: number }

/** A rectangle of the target, px: x0, y0, x1, y1. */
export type Rect = [number, number, number, number];
