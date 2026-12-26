// The marks of the small god tools (Stomp's print, Flick's scrape and the heap it throws) as the page holds them: the core's list of marks, which the
// world frame hands out (`Mark`: a path and a width, how deep, how worn, a seed), and the marks of blows named as the hand makes them (a scrape grows while the finger moves), which the core has not laid yet. They are drawn into the slow layer by the ground's program
// and the cover's (lib/blows.wgsl): a print is a pressed hollow with its rim, a scrape a torn furrow with its banks, a heap a mound of torn soil, and no
// plant stands where one tears the ground. Marks are part of a version of the map (map-version.ts), like its generations: a plate reads the list of its version. A version of the whole map takes the latest list, with its ages; a
// version of places the shown version's, with the marks in its boxes taken from the latest (`marksIn`): so a mark ages with the seasons. Nothing here is drawn or timed by the page: the book keeps the latest list, gives for the rectangle of a plate
// the uniforms of the marks of a list that reach it (`binds`, like the trails' book, trail-book.ts), and says which squares' marks were added or are gone (`changed`).
import { BIND, BLOW_PLACES, BLOW_SEGS, MARK, MARK_PRINT, MARK_SCRAPE, MARK_WORDS } from './layout';
import { type Draw, Uniforms } from './gpu';
import { ORIGIN_STEP_M, framedRect } from './field-window';
import { overlaps, type Squares } from './plate-grid';
import { plantRect } from './lattices';
import type { MarkAsk } from './blow-types';
import { alongPath, offPath, pathBox, plainPath } from './path';
import type { Point } from './stroke';
import { trace } from './trace';

/** One mark of the core: the path of its middle (squares from the map's corner) and its width, m,
 * its kind, how deep it is pressed or heaped, m, its age (0 fresh .. 1 worn away) and its seed. */
export interface Blow { path: Point[]; widthM: number; kind: number; depthM: number; age: number; seed: number }

/** The marks of the core's list `bytes` (view/src/marks.rs): of each a head of `MARK_WORDS` words of 32 bits, each word at its place in `MARK`, then its path, two a place. */
export function readMarks(bytes: Uint8Array): Blow[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), marks: Blow[] = [];
  for (let at = 0; at < view.byteLength;) {
    const f = (word: number): number => view.getFloat32(at + 4 * word, true), u = (word: number): number => view.getUint32(at + 4 * word, true), places = u(MARK.places);
    const path = Array.from({ length: places }, (_, i): Point => [f(MARK_WORDS + 2 * i), f(MARK_WORDS + 2 * i + 1)]);
    marks.push({ path, widthM: f(MARK.widthM), kind: u(MARK.kind), depthM: f(MARK.depthM), age: f(MARK.age), seed: u(MARK.seed) });
    at += 4 * (MARK_WORDS + 2 * places);
  }
  return marks;
}

/** The vec4s a mark takes in the uniforms (where its axes begin, whole and rest; its turn, age, length and width; its depth, kind, seed and reach; its first place and how many). */
const BLOW_VEC4S = 4;
/** The path of a scrape is drawn within this many px of a plate of where it goes, and one of too many places for the uniforms within twice as many, and again. */
const PATH_PX = 0.25;
/** The end of a scrape, where the finger lifts, is shallower over this many widths (lib/blows.wgsl `SCRAPE_TAIL`): as the path grows that ground changes too. */
const TAIL_WIDTHS = 1.5;
/** The seed is sent as a float, so only its low bits (a float holds 24 bits exactly). */
const SEED_MOD = 65536;
/** The marks' rim, banks and berm reach this many depths beyond the shape's edge, and this share of its width (lib/blows.wgsl). */
const REACH_DEPTHS = 4, REACH_WIDTH = 0.2;

/** How far from its path a mark changes the ground, m: half its width, and its rim, banks and berm. */
export const reachM = (b: Blow): number => (0.5 + REACH_WIDTH) * b.widthM + REACH_DEPTHS * b.depthM;

