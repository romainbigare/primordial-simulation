// The state of a flood's course at the clock's moment, as the moving flood's program reads it (shaders/lib/course.wgsl):
// the two frames the clock stands between (flood-course.ts) blended as numbers over a box of the terrain's samples, and
// of each sample the level the water's surface stands at there. The program sets that level, through the samples' centres
// as a B-spline, against the map's fine ground at each pixel, so the waterline is worked out from the blended numbers.
//
// The level of a sample (`dryLevels`):
//  - wet (the course holds liquid over it): its ground plus the depth;
//  - open liquid (a sea, a lake, a river the map draws itself; the course's depth there is 0 by its contract): the map's own
//    surface there, so the flood meets that water with no gap;
//  - dry: no higher than its own ground less `DRY_SINK_M` (no water stands at its centre), and no higher than the mean level
//    of the wet and open samples beside it: a dry sample uphill of the water keeps the water's level flat to it (the fine
//    ground cuts the water's edge, never a slope of the level up the hill), and one downhill of a front pulls the level down
//    to its ground, so the water ends between the two centres and never runs ahead of the front.
// The box reaches `BOX_MARGIN` samples past the frames' box: its edge samples are dry and stand far from any wet one, so no
// edge of the box shows.
import type { CourseFrame } from './flood-course';
import type { GroundTiles } from './ground';
import { half, type CoverField } from './canopy';
import { canopyAt } from './paint';

/** The box reaches this many samples past the frames' box on each side: two, the reach of a B-spline's taps and one more. */
const BOX_MARGIN = 2;
/** A sample holds the course's liquid from this depth on, m: less is a wet film on the ground (draw.wgsl `FILM_M`). */
const WET_M = 0.05;
/** A dry sample's level stands this far under its ground, m: the fine ground about its centre (the tiles' spline, a little
 * off the coarse tile's) never lies under it, so no water shows there. */
const DRY_SINK_M = 0.5;
/** The age a sample holds before the liquid came, and its most, s (a half float's range). */
const AGE_MOST_S = 6e4;
/** Numbers a sample holds in the program's first texture (level, depth, velocity east and south). */
export const STATE_NUMBERS = 4;
/** Numbers a sample holds in its second (the time since the liquid came, and the trees' canopy over it: `canopyOf`). */
export const MORE_NUMBERS = 4;
/** Numbers of the canopy over a sample (`canopyOf`): the share of the ground the crowns close first. */
export const CANOPY_NUMBERS = 3;
/** Of a sample of open liquid, the depth the first texture holds (lib/course.wgsl reads any below 0 as open). */
const OPEN_DEPTH = -1;

/** Bytes a sample of the flood the core left takes (wasm/src/frames.rs `flood`, its first list): the sample (u32), the depth
 * that stands over its ground, the deepest it stood and its wrack (f32). */
const FLOOD_SAMPLE_BYTES = 16;

/** A sample of the flood the core left: its place among the terrain's samples, the depth its liquid stands over its
 * ground (m: as its course ended, falling as the sheet drains), the deepest it stood there (m: its mark) and the dead
 * plants laid there (kg/m²). */
export interface FloodSample { k: number; stands: number; deepest: number; wrack: number }

/** The samples of the flood the core left, `b` (wasm/src/frames.rs `flood`, its first list). */
export function floodSamples(b: Uint8Array): FloodSample[] {
  if (b.byteLength < 4) return [];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: FloodSample[] = [];
  for (let i = 0, at = 4, n = v.getUint32(0, true); i < n && at + FLOOD_SAMPLE_BYTES <= b.byteLength; i++, at += FLOOD_SAMPLE_BYTES) {
    out.push({ k: v.getUint32(at, true), stands: v.getFloat32(at + 4, true), deepest: v.getFloat32(at + 8, true), wrack: v.getFloat32(at + 12, true) });
  }
  return out;
}

/** Bytes a swollen channel takes (wasm/src/frames.rs `flood`, its second list; wasm/src/course.rs `course_advance`, its
 * last): the sample (u32), its width and depth (f32). */
const SWOLLEN_BYTES = 12;

/** A channel a flood swells: its terrain sample and its width, m (`flow::swollen`). */
export interface Swollen { k: number; width: number }

/** Of a list of swollen channels at byte `at` of `v` (its count, u32, then `SWOLLEN_BYTES` a channel), each channel. */
export function swollenAt(v: DataView, at: number): Swollen[] {
  if (at + 4 > v.byteLength) return [];
  const out: Swollen[] = [];
  for (let i = 0, n = v.getUint32(at, true), p = at + 4; i < n && p + SWOLLEN_BYTES <= v.byteLength; i++, p += SWOLLEN_BYTES) {
    out.push({ k: v.getUint32(p, true), width: v.getFloat32(p + 4, true) });
  }
  return out;
}

/** The bytes the list of swollen channels at byte `at` of `v` takes (`swollenAt`). */
export const swollenBytes = (v: DataView, at: number): number => (at + 4 > v.byteLength ? 0 : 4 + SWOLLEN_BYTES * v.getUint32(at, true));

