// The marks of the small god tools (Stomp's print, Flick's scrape and the heap it throws) as the page holds them: the core's list of marks, which the
// world frame hands out (`Mark`: where, how it lies, how big, how deep, how worn, a seed). They are drawn into the slow layer by the ground's program
// and the cover's (lib/blows.wgsl): a print is a pressed hollow with its rim, a scrape a torn furrow with its banks, a heap a mound of torn soil, and no
// plant stands where one tears the ground. Nothing here is drawn or timed by the page: the book only says, for the rectangle of a plate, which marks reach
// it and how worn each is, as the uniforms of the draw (`binds`, like the trails' book, trail-book.ts), and, when a mark is new, gone or older, which
// squares' plates are drawn again (`changed`): a mark redraws only the plates it touches.
import { BIND, BLOW_SEGS, MARK, MARK_PRINT, MARK_SCRAPE, MARK_WORDS } from './layout';
import { type Draw, Uniforms } from './gpu';
import { ORIGIN_STEP_M } from './field-window';
import type { Squares } from './plate-grid';
import type { BlowAsk } from './blow-types';
import { trace } from './trace';

/** One mark of the core: its middle (squares from the map's corner), the turn of its long axis (radians from east towards south), its length and width, m,
 * its kind, how deep it is pressed or heaped, m, its age (0 fresh .. 1 worn away) and its seed. */
export interface Blow { at: [number, number]; turn: number; lengthM: number; widthM: number; kind: number; depthM: number; age: number; seed: number }

/** The marks of the core's list `bytes` (wasm/src/frames.rs `marks`: `MARK_WORDS` words of 32 bits a record, each word at its place in `MARK`). */
export function readMarks(bytes: Uint8Array): Blow[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength - (bytes.byteLength % (4 * MARK_WORDS))), marks: Blow[] = [];
  for (let at = 0; at < view.byteLength; at += 4 * MARK_WORDS) {
    const f = (word: number): number => view.getFloat32(at + 4 * word, true), u = (word: number): number => view.getUint32(at + 4 * word, true);
    marks.push({ at: [f(MARK.x), f(MARK.y)], turn: f(MARK.turn), lengthM: f(MARK.lengthM), widthM: f(MARK.widthM), kind: u(MARK.kind), depthM: f(MARK.depthM), age: f(MARK.age), seed: u(MARK.seed) });
  }
  return marks;
}

/** The vec4s a mark takes in the uniforms (its middle's whole and rest; its turn, age, length and width; its depth, kind, seed and reach). */
const BLOW_VEC4S = 3;
/** The seed is sent as a float, so only its low bits (a float holds 24 bits exactly). */
const SEED_MOD = 65536;
/** The marks' rim, banks and berm reach this many depths beyond the shape's half diagonal, and this share of its width (lib/blows.wgsl). */
const REACH_DEPTHS = 4, REACH_WIDTH = 0.2;

/** How far from its middle a mark changes the ground, m: its half diagonal, and its rim, banks and berm. */
export const reachM = (b: Blow): number => 0.5 * Math.hypot(b.lengthM, b.widthM) + REACH_DEPTHS * b.depthM + REACH_WIDTH * b.widthM;

/** The squares a mark's work covers (west, north, east, south, from 0), given the square's side, m. */
function blowSquares(b: Blow, cellM: number): Squares {
  const reach = reachM(b) / cellM;
  return [Math.floor(b.at[0] - reach), Math.floor(b.at[1] - reach), Math.floor(b.at[0] + reach) + 1, Math.floor(b.at[1] + reach) + 1];
}

/** The same mark, whatever its age: where it was laid and by which seed. */
const blowKey = (b: Blow): string => `${b.seed}:${b.at[0].toFixed(4)}:${b.at[1].toFixed(4)}`;

export class BlowBook {
  /** The marks a blow named at its moment, which the core has not yet laid (by stroke): the page names the effect, the core confirms it, and the core's mark takes the
   * place of the named one when it comes (the same kind and seed); an undone stroke's is dropped. */
  private named = new Map<number, Blow>();
  /** The marks of the world frame now and of the frame before it, and the side of a square, m. */
  private now: Blow[] = [];
  private before: Blow[] = [];
  private cellM = 0;
  /** What the draws read changed since: counts up with every set of marks that differs from the last. */
  private version = 0;
  /** The number of the set of marks now: a plate begun at this stamp or later holds every mark named by then (mark-seen.ts). */
  get stamp(): number { return this.version; }
  /** Called with the box of squares (west, north, east, south, from 0) whose marks changed: the plates under them are drawn again. */
  changed: (squares: Squares) => void = () => {};

