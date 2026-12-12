// What an animals' draw reads of the map (members.wgsl, lib/herd_marks.wgsl), from plain data: the live frame, the map's description and the
// ground's bindings. The bodies of the live map (sprite-layer.ts) and the picture tool's bench (web/look/bench/) both work them out here, so a body
// is drawn the same wherever its keys come from.
import type { Draw, Texture } from './gpu';
import type { LiveFrame } from './live-pass';
import { BIND } from './layout';

/** Where an animals' draw lies on the screen: its rectangle of the target (device px), the squares in view (west, east, north, south), and the animals' textures. */
export interface HerdView { x0: number; y0: number; x1: number; y1: number; span: number[]; detail: Texture; animals: Texture; cells: Texture }

/** What the animals' draw reads of the map: its squares across and down and a square's metres. */
export interface HerdMap { w: number; h: number; cell_m: number }

/** The four-wide members of the animals' uniforms (lib/herd_marks.wgsl `Herds`). */
const HEAD_VEC4S = 1;

/** The part of the view the map takes in frame `f` of map `m` (device px, `x0`..`x1`, `y0`..`y1`), and the squares the view covers; none where the map is not in
 * view. With `within` (device px: x0, y0, x1, y1), the part of the view inside it alone. */
export function herdView(f: LiveFrame, m: HerdMap, detail: Texture, animals: Texture, cells: Texture, within?: number[]): HerdView | null {
  const { ox, oy, s, d, w: W, h: H } = f;
  const x0 = Math.max(Math.floor(Math.max(ox, 0) * d), within?.[0] ?? 0), y0 = Math.max(Math.floor(Math.max(oy, 0) * d), within?.[1] ?? 0);
  const x1 = Math.min(Math.ceil(Math.min(ox + m.w * s, W) * d), within?.[2] ?? Infinity), y1 = Math.min(Math.ceil(Math.min(oy + m.h * s, H) * d), within?.[3] ?? Infinity);
  if (x1 <= x0 || y1 <= y0) return null;
  const span = [x0, x1, y0, y1].map((v, i) => Math.floor((v / d - (i < 2 ? ox : oy)) / s - (i % 2 ? 1e-9 : 0)));
  return { x0, y0, x1, y1, span, detail, animals, cells };
}

/** The animals' uniforms (lib/herd_marks.wgsl `Herds`), written in place: the same block is made once and written again at each frame. */
export class HerdBlock {
  readonly buffer = new ArrayBuffer(HEAD_VEC4S * 16);
  private readonly f = new Float32Array(this.buffer);

  /** Write the block for animals whose sprites are `animals` (one texel: none loaded), on a map whose tiles' slope is read `slope` times as steep, the animals
   * covering the map as much as `alpha`. */
  write(animals: Texture, slope: number, alpha: number): ArrayBuffer {
    const f = this.f;
    f[0] = slope; f[1] = alpha; f[2] = animals.w > 1 ? 1 : 0;
    return this.buffer;
  }
}

/** Fill `draw` (made once) with the draw of `count` bodies (the rows of the row table `keys`) over view `v`: its rectangle of the target and its
 * bindings, the ground's (`laws`), the view block and the trees' (`shared`: `LiveFrame.binds`), the animals' block `herds` and their textures. */
export function herdDraw(draw: Draw, v: HerdView, laws: Draw['binds'], shared: Draw['binds'], herds: ArrayBuffer, keys: Texture, count: number): void {
  const rect = draw.rect;
  rect[0] = v.x0; rect[1] = v.y0; rect[2] = v.x1 - v.x0; rect[3] = v.y1 - v.y0;
  draw.instances = count;
  Object.assign(draw.binds, laws, shared);
  draw.binds[BIND.herds] = herds;
  draw.binds[BIND.detailTex] = v.detail;
  draw.binds[BIND.detailSampler] = 'tile';
  draw.binds[BIND.animalsTex] = v.animals;
  draw.binds[BIND.animalLookup] = v.cells;
  draw.binds[BIND.keys] = keys;
}
