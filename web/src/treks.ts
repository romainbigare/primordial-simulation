// The treks of fast play (handover 10.4): at a faster gear each lot of members that lands in another cell (herds.ts `TakerFlow`) is shown
// walking there. A trek is the way over the land from the place the lot's herd stood at to the place it joins (way-route.ts: around standing
// liquid and steep ground), a small icon of its animal that walks it at one speed (a rider: a row of the signs for each leg of the way, sign-list.ts, which the card walks), and the white line of what it has
// walked behind it, which fades as it grows old (lines.ts, lines.wgsl: the card works the line's head out from the real time, so a trek's
// line is written once). Both ends are the points the herds' signs stand at (herd-places.ts `cellPoint`), so a rider leaves one badge and
// comes to another. While a trek of two cells and an animal walks, the lots that follow between them join it. A frame of the world makes
// treks for `TREK_BUDGET_MS` at most, the largest lots first, and `TREKS_MOST` walk at a time. When play leaves the faster gear the treks
// stop: their lines are let go and their riders fade.
import { bodiesPickOf } from './herds';
import type { TakerFlow, Takers } from './herds';
import { cellPoint } from './herd-places';
import { KnownCells } from './known-cells';
import { LINE_TREK, TREK_FADE_S } from './layout';
import { liveS } from './live-time';
import { Line, alongOf, trekSpeed } from './line-list';
import { Rider, riderId } from './sign-list';
import type { V2 } from './walk/walk-types';
import { WayRouter } from './way-route';

/** The treks that walk at a time, at most (the signs' row holds their riders: sign-list.ts). */
export const TREKS_MOST = 48;
/** A frame of the world makes treks for this long at most, ms (the lots left over are not shown). */
const TREK_BUDGET_MS = 3;
/** A line used by this many members (2 to this power) is used fully (its `used` is 1); fewer by the log of it. */
const TREK_FULL_LOG2 = 10;

/** A trek: its number, its line, the distance along the line at each of its points and in all (m), the real time it set out (ms), its animal (the
 * number in the baked order), and the two cells it joins (`pair`). */
interface Trek { no: number; line: Line; along: number[]; length: number; startMs: number; animal: number; pair: string }

/** The ground the treks are routed over: the coarsest tiles' ground at a point (m from the map's corner; null: not read yet), and a
 * number that changes when what it answers does (ground.ts `GroundTiles`). */
export interface TrekGround { coarseAt(x: number, y: number): { h: number; liquid: number } | null; readonly liquidVersion: number }

export class Treks {
  /** The cells the frames showed (a lot may leave its cell empty). */
  readonly cells = new KnownCells();
  private treks: Trek[] = [];
  private world: object | null = null;
  /** The ground the ways are found over, its router, and the ground's version the router's nodes were read at. */
  private tiles: TrekGround | null = null;
  private router: WayRouter | null = null;
  private version = -1;
  private flows: TakerFlow[] | null = null;
  /** The treks made so far (a trek's line is named by it). */
  private born = 0;
  /** The real time the treks were stopped at, ms (-1: they walk). */
  private stoppedMs = -1;
  /** The metres a square of the map takes (the treks' speed). */
  private cellM = 1;

  /** `put` takes the lines of the treks that walk or fade (lines.ts), `ride` their riders' legs (signs.ts); `wake` asks the map to look again at what moves. */
  constructor(private put: (lines: Line[]) => void, private ride: (legs: Rider[]) => void, private wake: () => void) {}

  /** No world: no trek, nothing kept. */
  clear(): void {
    if (!this.world) return;
    this.world = null; this.router = null; this.tiles = null; this.flows = null; this.cells.clear();
    if (this.treks.length && this.stoppedMs < 0) this.put([]);
    if (this.treks.length) this.ride([]);
    this.treks = []; this.stoppedMs = -1;
  }

  /** Play is not fast at the real time `ms`: the treks' lines are let go, and their riders fade from now (they are dropped at the next frame of the world). */
  stop(ms: number): void {
    if (!this.treks.length || this.stoppedMs >= 0) return;
    this.stoppedMs = ms;
    this.put([]);
    this.ride(this.legs());
    this.wake();
  }