/** Of a list of samples at byte `at` of `v` (its count, u32, then each, u32), each. */
export function samplesAt(v: DataView, at: number): number[] {
  if (at + 4 > v.byteLength) return [];
  const n = Math.min(v.getUint32(at, true), Math.floor((v.byteLength - at - 4) / 4));
  return Array.from({ length: n }, (_, i) => v.getUint32(at + 4 + 4 * i, true));
}

/** The channels the floods the core laid swell, `b` (wasm/src/frames.rs `flood`, its second list). */
export function floodSwollen(b: Uint8Array): Swollen[] {
  if (b.byteLength < 4) return [];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return swollenAt(v, 4 + FLOOD_SAMPLE_BYTES * v.getUint32(0, true));
}
/** Bytes a sample of the silt carried out takes (wasm/src/frames.rs `flood`, its third list; wasm/src/course.rs
 * `course_advance`, its last): the sample (u32), the liquid the backwash brought there (f32, m³). */
const SILT_BYTES = 8;

/** The samples of the open liquid the floods' backwash ran into, `b` (wasm/src/frames.rs `flood`, its third list): where
 * the silt they carried out is. */
export function floodSilt(b: Uint8Array): number[] {
  if (b.byteLength < 4) return [];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 4 + FLOOD_SAMPLE_BYTES * v.getUint32(0, true);
  if (at + 4 > b.byteLength) return [];
  at += 4 + SWOLLEN_BYTES * v.getUint32(at, true);
  return siltAt(v, at);
}

/** The bytes the list of the silt carried out at byte `at` of `v` takes (`siltAt`). */
export const siltBytes = (v: DataView, at: number): number => (at + 4 > v.byteLength ? 0 : 4 + SILT_BYTES * v.getUint32(at, true));

/** Of a list of the silt carried out at byte `at` of `v` (its count, u32, then `SILT_BYTES` a sample), the samples the
 * backwash brought liquid to. */
export function siltAt(v: DataView, at: number): number[] {
  if (at + 4 > v.byteLength) return [];
  const out: number[] = [];
  for (let i = 0, n = v.getUint32(at, true), p = at + 4; i < n && p + SILT_BYTES <= v.byteLength; i++, p += SILT_BYTES) {
    if (v.getFloat32(p + 4, true) > 0) out.push(v.getUint32(p, true));
  }
  return out;
}

/** The water the floods left standing (`flood`) and the silt their backwash carried out into the open liquid (`silt`,
 * `floodSilt`) as a still frame over the box of the samples they lie on, on a map `across` samples wide: of each its
 * depth, no current, and come long ago (arrival −∞), with the silt, as a course's last frame holds them, so the live
 * layer draws them by the same path; null where neither is. */
export function standingOf(flood: FloodSample[], silt: number[], across: number): CourseFrame | null {
  const wet = flood.filter(f => f.stands > 0), ks = [...wet.map(f => f.k), ...silt];
  if (!ks.length) return null;
  const xs = ks.map(k => k % across), ys = ks.map(k => Math.floor(k / across));
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1;
  const data = new Float32Array(4 * w * h);
  for (let i = 0; i < w * h; i++) data[4 * i + 3] = -Infinity;
  wet.forEach((f, i) => { data[4 * ((ys[i] - y0) * w + xs[i] - x0)] = f.stands; });
  return { first: [x0, y0], w, h, time: 0, over: true, data, force: new Float32Array(4 * w * h), silt, swollen: [], marked: [] };
}

/** A box of samples: its first column and row, its width and height. */
export type SampleBox = [number, number, number, number];

/** The ground under a box of samples: of each, the coarse tile's height at its centre (lib/rock_flows.wgsl `coarse_height`, the
 * ground a flood's level stands on) and the surface of the open liquid over it (NaN: none), m. */
export interface BoxGround { box: SampleBox; h: Float32Array; open: Float32Array; whole: boolean }

/** The box the program draws for frame `to`: its box and the samples of its silt, grown by `BOX_MARGIN`, held to the
 * `across` × `down` samples. */
export function drawnBox(to: CourseFrame, across: number, down: number): SampleBox {
  const xs = [to.first[0], to.first[0] + to.w - 1, ...to.silt.map(k => k % across)], ys = [to.first[1], to.first[1] + to.h - 1, ...to.silt.map(k => Math.floor(k / across))];
  const x0 = Math.max(Math.min(...xs) - BOX_MARGIN, 0), y0 = Math.max(Math.min(...ys) - BOX_MARGIN, 0);
  return [x0, y0, Math.min(Math.max(...xs) + 1 + BOX_MARGIN, across) - x0, Math.min(Math.max(...ys) + 1 + BOX_MARGIN, down) - y0];
}

/** The ground of box `box` of samples `side` m apart from `tiles` (`GroundTiles.coarseAt`); `whole` false where a tile had
 * not come (it is read again). */
