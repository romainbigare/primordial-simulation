// Where an animals' draw lies on a map, and what it binds (members.wgsl, lib/herd_marks.wgsl), from plain data: the live frame, the
// map's description and the ground's bindings. The animals of the live map (creatures.ts) and the picture tool's bench (web/look/bench/)
// both work them out here, so a body is drawn the same wherever its keys come from.
import { Moment } from './between';
import { Draw, Texture, Uniforms } from './gpu';
import type { LiveFrame } from './live-pass';
import { SITES_SIDE } from './herds';
import { BIND } from './layout';
import { ANIMAL_CELLS } from './animal-cells';

/** Where an animals' draw lies on the map (`herdView`): its rectangle of the target (device px), the metres a pixel of the target
 * takes and the pixels of the screen to a css pixel, the draw's corner as a site cell and the metres into it, the squares in view
 * (west, east, north, south) and the moment. */
export interface HerdView { x0: number; y0: number; x1: number; y1: number; mpp: number; seen: number; whole: number[]; into: number[]; span: number[]; moment: Moment; detail: Texture; animals: Texture }

/** What the animals' draw reads of the map: its squares across and down and a square's metres. */
export interface HerdMap { w: number; h: number; cell_m: number }

/** The four-wide members of the animals' uniforms (lib/herd_marks.wgsl `Herds`). */
const HEAD_VEC4S = 4;

/** Where the draw lies on the map for the frame `f` of map `m`: the part of the view the map takes (device px, `x0`..`x1`, `y0`..`y1`), the
 * metres a pixel of the target and of the screen take, the draw's corner as a site cell and the metres into it (in double
 * precision, so the GPU's single precision only counts metres inside a site cell), the squares the view covers, and the
 * moment; none where the map is not in view. With `within` (device px: x0, y0, x1, y1), the part of the view inside it alone. */
export function herdView(f: LiveFrame, m: HerdMap, moment: Moment, detail: Texture, animals: Texture, within?: number[]): HerdView | null {
  const { ox, oy, s, d, w: W, h: H } = f, mpp = m.cell_m / s;
  const x0 = Math.max(Math.floor(Math.max(ox, 0) * d), within?.[0] ?? 0), y0 = Math.max(Math.floor(Math.max(oy, 0) * d), within?.[1] ?? 0);
  const x1 = Math.min(Math.ceil(Math.min(ox + m.w * s, W) * d), within?.[2] ?? Infinity), y1 = Math.min(Math.ceil(Math.min(oy + m.h * s, H) * d), within?.[3] ?? Infinity);
  if (x1 <= x0 || y1 <= y0) return null;
  const span = [x0, x1, y0, y1].map((v, i) => Math.floor(((v / d - (i < 2 ? ox : oy)) * mpp) / m.cell_m - (i % 2 ? 1e-9 : 0)));
  const site = m.cell_m / SITES_SIDE, at = [(x0 / d - ox) * mpp, (y0 / d - oy) * mpp], whole = at.map(v => Math.floor(v / site));
  return { x0, y0, x1, y1, mpp, seen: d, whole, into: at.map((v, i) => v - whole[i] * site), span, moment, detail, animals };
}

/** The animals' uniforms (lib/herd_marks.wgsl `Herds`) for view `v` of map `m` whose tiles' slope is read `slope` times as steep, the keys played
 * at `keyS` s from their epoch, the animals covering the map as much as `alpha`. */
export function herdUniforms(v: HerdView, m: HerdMap, slope: number, keyS = 0, alpha = 1): Uniforms {
  return new Uniforms(HEAD_VEC4S).vec4(v.into[0], v.into[1], v.mpp / v.seen, v.mpp / v.seen).ivec4(v.whole[0], v.whole[1], m.w, m.h)
    .vec4(m.cell_m, SITES_SIDE, slope, alpha).vec4(v.moment.share, keyS, v.moment.realS, v.animals.w > 1 ? 1 : 0);
}

/** The draw of `count` bodies (the rows of the key texture `keys`) over view `v`: its rectangle of the target and its bindings, the ground's
 * (`laws`), the trees' (`depth`), the animals' uniforms `herds` and their textures. */
export function herdDraw(f: LiveFrame, v: HerdView, laws: Draw['binds'], herds: Uniforms, keys: Texture, count: number): Draw {
  return {
    rect: [v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0], instances: count,
    binds: { ...laws, ...f.depth, [BIND.herds]: herds.buffer, [BIND.detailTex]: v.detail, [BIND.detailSampler]: 'tile', [BIND.animalsTex]: v.animals, [BIND.animalCells]: ANIMAL_CELLS, [BIND.keys]: keys },
  };
}