  /** The takers of `world` (a map of `w` by `h` squares of `cellM` m) are now `takers` (the same lots: the same frame), over the ground
   * `tiles` (none: no ground yet) whose squares `wet` hold standing liquid (a byte each; none: all dry), at the real time `ms`. While play
   * is `fast` the lots of a new frame set out as treks; the treks whose lines have faded are let go. */
  set(world: object, map: { w: number; h: number; cellM: number }, takers: Takers, tiles: TrekGround | null, wet: Uint8Array | null, fast: boolean, ms: number): void {
    if (world !== this.world) { this.clear(); this.world = world; }
    if (takers.flows === this.flows) return;
    this.flows = takers.flows;
    this.cells.learn(takers.cells);
    this.cellM = map.cellM;
    const kept = this.treks.length, speed = trekSpeed(map.cellM), stopped = this.stoppedMs >= 0;
    this.treks = stopped ? [] : this.treks.filter(t => ms >= t.startMs && ms - t.startMs < 1000 * (t.length / speed + TREK_FADE_S));
    this.stoppedMs = -1;
    if (stopped && kept) this.ride([]);
    let changed = !stopped && this.treks.length !== kept;
    if (fast && tiles) {
      if (tiles !== this.tiles) {
        this.tiles = tiles; this.version = tiles.liquidVersion;
        this.router = new WayRouter({ w: map.w, h: map.h, cellM: map.cellM, at: (x, y) => tiles.coarseAt(x, y) });
      }
      if (tiles.liquidVersion !== this.version) { this.router!.reset(); this.version = tiles.liquidVersion; }
      changed = this.setOut(takers, map, wet, ms) || changed;
    }
    if (!changed) return;
    this.put(this.treks.map(t => t.line));
    this.ride(this.legs());
    this.wake();
  }

  /** The lots of `takers` set out at `ms`, the largest first: true where a trek was made. */
  private setOut(takers: Takers, map: { w: number; cellM: number }, wet: Uint8Array | null, ms: number): boolean {
    const until = performance.now() + TREK_BUDGET_MS, m = map.cellM, speed = trekSpeed(m), byCell = new Map(takers.cells.map(c => [c.cell, c]));
    const place = (p: { at: [number, number]; home: [number, number] }): V2 => [p.at[0] * m + p.home[0], p.at[1] * m + p.home[1]];
    const lots = takers.flows.filter(f => f.from !== f.to && f.members > 0).sort((a, b) => b.members - a.members || a.from - b.from || a.to - b.to);
    let made = false;
    for (const f of lots) {
      if (this.treks.length >= TREKS_MOST || performance.now() >= until) break;
      const slot = byCell.get(f.to)?.slots.find(s => s.slot === f.toSlot), pick = slot ? bodiesPickOf(slot) : null;
      const from = this.cells.box(f.from), to = this.cells.box(f.to);
      if (!pick || !from || !to) continue;
      const pair = `${f.from}:${f.to}:${pick.first}`;
      if (this.treks.some(t => t.pair === pair && ms - t.startMs < (1000 * t.length) / speed)) continue;
      const points = this.router!.route(place(cellPoint(from, f.fromSlot, wet, map.w, m)), place(cellPoint(to, f.toSlot, wet, map.w, m)));
      if (!points) continue;
      const along = alongOf(points), used = Math.min(Math.log2(Math.max(f.members, 1)) / TREK_FULL_LOG2, 1);
      const no = this.born++, line: Line = { key: `trek:${no}`, points, seed: 0, startS: liveS(ms), used, kind: LINE_TREK };
      this.treks.push({ no, line, along, length: along[along.length - 1], startMs: ms, animal: pick.first, pair });
      made = true;
    }
    return made;
  }

  /** The riders' legs: one for each straight stretch of each trek's way, walked at the trek's speed from the real time the trek set out. A rider
   * goes where its trek ends, or where the treks stopped if that is sooner. */
  private legs(): Rider[] {
    const speed = trekSpeed(this.cellM), out: Rider[] = [];
    for (const t of this.treks) {
      const pts = t.line.points, startS = t.startMs / 1000, arrivesS = startS + t.length / speed;
      const gone = this.stoppedMs >= 0 ? Math.min(this.stoppedMs / 1000, arrivesS) : arrivesS, first = out.length;
      for (let i = 0; i + 1 < pts.length; i++) {
        const span = t.along[i + 1] - t.along[i];
        if (span <= 0) continue;
        out.push({
          id: riderId(t.no, i), animal: t.animal, x: pts[i][0], y: pts[i][1], vx: ((pts[i + 1][0] - pts[i][0]) / span) * speed, vy: ((pts[i + 1][1] - pts[i][1]) / span) * speed,
          t0: startS + t.along[i] / speed, secs: span / speed, last: false, start: startS, gone,
        });
      }
      if (out.length > first) out[out.length - 1].last = true;
    }
    return out;
  }
}
