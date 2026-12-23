// The marks of the small god tools (Stomp's print, Flick's scrape and the heap it throws) as the page holds them: the core's list of marks, which the
// world frame hands out (`Mark`: where, how it lies, how big, how deep, how worn, a seed), and the marks of blows named when the hand lets go, which the core has not laid yet. They are drawn into the slow layer by the ground's program
// and the cover's (lib/blows.wgsl): a print is a pressed hollow with its rim, a scrape a torn furrow with its banks, a heap a mound of torn soil, and no
// plant stands where one tears the ground. Marks are part of a version of the map (map-version.ts), like its generations: a plate reads the list of its version. A version of the whole map takes the latest list, with its ages; a
// version of places the shown version's, with the marks in its boxes taken from the latest (`marksIn`): so a mark ages with the seasons. Nothing here is drawn or timed by the page: the book keeps the latest list, gives for the rectangle of a plate
// the uniforms of the marks of a list that reach it (`binds`, like the trails' book, trail-book.ts), and says which squares' marks were added or are gone (`changed`).
import { BIND, BLOW_SEGS, MARK, MARK_PRINT, MARK_SCRAPE, MARK_WORDS } from './layout';
import { type Draw, Uniforms } from './gpu';
import { ORIGIN_STEP_M } from './field-window';
import { overlaps, type Squares } from './plate-grid';
import { PLANT_ASIDE_M, PLANT_NORTH_M } from './lattices';
import type { MarkAsk } from './blow-types';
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

/** The rectangle a mark changes the picture in, m from the map's corner: the ground within its reach (`reachM`), and about that what a plant it takes away drew from its foot (lattices.ts `PLANT_ASIDE_M`, `PLANT_NORTH_M`; a mat or splinters
 * it lays lie within the same box). A felled trunk, which alone reaches farther, is left as it lies by a mark. */
function markRect(b: Blow, cellM: number): [number, number, number, number] {
  const x = b.at[0] * cellM, y = b.at[1] * cellM, aside = reachM(b) + PLANT_ASIDE_M;
  return [x - aside, y - reachM(b) - PLANT_NORTH_M, x + aside, y + aside];
}

/** The squares a mark changes (west, north, east, south, from 0; not whole numbers), given the square's side, m. */
function blowSquares(b: Blow, cellM: number): Squares {
  return markRect(b, cellM).map(m => m / cellM) as Squares;
}

/** The marks of a version of the places `boxes`: those of the version shown (`shown`) that reach none of the boxes, and those of the latest list that reach one. */
export function marksIn(shown: readonly Blow[], latest: readonly Blow[], boxes: readonly Squares[], cellM: number): Blow[] {
  const inside = (b: Blow): boolean => boxes.some(box => overlaps(blowSquares(b, cellM), box));
  return [...shown.filter(b => !inside(b)), ...latest.filter(inside)];
}

/** The same mark, whatever its age: its kind and seed (a blow's named mark and the core's that takes its place). */
const blowKey = (b: Blow): string => `${b.kind}:${b.seed}`;

export class BlowBook {
  /** The marks named and not yet laid by the core, by stroke, each with the real time (ms) it may show from: the blow's contact. */
  private named = new Map<number, { blow: Blow; from: number }>();
  /** The seed of each stroke's blow, for its undo. */
  private readonly seeds = new Map<number, number>();
  /** The core's marks of the latest world frame, and with them the named ones. */
  private laid: Blow[] = [];
  private latest: readonly Blow[] = [];
  private cellM = 0;
  /** Told a box of squares (west, north, east, south, from 0) whose marks were added or are gone; `hand`: by what the player did (a blow, its undo), else by the world's own wear. */
  changed: (squares: Squares, hand: boolean) => void = () => {};

  /** The latest list of marks: the core's and those named. Never changed once given: a new list is a new array. */
  list(): readonly Blow[] { return this.latest; }

  /** The real time (ms) from which a version holding the marks `marks` may show: the latest contact of a named mark among them (0: at once). */
  from(marks: readonly Blow[]): number {
    let from = 0;
    for (const n of this.named.values()) if (marks.includes(n.blow)) from = Math.max(from, n.from);
    return from;
  }