/** The rectangle a mark changes the picture in along the part `path` of its path, m from the map's corner: the ground within its reach (`reachM`), and about that what a plant it takes away drew from its foot (lattices.ts `PLANT_ASIDE_M`, `PLANT_NORTH_M`; a mat or splinters
 * it lays lie within the same box). A felled trunk, which alone reaches farther, is left as it lies by a mark. */
function markRect(b: Blow, cellM: number, path: readonly Point[] = b.path): [number, number, number, number] {
  const [west, north, east, south] = pathBox(path, 0);
  return plantRect(west * cellM, north * cellM, east * cellM, south * cellM, reachM(b));
}

/** The squares a mark changes along the part `path` of its path (west, north, east, south, from 0; not whole numbers), given the square's side, m. */
function blowSquares(b: Blow, cellM: number, path?: readonly Point[]): Squares {
  return markRect(b, cellM, path).map(m => m / cellM) as Squares;
}

/** The part of the path of `b` that is new since `was`, the same mark while it was shorter: from the end that lies shallower no more. */
function grownPath(b: Blow, was: Blow, cellM: number): Point[] {
  const along = alongPath(was.path), tail = along[along.length - 1] - (TAIL_WIDTHS * was.widthM) / cellM;
  return b.path.slice(Math.max(along.findIndex(a => a >= tail) - 1, 0));
}

/** The marks of a version of the places `boxes`: those of the latest list that reach one of the boxes, and of the version shown (`shown`) the others that reach none. */
export function marksIn(shown: readonly Blow[], latest: readonly Blow[], boxes: readonly Squares[], cellM: number): Blow[] {
  const inside = (b: Blow): boolean => boxes.some(box => overlaps(blowSquares(b, cellM), box));
  const taken = latest.filter(inside), keys = new Set(taken.map(blowKey));
  return [...shown.filter(b => !inside(b) && !keys.has(blowKey(b))), ...taken];
}