  /** The blow of stroke `stroke` (`ask`, its middle in squares) is named at its moment: its mark shows fresh at once, and the plates under it are drawn again. */
  name(stroke: number, ask: BlowAsk, cellM: number): void {
    const b: Blow = { at: ask.at, turn: ask.turn, lengthM: ask.lengthM, widthM: ask.widthM, kind: ask.kind === 'stomp' ? MARK_PRINT : MARK_SCRAPE, depthM: ask.depthM, age: 0, seed: ask.seed };
    this.named.set(stroke, b);
    this.now = [...this.now, b];
    this.cellM = cellM;
    this.version++;
    this.changed(blowSquares(b, cellM));
    trace('mark', { tool: ask.kind, at: b.at, reachSq: reachM(b) / cellM, stamp: this.version, atMs: performance.now() });
  }

  /** The blow of stroke `stroke` was undone: its named mark goes (the core's goes with the next frame). */
  undo(stroke: number): void {
    const b = this.named.get(stroke);
    if (!b) return;
    this.named.delete(stroke);
    this.now = this.now.filter(x => x !== b);
    this.version++;
    this.changed(blowSquares(b, this.cellM));
  }

  /** Every named mark goes (a new world). */
  clear(): void { this.named.clear(); }

  /** The marks of the frame that came (the core's list, aged by the month; with the marks named and not yet laid): the plates they touch are drawn again where a mark is new, gone or older. */
  set(laid: Blow[], cellM: number): void {
    for (const [stroke, n] of this.named) if (laid.some(b => b.kind === n.kind && b.seed === n.seed)) this.named.delete(stroke);
    const marks = [...laid, ...this.named.values()];
    const was = new Map(this.now.map(b => [blowKey(b), b]));
    const is = new Map(marks.map(b => [blowKey(b), b]));
    let touched: Squares | null = null;
    const touch = (b: Blow): void => {
      const s = blowSquares(b, cellM);
      touched = touched ? [Math.min(touched[0], s[0]), Math.min(touched[1], s[1]), Math.max(touched[2], s[2]), Math.max(touched[3], s[3])] : s;
    };
    for (const [k, b] of is) if (was.get(k)?.age !== b.age || !was.has(k)) touch(b);
    for (const [k, b] of was) if (!is.has(k)) touch(b);
    this.before = this.now;
    this.now = marks;
    this.cellM = cellM;
    if (!touched) return;
    this.version++;
    this.changed(touched);
  }

  /** What the marks' draws read changed since this was last asked (for the marks' decisions to be made again): the marks' version and the share between frames. */
  contents(share: number): string { return `${this.version}:${share.toFixed(2)}`; }

  /** The bindings of the marks (lib/blows.wgsl): the uniforms' vec4s of the marks that reach the rectangle a draw covers, the count, then each mark's
   * `BLOW_VEC4S`; the rectangle is of `px` pixels (device) of the draw of `frame` (field-window.ts `frameOf`; null: none), so a plate's marks are those of its
   * own place, whatever view it is drawn for. A mark's age is the frame's before it and now's, at the share `share` between the two frames. */
  binds(frame: number[] | null, px: [number, number], share: number): Draw['binds'] {
    const u = new Uniforms(1 + BLOW_VEC4S * BLOW_SEGS);
    const marks = frame ? this.reaching([frame[0] + frame[4], frame[1] + frame[5], frame[0] + frame[4] + px[0] * frame[2], frame[1] + frame[5] + px[1] * frame[2]], share) : [];
    u.vec4(marks.length);
    for (const b of marks) {
      const x = b.at[0] * this.cellM, y = b.at[1] * this.cellM, hx = Math.floor(x / ORIGIN_STEP_M) * ORIGIN_STEP_M, hy = Math.floor(y / ORIGIN_STEP_M) * ORIGIN_STEP_M;
      u.vec4(hx, hy, x - hx, y - hy).vec4(b.turn, b.age, b.lengthM, b.widthM).vec4(b.depthM, b.kind, b.seed % SEED_MOD, reachM(b));
    }
    return { [BIND.blows]: u.buffer };
  }

  /** The marks that reach `view` (west, north, east, south, m), their ages at `share`, the nearest to its middle first, at most `BLOW_SEGS`. */
  private reaching(view: [number, number, number, number], share: number): Blow[] {
    const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2, before = new Map(this.before.map(b => [blowKey(b), b]));
    const found: { d: number; b: Blow }[] = [];
    for (const b of this.now) {
      const x = b.at[0] * this.cellM, y = b.at[1] * this.cellM, reach = reachM(b);
      if (x + reach < view[0] || x - reach > view[2] || y + reach < view[1] || y - reach > view[3]) continue;
      const was = before.get(blowKey(b));
      found.push({ d: Math.hypot(x - cx, y - cy), b: was ? { ...b, age: was.age + (b.age - was.age) * share } : b });
    }
    found.sort((a, c) => a.d - c.d);
    return found.slice(0, BLOW_SEGS).map(f => f.b);
  }
}