  /** The blow of stroke `stroke` (`ask`, its middle in squares) is named when the hand lets go: its mark is in every version from now, which shows from the contact, `from` (real ms). */
  name(stroke: number, ask: MarkAsk, cellM: number, from: number): void {
    const blow: Blow = { at: ask.at, turn: ask.turn, lengthM: ask.lengthM, widthM: ask.widthM, kind: ask.kind === 'stomp' ? MARK_PRINT : MARK_SCRAPE, depthM: ask.depthM, age: 0, seed: ask.seed };
    this.cellM = cellM;
    this.named.set(stroke, { blow, from });
    this.seeds.set(stroke, ask.seed);
    this.take();
    this.changed(blowSquares(blow, cellM), true);
    trace('mark', { tool: ask.kind, at: blow.at, reachSq: reachM(blow) / cellM, seed: blow.seed, namedMs: performance.now(), atMs: from });
  }

  /** The blow of stroke `stroke` was undone: its marks go (its own, and the heap a scrape threw, of the seed after). */
  undo(stroke: number): void {
    const seed = this.seeds.get(stroke);
    if (seed === undefined) return;
    const its = (b: Blow): boolean => b.seed === seed || b.seed === seed + 1, gone = this.latest.filter(its);
    this.seeds.delete(stroke);
    this.named.delete(stroke);
    this.laid = this.laid.filter(b => !its(b));
    this.take();
    for (const b of gone) this.changed(blowSquares(b, this.cellM), true);
  }

  /** Every mark goes (a new world). */
  clear(): void { this.named.clear(); this.seeds.clear(); this.laid = []; this.latest = []; }

  /** The marks of the frame that came (the core's list, aged by the month). A named mark the core has laid gives way to the core's (the same kind and seed), which changes no square; squares are told only where a mark is new or gone. */
  set(laid: Blow[], cellM: number): void {
    this.cellM = cellM;
    for (const [stroke, n] of this.named) if (laid.some(b => blowKey(b) === blowKey(n.blow))) this.named.delete(stroke);
    const was = this.latest;
    this.laid = laid;
    this.take();
    const had = new Set(was.map(blowKey)), has = new Set(this.latest.map(blowKey));
    for (const b of this.latest) if (!had.has(blowKey(b))) this.changed(blowSquares(b, cellM), true);
    for (const b of was) if (!has.has(blowKey(b))) this.changed(blowSquares(b, cellM), false);
  }

  /** The bindings of the marks `marks` of a version (lib/blows.wgsl): the uniforms' vec4s of those that reach the rectangle a draw covers, the count, then each mark's
   * `BLOW_VEC4S`; the rectangle is of `px` pixels (device) of the draw of `frame` (field-window.ts `frameOf`; null: none), so a plate's marks are those of its
   * own place, whatever view it is drawn for. */
  binds(marks: readonly Blow[], frame: number[] | null, px: [number, number]): Draw['binds'] {
    const u = new Uniforms(1 + BLOW_VEC4S * BLOW_SEGS);
    const reach = frame ? this.reaching(marks, [frame[0] + frame[4], frame[1] + frame[5], frame[0] + frame[4] + px[0] * frame[2], frame[1] + frame[5] + px[1] * frame[2]]) : [];
    u.vec4(reach.length);
    for (const b of reach) {
      const x = b.at[0] * this.cellM, y = b.at[1] * this.cellM, hx = Math.floor(x / ORIGIN_STEP_M) * ORIGIN_STEP_M, hy = Math.floor(y / ORIGIN_STEP_M) * ORIGIN_STEP_M;
      u.vec4(hx, hy, x - hx, y - hy).vec4(b.turn, b.age, b.lengthM, b.widthM).vec4(b.depthM, b.kind, b.seed % SEED_MOD, reachM(b));
    }
    return { [BIND.blows]: u.buffer };
  }

  private take(): void { this.latest = [...this.laid, ...[...this.named.values()].map(n => n.blow)]; }

  /** The marks of `marks` that change the picture in `view` (west, north, east, south, m), the nearest to its middle first, at most `BLOW_SEGS`. */
  private reaching(marks: readonly Blow[], view: [number, number, number, number]): Blow[] {
    const cx = (view[0] + view[2]) / 2, cy = (view[1] + view[3]) / 2;
    const found: { d: number; b: Blow }[] = [];
    for (const b of marks) {
      if (!overlaps(markRect(b, this.cellM), view)) continue;
      found.push({ d: Math.hypot(b.at[0] * this.cellM - cx, b.at[1] * this.cellM - cy), b });
    }
    found.sort((a, c) => a.d - c.d);
    return found.slice(0, BLOW_SEGS).map(f => f.b);
  }
}
