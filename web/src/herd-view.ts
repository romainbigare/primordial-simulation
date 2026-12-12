// Where an animals' draw lies on a map, and what it binds (members.wgsl, lib/herd_marks.wgsl), from plain data: the live frame, the
// map's description and the ground's bindings. The bodies of the live map (sprite-layer.ts) and the picture tool's bench (web/look/bench/)
// both work them out here, so a body is drawn the same wherever its keys come from.
import { Moment } from './between';
import type { Draw, Texture } from './gpu';
import type { LiveFrame } from './live-pass';
import { SITES_SIDE } from './herds';
import { BIND } from './layout';

/** Where an animals' draw lies on the map (`herdView`): its rectangle of the target (device px), the metres a pixel of the target
 * takes and the pixels of the screen to a css pixel, the draw's corner as a site cell and the metres into it, the squares in view
 * (west, east, north, south) and the moment. */
export interface HerdView { x0: number; y0: number; x1: number; y1: number; mpp: number; seen: number; whole: number[]; into: number[]; span: number[]; moment: Moment; detail: Texture; animals: Texture; cells: Texture }

/** What the animals' draw reads of the map: its squares across and down and a square's metres. */
export interface HerdMap { w: number; h: number; cell_m: number }

/** The four-wide members of the animals' uniforms (lib/herd_marks.wgsl `Herds`). */
const HEAD_VEC4S = 4;

/** Where the draw lies on the map for the frame `f` of map `m`: the part of the view the map takes (device px, `x0`..`x1`, `y0`..`y1`), the
 * metres a pixel of the target and of the screen take, the draw's corner as a site cell and the metres into it (in double
 * precision, so the GPU's single precision only counts metres inside a site cell), the squares the view covers, and the
 * moment; none where the map is not in view. With `within` (device px: x0, y0, x1, y1), the part of the view inside it alone. */
export function herdView(f: LiveFrame, m: HerdMap, moment: Moment, detail: Texture, animals: Texture, cells: Texture, within?: number[]): HerdView | null {
  const { ox, oy, s, d, w: W, h: H } = f, mpp = m.cell_m / s;
  const x0 = Math.max(Math.floor(Math.max(ox, 0) * d), within?.[0] ?? 0), y0 = Math.max(Math.floor(Math.max(oy, 0) * d), within?.[1] ?? 0);
  const x1 = Math.min(Math.ceil(Math.min(ox + m.w * s, W) * d), within?.[2] ?? Infinity), y1 = Math.min(Math.ceil(Math.min(oy + m.h * s, H) * d), within?.[3] ?? Infinity);
  if (x1 <= x0 || y1 <= y0) return null;
  const span = [x0, x1, y0, y1].map((v, i) => Math.floor(((v / d - (i < 2 ? ox : oy)) * mpp) / m.cell_m - (i % 2 ? 1e-9 : 0)));
  const site = m.cell_m / SITES_SIDE, at = [(x0 / d - ox) * mpp, (y0 / d - oy) * mpp], whole = at.map(v => Math.floor(v / site));
  return { x0, y0, x1, y1, mpp, seen: d, whole, into: at.map((v, i) => v - whole[i] * site), span, moment, detail, animals, cells };
}

/** The animals' uniforms (lib/herd_marks.wgsl `Herds`), written in place: the same block is made once and written again at each frame. */
export class HerdBlock {
  readonly buffer = new ArrayBuffer(HEAD_VEC4S * 16);
  private readonly f = new Float32Array(this.buffer);
  private readonly i = new Int32Array(this.buffer);

  /** Write the block for view `v` of map `m` whose tiles' slope is read `slope` times as steep, at the real time `nowS` (wrapped s), the
   * animals covering the map as much as `alpha`. */
  write(v: HerdView, m: HerdMap, slope: number, nowS: number, alpha: number): ArrayBuffer {
    const { f, i } = this;
    f[0] = v.into[0]; f[1] = v.into[1]; f[2] = f[3] = v.mpp / v.seen;
    i[4] = v.whole[0]; i[5] = v.whole[1]; i[6] = m.w; i[7] = m.h;
    f[8] = m.cell_m; f[9] = SITES_SIDE; f[10] = slope; f[11] = alpha;
    f[12] = nowS; f[13] = v.animals.w > 1 ? 1 : 0; f[14] = f[15] = 0;
    return this.buffer;
  }
}

/** Fill `draw` (made once) with the draw of `count` bodies (the rows of the row table `keys`) over view `v`: its rectangle of the target and its
 * bindings, the ground's (`laws`), the trees' (`depth`), the animals' block `herds` and their textures. */
export function herdDraw(draw: Draw, v: HerdView, laws: Draw['binds'], depth: Draw['binds'], herds: ArrayBuffer, keys: Texture, count: number): void {
  const rect = draw.rect;
  rect[0] = v.x0; rect[1] = v.y0; rect[2] = v.x1 - v.x0; rect[3] = v.y1 - v.y0;
  draw.instances = count;
  Object.assign(draw.binds, laws, depth);
  draw.binds[BIND.herds] = herds;
  draw.binds[BIND.detailTex] = v.detail;
  draw.binds[BIND.detailSampler] = 'tile';
  draw.binds[BIND.animalsTex] = v.animals;
  draw.binds[BIND.animalLookup] = v.cells;
  draw.binds[BIND.keys] = keys;
}