/** The same mark, whatever its age and however far its path has grown: its kind and seed (a blow's named mark and the core's that takes its place). */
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

  /** The mark of the blow of stroke `stroke` (`ask`) is named, or named again with a longer path: it is in every version from now, which shows from the contact, `from` (real ms). */
  name(stroke: number, ask: MarkAsk, cellM: number, from: number): void {
    const blow: Blow = { path: ask.path, widthM: ask.widthM, kind: ask.kind === 'stomp' ? MARK_PRINT : MARK_SCRAPE, depthM: ask.depthM, age: 0, seed: ask.seed }, was = this.named.get(stroke)?.blow;
    const grown = was ? grownPath(blow, was, cellM) : blow.path, [west, north, east, south] = blowSquares(blow, cellM, grown);
    this.cellM = cellM;
    this.named.set(stroke, { blow, from });
    this.seeds.set(stroke, ask.seed);
    this.take();
    this.changed([west, north, east, south], true);
    trace('mark', { tool: ask.kind, under: pathBox(grown, reachM(blow) / cellM), places: ask.path.length, seed: blow.seed, namedMs: performance.now(), atMs: from });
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

  /** The bindings of the marks `marks` of a version (lib/blows.wgsl): the uniforms' vec4s of those that reach the pixels `rect` (x, y, w, h) of the draw, the count, then each mark's
   * `BLOW_VEC4S`, then the places of the scrapes' paths (`frame`: field-window.ts `frameOf`; null: none), so a part of a plate has the marks of its own place, whatever view it is drawn for. */
  binds(marks: readonly Blow[], frame: number[] | null, rect: readonly number[]): Draw['binds'] {
    const u = new Uniforms(1 + BLOW_VEC4S * BLOW_SEGS + BLOW_PLACES), view = frame && framedRect(frame, rect);
    const reach = view ? this.reaching(marks, view) : [], runs = view ? this.placesIn(reach, view, PATH_PX * frame![2]) : [];
    u.vec4(reach.length);
    let first = 0;
    for (let k = 0; k < BLOW_SEGS; k++) {
      const b = reach[k];
      if (!b) { u.vec4().vec4().vec4().vec4(); continue; }
      const { from: [x, y], turn, lengthM } = this.axesOf(b), hx = Math.floor(x / ORIGIN_STEP_M) * ORIGIN_STEP_M, hy = Math.floor(y / ORIGIN_STEP_M) * ORIGIN_STEP_M;
      u.vec4(hx, hy, x - hx, y - hy).vec4(turn, b.age, lengthM, b.widthM).vec4(b.depthM, b.kind, b.seed % SEED_MOD, reachM(b)).vec4(first, runs[k].length);
      first += runs[k].length;
    }
    for (const place of runs.flat()) u.vec4(...place);
    return { [BIND.blows]: u.buffer };
  }

  /** The axes of mark `b` (lib/blows.wgsl): where they begin, m, their turn, radians from east towards south, and the whole length of the mark with its round ends, m. A scrape's are
   * the map's, from where its path begins, so its look stays as it grows; a print's and a heap's lie along it, from its middle. */
  private axesOf(b: Blow): { from: Point; turn: number; lengthM: number } {
    const m = this.cellM, first = b.path[0], last = b.path[b.path.length - 1], lengthM = alongPath(b.path)[b.path.length - 1] * m + b.widthM;
    if (b.kind === MARK_SCRAPE) return { from: [first[0] * m, first[1] * m], turn: 0, lengthM };
    return { from: [((first[0] + last[0]) / 2) * m, ((first[1] + last[1]) / 2) * m], turn: Math.atan2(last[1] - first[1], last[0] - first[0]), lengthM };
  }

  /** Of each mark of `marks` the places of its path about `view` (m) the shader reads, none of a print or a heap: where each lies from the mark's first, m, how far along the whole path, m, and
   * 1 where a leg goes on from it (0: the last of a run). They keep the path within `mostM` m of where it goes, or, where that takes more than the uniforms hold, within twice that, and again. */
  private placesIn(marks: readonly Blow[], view: [number, number, number, number], mostM: number): number[][][] {
    for (let most = mostM; ; most *= 2) {
      const runs = marks.map(b => (b.kind === MARK_SCRAPE ? this.runsIn(b, view, most) : []));
      if (runs.reduce((n, r) => n + r.length, 0) <= BLOW_PLACES) return runs;
    }
  }

  /** The runs of the path of the scrape `b` whose legs change the picture in `view`, within `most` m (`placesIn`). */
  private runsIn(b: Blow, view: [number, number, number, number], most: number): number[][] {
    const m = this.cellM, along = alongPath(b.path), kept = plainPath(b.path, most / m), first = b.path[0], out: number[][] = [];
    const place = (i: number, goes: number): number[] => [(b.path[i][0] - first[0]) * m, (b.path[i][1] - first[1]) * m, along[i] * m, goes];
    let open = -1;
    for (let k = 1; k < kept.length; k++) {
      if (!overlaps(markRect(b, m, [b.path[kept[k - 1]], b.path[kept[k]]]), view)) continue;
      if (open === kept[k - 1]) out[out.length - 1][3] = 1; else out.push(place(kept[k - 1], 1));
      out.push(place(kept[k], 0));
      open = kept[k];
    }
    return out;
  }

  private take(): void { this.latest = [...this.laid, ...[...this.named.values()].map(n => n.blow)]; }

  /** The marks of `marks` that change the picture in `view` (west, north, east, south, m), the nearest to its middle first, at most `BLOW_SEGS`. */
  private reaching(marks: readonly Blow[], view: [number, number, number, number]): Blow[] {
    const m = this.cellM, mid: Point = [(view[0] + view[2]) / 2 / m, (view[1] + view[3]) / 2 / m];
    const found = marks.filter(b => overlaps(markRect(b, m), view)).map(b => ({ d: offPath(b.path, mid), b }));
    found.sort((a, c) => a.d - c.d);
    return found.slice(0, BLOW_SEGS).map(f => f.b);
  }
}
