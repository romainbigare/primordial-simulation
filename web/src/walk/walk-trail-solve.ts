// The square's trails and paths settled from the ways its groups walk (walk-trails.ts `TrailPlan` makes the ways): rounds of walk, wear, walk again,
// each way the cheapest over the ground (walk-nav.ts `spread`) with the cost of a texel falling as it is worn, then the lines read off the wear
// (walk-trail-lines.ts). It reads the ground through a `Nav` alone and holds no page object, so it runs in a worker (path-solver.ts) as well as in a test.
import type { Body, GroundBox, Nav, V2 } from './walk-types';
import { Lattice } from './walk-lattice';
import { beatenShare, bodyWidthM, passesToBeat } from './walk-nav-law';
import { Step, Trail, WayKind, Lines, linesOf } from './walk-trail-lines';

export type { Trail } from './walk-trail-lines';

/** The cells of the wear (m a side) and the nodes a slice of work opens (a slice takes a millisecond or two). */
export const WEAR_CELL_M = 16, OPENS_A_SLICE = 400;
/** Rounds of walk and wear a square settles in, and the share of the wear a round's passes replace (the rest is what the
 * rounds before wore: the wear is a running mean, so a way that is only now the cheapest takes it over by degrees). */
export const ROUNDS = 5, RENEWAL = 0.5;
/** A trail shows where this share of the cover is trampled away: that of 300 passes a year, in the 200 to 500 at which the studies of trampling find an undergrowth's cover gone (Cole 1995; Cole and Bayfield 1993, from memory; `beatenShare`). */
const TRAIL_BEATEN = beatenShare(300);
/** The passes a year at which a trail shows (`TRAIL_BEATEN`). */
export const TRAIL_SHOWS = passesToBeat(TRAIL_BEATEN);
/** The passes a year at which a path shows as a line: this share of `TRAIL_SHOWS` (a path is a way used often enough to be seen from the air, well before it is worn to the ground). */
const PATH_SHARE = 0.25;
export const PATH_SHOWS = TRAIL_SHOWS * PATH_SHARE;

/** The ways of the groups of one slot (all of one `body`) to one place `sink`: `mass` the passes a year that start in each cell of the square's lattice (`WEAR_CELL_M`). */
export interface SolveJob { body: Body; sink: V2; kind: WayKind; animal: number; mass: Float32Array }
/** What a square's trails are settled from: its jobs and its drinking places. */
export interface SolveInput { jobs: SolveJob[]; banks: V2[] }

/** What a square's trails come to. */
export interface SquareTrails {
  trails: Trail[];
  /** The paths: the lines the same wear shows where it is less (`PATH_SHOWS`). */
  paths: Trail[];
  /** The metres of trail, the share of the walking (passes times metres) that goes along a trail, the trails that meet at each
   * drinking place, and by round the share of the walking whose way changed since the round before. */
  lengthM: number; followShare: number; atWater: number[]; changed: number[];
  /** The share of the wear (passes times metres) that each kind of walk makes. */
  byKind: Lines['byKind'];
}

/** The square (`sx`, `sy`) of `side` m settled from `input`, in slices: `step` does work for a number of ms and says whether it is done. */
export class TrailSolve {
  private readonly lattice: Lattice;
  private readonly box: GroundBox;
  private wear: Lattice;
  private traffic: Lattice;
  private widths: Lattice;
  private masses: Lattice[];
  private round = 0;
  private at = 0;
  private spread: ReturnType<Nav['spread']> = null;
  private steps: Step[] = [];
  /** The steps of each job a round before and in this round (as `from:to` cells), and the walking (passes times metres) of this round and the part of it that moved. */
  private before: Set<string>[] | null = null;
  private kept: Set<string>[] = [];
  private walking = 0;
  private moved = 0;
  private changed: number[] = [];
  result: SquareTrails | null = null;
  /** Whether the last `step` stopped for ground that is not read yet (it is asked for; the work goes on when it comes). */
  stalled = false;

  constructor(sx: number, sy: number, side: number, private nav: Nav, private input: SolveInput) {
    const at = (): Lattice => new Lattice(sx * side, sy * side, side, WEAR_CELL_M);
    this.lattice = at();
    this.wear = at();
    this.traffic = at();
    this.widths = at();
    this.masses = input.jobs.map(j => Object.assign(at(), { data: j.mass }));
    this.box = [sx * side, sy * side, (sx + 1) * side - 1, (sy + 1) * side - 1];
  }

  /** Do work for `ms` ms of the page's clock; true where the trails are built (`result`). */
  step(ms: number): boolean {
    const end = performance.now() + ms;
    this.stalled = false;
    while (!this.result && !this.stalled && performance.now() < end) this.work();
    return this.result !== null;
  }

  /** The slice of work now: a job's spread, or the end of a round. */
  private work(): void {
    if (this.at >= this.input.jobs.length) { this.endRound(); return; }
    const job = this.input.jobs[this.at], wear = this.wear;
    const mass = this.masses[this.at];
    this.spread ??= this.nav.spread(job.body, job.sink, this.box, { at: (x, y) => wear.at(x, y) }, (x, y) => mass.at(x, y));
    if (!this.spread) {
      // (A tile not made yet is asked for, and the spread tried again; a place that is a wall of its body has no way.)
      if (this.nav.known(job.sink[0], job.sink[1]) && this.nav.wall(job.body, job.sink[0], job.sink[1])) { this.kept.push(new Set()); this.at++; } else this.stalled = true;
      return;
    }
    if (!this.spread.run(OPENS_A_SLICE)) return;
    const width = bodyWidthM(job.body), taken = new Set<string>(), was = this.before?.[this.at];
    for (const f of this.spread.flows()) {
      const a = this.lattice.cellOf(f.from), c = this.lattice.cellOf(f.to), length = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1]), key = `${a}:${c}`;
      this.steps.push({ a, c, passes: f.flow, length, widthM: width, kind: job.kind, animal: job.animal });
      taken.add(key);
      this.walking += f.flow * length;
      if (!was?.has(key)) this.moved += f.flow * length;
    }
    this.kept.push(taken);
    this.spread = null;
    this.at++;
  }

  /** A round is over: the traffic replaces part of the wear; after the last, the trails are read off. */
  private endRound(): void {
    this.traffic.data.fill(0);
    this.widths.data.fill(0);
    for (const r of this.steps) { this.traffic.data[r.a] += r.passes; this.widths.data[r.a] += r.passes * r.widthM; }
    for (let c = 0; c < this.wear.data.length; c++) this.wear.data[c] = (1 - RENEWAL) * this.wear.data[c] + RENEWAL * this.traffic.data[c];
    this.changed.push(this.walking > 0 ? this.moved / this.walking : 0);
    this.round++;
    if (this.round >= ROUNDS) { this.result = { ...linesOf(this.steps, this.wear, this.traffic, this.widths, TRAIL_SHOWS, PATH_SHOWS, this.input.banks), changed: this.changed }; return; }
    this.before = this.kept;
    this.kept = [];
    this.steps = [];
    this.walking = 0;
    this.moved = 0;
    this.at = 0;
  }
}