export function groundOf(tiles: GroundTiles, box: SampleBox, side: number): BoxGround {
  const [x0, y0, w, h] = box, out: BoxGround = { box, h: new Float32Array(w * h), open: new Float32Array(w * h), whole: true };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, lie = tiles.coarseAt((x0 + x + 0.5) * side, (y0 + y + 0.5) * side);
    if (!lie) out.whole = false;
    out.h[i] = lie?.h ?? 0;
    out.open[i] = lie && lie.liquid > WET_M ? lie.h + lie.liquid : NaN;
  }
  return out;
}

/** The trees' canopy over each sample of box `box` (samples `side` m apart) by the cover's field `field` of squares
 * `squareM` m wide (paint.ts `canopyAt`, `CANOPY_NUMBERS` a sample: the share of the ground the crowns close, their height
 * and their marks' width, m); none without a field. */
export function canopyOf(field: CoverField | null, squareM: number, box: SampleBox, side: number): Float32Array {
  const [x0, y0, w, h] = box, out = new Float32Array(CANOPY_NUMBERS * w * h);
  if (!field) return out;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    out.set(canopyAt(field.data, field.w, field.h, ((x0 + x + 0.5) * side) / squareM, ((y0 + y + 0.5) * side) / squareM), CANOPY_NUMBERS * (y * w + x));
  }
  return out;
}

/** The numbers of sample (x, y) of the box (its first column `x0`, row `y0`) in frame `f`: depth, velocity east and south,
 * arrival (s; NaN: not yet); all 0 and NaN where `f`'s box does not hold it. */
function sampleOf(f: CourseFrame, x: number, y: number): [number, number, number, number] {
  const fx = x - f.first[0], fy = y - f.first[1];
  if (fx < 0 || fy < 0 || fx >= f.w || fy >= f.h) return [0, 0, 0, NaN];
  const j = 4 * (fy * f.w + fx);
  return [f.data[j], f.data[j + 1], f.data[j + 2], f.data[j + 3]];
}

/** The state `share` of the way from frame `from` to frame `to` at course time `time` (s) over the ground `g` and under the
 * trees' canopy `canopy` (`canopyOf`), on a map `across` samples wide: the program's three textures' data, `state`
 * (`STATE_NUMBERS` a sample: level, depth (`OPEN_DEPTH` over open liquid, 0 dry), velocity east and south), `more`
 * (`MORE_NUMBERS` half floats a sample: s since the liquid came, 0 where it has not, then the canopy) and `silt` (a half
 * float a sample: 1 where the backwash has run into it by `to`, else 0), filled in place. The depth blends as a number; the current of a
 * sample wet in one frame alone is that frame's whole, so a current that comes does not slow to none on the way in. */
export function stateOf(from: CourseFrame, to: CourseFrame, share: number, time: number, g: BoxGround, canopy: Float32Array, across: number, state: Float32Array, more: Uint16Array, silt: Uint16Array): void {
  const [x0, y0, w, h] = g.box;
  silt.fill(0);
  for (const k of to.silt) {
    const x = (k % across) - x0, y = Math.floor(k / across) - y0;
    if (x >= 0 && y >= 0 && x < w && y < h) silt[y * w + x] = half(1);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = sampleOf(from, x0 + x, y0 + y), b = sampleOf(to, x0 + x, y0 + y);
    const depth = a[0] + share * (b[0] - a[0]), wetA = a[0] > 0, wetB = b[0] > 0, k = STATE_NUMBERS * i;
    for (let c = 1; c < 3; c++) state[k + c] = wetA && wetB ? a[c] + share * (b[c] - a[c]) : wetB ? b[c] : a[c];
    const came = Number.isNaN(b[3]) ? a[3] : b[3];
    more[MORE_NUMBERS * i] = half(Number.isNaN(came) ? 0 : Math.min(Math.max(time - came, 0), AGE_MOST_S));
    for (let c = 0; c < CANOPY_NUMBERS; c++) more[MORE_NUMBERS * i + 1 + c] = half(canopy[CANOPY_NUMBERS * i + c]);
    const wet = depth > WET_M, open = !wet && Number.isFinite(g.open[i]);
    state[k + 1] = wet ? depth : open ? OPEN_DEPTH : 0;
    state[k] = wet ? g.h[i] + depth : open ? g.open[i] : NaN;
  }
  dryLevels(state, g, w, h);
}

/** The level of each dry sample of `state` (NaN there till now), from its ground and the wet and open samples beside it (the
 * rule at the head of this file). */
function dryLevels(state: Float32Array, g: BoxGround, w: number, h: number): void {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = STATE_NUMBERS * (y * w + x);
    if (!Number.isNaN(state[k])) continue;
    let sum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || state[STATE_NUMBERS * (ny * w + nx) + 1] === 0) continue;
      sum += state[STATE_NUMBERS * (ny * w + nx)]; n++;
    }
    state[k] = Math.min(g.h[y * w + x] - DRY_SINK_M, n ? sum / n : Infinity);
  }
}
