// Where the animals' often-used ways go (the trails: review/roadmap.md 5.9). One wear field for every walker of a square: the
// passes a year over each cell of ground, in a lane of a body's width. The ways the timetable repeats go to a few places: the
// banks the groups drink at, the cover they rest in, and the edges herds cross to other cells (the foraging grounds are drawn
// anew each bout and share no way). Each group's way to its place is the cheapest over the ground (walk-nav.ts `spread`), and the
// cost of a texel falls as it is worn (`texelCost`): so ways draw together into a few trails (the active walker rule: Helbing,
// Keltsch and Molnar 1997). A fixed number of rounds of walk, wear, walk again settles them. A square's trails are a function of
// its slots and its ground alone (the draws are `lowbias`' and the order is the slots'), built in slices a frame, as the
// ground's tiles come.
import type { Body, GroundBox, Nav, V2 } from './walk-types';
import type { SquareSlot } from './herds';
import type { WalkGroup } from './walk-group';
import { Lattice } from './walk-lattice';
import { unit } from './walk-seed';
import { BLOCKS_A_DAY, rangeReachM } from './walk-bouts';
import { OPEN_LIQUID_M } from './walk-layout';
import { beatenShare, bodyWidthM, passesToBeat } from './walk-nav-law';
import { drinksADay } from './walk-kinds';
import { YEAR_MONTHS } from './data';
import { Step, Trail, WayKind, Lines, linesOf } from './walk-trail-lines';

export type { Trail } from './walk-trail-lines';

/** The cells of the wear (m a side), the days of a year, and the nodes a slice of work opens (a slice takes a millisecond or two). */
const WEAR_CELL_M = 16, DAYS_A_YEAR = 365, OPENS_A_SLICE = 400;
/** Rounds of walk and wear a square settles in, and the share of the wear a round's passes replace (the rest is what the
 * rounds before wore: the wear is a running mean, so a way that is only now the cheapest takes it over by degrees). */
export const ROUNDS = 5, RENEWAL = 0.5;
/** Most slots of a square that walk trails (the busiest by members); most groups of a slot whose ways are walked one by one. */
const SLOTS_MOST = 4, GROUPS_MOST = 300;
/** A trail shows where this share of the cover is trampled away: that of 300 passes a year, in the 200 to 500 at which the studies of trampling find an undergrowth's cover gone (Cole 1995; Cole and Bayfield 1993, from memory; `beatenShare`). */
const TRAIL_BEATEN = beatenShare(300);
/** The passes a year at which a trail shows (`TRAIL_BEATEN`). */
export const TRAIL_SHOWS = passesToBeat(TRAIL_BEATEN);
/** Of a square's banks, and of its places of rest in cover, one in each block of this many m (the one whose draw is least) is a
 * place the ways go to, so they meet at a few. The ground is looked at for liquid every `SCAN_M`, for cover every `COVER_SCAN_M`. */
const PLACE_SPACING_M = 500, SCAN_M = 16, COVER_SCAN_M = 32;
/** A gate (where a way crosses to the next square) is found along an edge, from this share of it to the other, and moved to the
 * nearest ground free of liquid within `GATE_SEARCH_M`, `GATE_STEP_M` at a time; it lies `GATE_INSET_M` inside the square. */
const GATE_SPAN = [0.2, 0.8], GATE_SEARCH_M = 400, GATE_STEP_M = 16, GATE_INSET_M = 1;

/** A count of members tells a square's trails apart from another's by this many steps to a doubling (a fifth more members is a step): fewer
 * or more members barely change where the ways go, and a month's births and deaths would build every square's trails again. */
const MEMBER_STEPS = 4;

/** What a square's trails are a function of: its slots' kinds and bodies, the ways of their walks and the members of each (in
 * `MEMBER_STEPS` steps to a doubling, and the members that cross to and from other cells), as text: equal where the trails are. */
export function trailInputs(slots: SquareSlot[]): string {
  const steps = (n: number): number => (n > 0 ? Math.round(MEMBER_STEPS * Math.log2(n)) : -Infinity);
  return [...slots].sort((a, b) => a.row - b.row).map(s => [
    s.row, s.first, s.second, s.share, s.shapes, steps(s.is), s.adultKg, s.adultM, s.youngM, s.standM, s.range, s.walkMs, s.forageMs, s.perMJ, s.restW, s.keep, s.reach, s.strength, s.work, s.drinks,
    s.warmMs, steps(s.moves.out), s.moves.outWay, steps(s.moves.into), s.moves.intoWay,
  ].join(',')).join(';');
}

/** The ways of the groups of one slot (all of one `body`) to one place `sink`: `mass` the passes a year that start in each cell. */
interface Job { body: Body; sink: V2; kind: WayKind; animal: number; mass: Lattice }
/** A place of rest: where, and how thick the cover over it is (0..1). */
interface Rest { at: V2; cover: number }

/** What a square's trails come to. */
export interface SquareTrails {
  trails: Trail[];
  /** The metres of trail, the share of the walking (passes times metres) that goes along a trail, the trails that meet at each
   * drinking place, and by round the share of the walking whose way changed since the round before. */
  lengthM: number; followShare: number; atWater: number[]; changed: number[];
  /** The share of the wear (passes times metres) that each kind of walk makes. */
  byKind: Lines['byKind'];
  /** The animal (its number in the baked order) whose members wear the square most, by passes times metres. */
  animal: number;
}

/** The square's trails, built in slices: `step` does work for a number of ms and says whether it is done. */
export class TrailBuild {
  private readonly lattice: Lattice;
  private readonly box: GroundBox;
  private wear: Lattice;
  private traffic: Lattice;
  private widths: Lattice;
  private jobs: Job[] = [];
  private banks: V2[] = [];
  private gatesFound: Map<string, V2> | null = null;
  private scan: { n: number; wet: Uint8Array; cover: Float32Array; row: number } | null = null;
  private ready = false;
  private round = 0;
  private at = 0;
  private spread: ReturnType<Nav['spread']> = null;
  private steps: Step[] = [];
  /** The steps of each job a round before and in this round (as `from:to` cells), and the walking (passes times metres) of this round and the part of it that moved. */
  private before: Set<string>[] | null = null;
  private kept: Set<string>[] = [];
  private walking = 0;
  private wornBy = new Map<number, number>();
  private moved = 0;
  private changed: number[] = [];
  result: SquareTrails | null = null;
  /** Whether the last `step` stopped for ground that is not read yet (it is asked for; the trails go on when it comes). */
  stalled = false;

  /** The trails of square (`sx`, `sy`) of `side` m, of the groups `groups` (the square's, made) and its slots. */
  constructor(private sx: number, private sy: number, private side: number, private nav: Nav, private groups: WalkGroup[], private slots: SquareSlot[]) {
    const at = (): Lattice => new Lattice(sx * side, sy * side, side, WEAR_CELL_M);
    this.lattice = at();
    this.wear = at();
    this.traffic = at();
    this.widths = at();
    this.box = [sx * side, sy * side, (sx + 1) * side - 1, (sy + 1) * side - 1];
  }

  /** Do work for `ms` ms of the page's clock; true where the trails are built (`result`). */
  step(ms: number): boolean {
    const end = performance.now() + ms;
    this.stalled = false;
    if (!this.ready && !this.prepare(end)) return false;
    while (!this.result && !this.stalled && performance.now() < end) this.work();
    return this.result !== null;
  }

  /** The places and the groups' ways to them, once the ground they lie on is read (false: asked for, not yet). */
  private prepare(end: number): boolean {
    if (!this.nav.known((this.sx + 0.5) * this.side, (this.sy + 0.5) * this.side)) { this.stalled = true; return false; }
    this.gatesFound ??= this.gates();
    if (!this.gatesFound) { this.stalled = true; return false; }
    if (!this.scanGround(end)) return false;
    this.banks = this.drinkingPlaces();
    this.jobs = this.jobsOf(this.gatesFound, this.restPlaces());
    this.ready = true;
    return true;
  }

  /** The slice of work now: a job's spread, or the end of a round. */
  private work(): void {
    if (this.at >= this.jobs.length) { this.endRound(); return; }
    const job = this.jobs[this.at], wear = this.wear;
    this.spread ??= this.nav.spread(job.body, job.sink, this.box, { at: (x, y) => wear.at(x, y) });
    if (!this.spread) {
      // (A tile not made yet is asked for, and the spread tried again; a place that is a wall of its body has no way.)
      if (this.nav.known(job.sink[0], job.sink[1]) && this.nav.wall(job.body, job.sink[0], job.sink[1])) { this.kept.push(new Set()); this.at++; } else this.stalled = true;
      return;
    }
    if (!this.spread.run(OPENS_A_SLICE)) return;
    const width = bodyWidthM(job.body), taken = new Set<string>(), was = this.before?.[this.at];
    for (const f of this.spread.flows((x, y) => job.mass.at(x, y))) {
      const a = this.lattice.cellOf(f.from), c = this.lattice.cellOf(f.to), length = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1]), key = `${a}:${c}`;
      this.steps.push({ a, c, passes: f.flow, length, widthM: width, kind: job.kind });
      taken.add(key);
      this.walking += f.flow * length;
      this.wornBy.set(job.animal, (this.wornBy.get(job.animal) ?? 0) + f.flow * length);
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
    if (this.round >= ROUNDS) { this.result = { ...linesOf(this.steps, this.wear, this.traffic, this.widths, TRAIL_SHOWS, this.banks), changed: this.changed, animal: this.mostWorn() }; return; }
    this.before = this.kept;
    this.kept = [];
    this.steps = [];
    this.walking = 0;
    this.wornBy.clear();
    this.moved = 0;
    this.at = 0;
  }

  /** The animal that made the most of this round's walking (the lowest number of equals), -1 where none. */
  private mostWorn(): number {
    let best = -1, most = 0;
    for (const [animal, w] of [...this.wornBy].sort((p, q) => p[0] - q[0])) if (w > most) { best = animal; most = w; }
    return best;
  }

  // ---- the ways ----------------------------------------------------------------------------------------------------

  /** The jobs of the busiest slots: for each place a slot's groups go to, their ways to it. A group goes to the bank its drinking bouts go to (`WalkGroup.bank`)
   * (`drinksADay` a day, there and back, where it drinks), the thickest cover of the rests within its reach (`BLOCKS_A_DAY` blocks a day),
   * and its slot's members that left and came by an edge go to its gate (`moves` a month, one way). */
  private jobsOf(gates: Map<string, V2>, rests: Rest[]): Job[] {
    const jobs: Job[] = [];
    const slots = [...this.slots].filter(s => s.is > 0 && s.walkMs > 0).sort((a, b) => b.is - a.is || a.row - b.row).slice(0, SLOTS_MOST);
    for (const s of slots) {
      const own = this.groups.filter(g => g.slot === s.row);
      if (!own.length) continue;
      const body = own[0].body, by = new Map<string, Job>();
      // (A group is on the ground about its home, which its bouts roam: its trips to a place start from anywhere in the disc of its
      // reach, each cell of it a share of its passes, on the lane of a body's width of the cell's width: the ways of the cell's members
      // are as many lines side by side, and only where ways join do their passes fall on one lane. Of very many groups, every few-th
      // stands for those between.)
      const every = Math.max(Math.ceil(own.length / GROUPS_MOST), 1);
      const add = (place: V2, g: WalkGroup, reach: number, passes: number, kind: WayKind) => {
        const key = `${kind}:${place[0]}:${place[1]}`, job = by.get(key) ?? { body, sink: place, kind, animal: g.spec.animal, mass: new Lattice(this.lattice.x0, this.lattice.y0, this.side, WEAR_CELL_M) };
        by.set(key, job);
        const members = Math.min(Math.max(s.is - g.ranks[0], 0), g.spec.size) * every, m = job.mass, cell = m.cellM, r = Math.max(reach, cell);
        const lane = Math.min(bodyWidthM(body) / cell, 1), share = (passes * members * lane * cell * cell) / (Math.PI * r * r), span = Math.ceil(r / cell);
        const ci = Math.floor((g.home[0] - m.x0) / cell), cj = Math.floor((g.home[1] - m.y0) / cell);
        for (let j = Math.max(cj - span, 0); j <= Math.min(cj + span, m.n - 1); j++) for (let i = Math.max(ci - span, 0); i <= Math.min(ci + span, m.n - 1); i++) {
          if (Math.hypot(m.x0 + (i + 0.5) * cell - g.home[0], m.y0 + (j + 0.5) * cell - g.home[1]) <= r) m.data[j * m.n + i] += share;
        }
      };
      for (let i = 0; i < own.length; i += every) {
        const g = own[i], reach = rangeReachM(g.spec, s.warmMs), shore = drinksADay(s) > 0 ? g.bank : null;
        // (The bank the group's drinking bouts go to, taken to the nearest drinking place of the square.)
        const bank = shore ? this.nearestWithin(this.banks, shore.at, Infinity) : null;
        if (bank) add(bank, g, reach, 2 * drinksADay(s) * DAYS_A_YEAR, 'drink');
        const rest = this.thickestWithin(rests, g.home, reach);
        if (rest) add(rest, g, reach, BLOCKS_A_DAY * DAYS_A_YEAR, 'rest');
        for (const [count, way] of [[s.moves.out, s.moves.outWay], [s.moves.into, s.moves.intoWay]] as [number, [number, number]][]) {
          const gate = count > 0 ? gates.get(gateEdgeOf(way)) : undefined;
          if (gate) add(gate, g, reach, (count * YEAR_MONTHS) / s.is, 'move');
        }
      }
      jobs.push(...by.values());
    }
    return jobs;
  }

  private nearestWithin(places: V2[], from: V2, reach: number): V2 | null {
    let best: V2 | null = null, d = reach;
    for (const p of places) { const e = Math.hypot(p[0] - from[0], p[1] - from[1]); if (e <= d) { best = p; d = e; } }
    return best;
  }

  /** The place of rest within `reach` of `from` whose cover is thickest (the nearest of equals). */
  private thickestWithin(places: Rest[], from: V2, reach: number): V2 | null {
    let best: V2 | null = null, cover = -1, d = Infinity;
    for (const p of places) {
      const e = Math.hypot(p.at[0] - from[0], p.at[1] - from[1]), c = p.cover;
      if (e <= reach && (c > cover || (c === cover && e < d))) { best = p.at; cover = c; d = e; }
    }
    return best;
  }

  // ---- the places ways meet ---------------------------------------------------------------------------------------

  /** Look at the square's liquid and cover, a row of points at a time, until `end` (ms of the page's clock); true once scanned. */
  private scanGround(end: number): boolean {
    const n = Math.floor(this.side / SCAN_M), stride = COVER_SCAN_M / SCAN_M, scan = (this.scan ??= { n, wet: new Uint8Array(n * n), cover: new Float32Array(n * n), row: 0 });
    for (; scan.row < n; scan.row++) {
      if (performance.now() > end) return false;
      for (let i = 0; i < n; i++) {
        const x = this.lattice.x0 + (i + 0.5) * SCAN_M, y = this.lattice.y0 + (scan.row + 0.5) * SCAN_M;
        scan.wet[scan.row * n + i] = +(this.nav.depthAt(x, y) >= OPEN_LIQUID_M);
        if (i % stride === 0 && scan.row % stride === 0) scan.cover[scan.row * n + i] = this.nav.canopyAt(x, y);
      }
    }
    return true;
  }

  /** The drinking places of the square: of the dry points next to open liquid, in each block of `PLACE_SPACING_M` the one whose
   * draw is least. */
  private drinkingPlaces(): V2[] {
    const { n, wet } = this.scan!, wetAt = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && wet[j * n + i] === 1;
    return this.leastDrawn(n, 320, (i, j) => !wetAt(i, j) && (wetAt(i + 1, j) || wetAt(i - 1, j) || wetAt(i, j + 1) || wetAt(i, j - 1))).map(p => p.at);
  }

  /** The places of rest of the square: of the dry points scanned for cover, in each block the one whose draw is least; each takes the
   * cover over it (as `passes`, to tell the thickest). */
  private restPlaces(): Rest[] {
    const { n, wet, cover } = this.scan!, stride = COVER_SCAN_M / SCAN_M;
    return this.leastDrawn(n, 330, (i, j) => i % stride === 0 && j % stride === 0 && wet[j * n + i] === 0).map(p => ({ at: p.at, cover: cover[p.j * n + p.i] }));
  }

  /** In each block of `PLACE_SPACING_M` the scanned point `keep` takes whose draw (stream `stream`) is least. */
  private leastDrawn(n: number, stream: number, keep: (i: number, j: number) => boolean): { at: V2; i: number; j: number }[] {
    const best = new Map<string, { at: V2; i: number; j: number; draw: number }>();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      if (!keep(i, j)) continue;
      const x = (i + 0.5) * SCAN_M, y = (j + 0.5) * SCAN_M, bx = Math.floor(x / PLACE_SPACING_M), by = Math.floor(y / PLACE_SPACING_M), key = `${bx}:${by}`;
      const draw = unit(this.sx * 64 + bx, this.sy * 64 + by, stream) + unit(i, j, stream + 1) * 1e-6;
      if (!best.has(key) || draw < best.get(key)!.draw) best.set(key, { at: [this.lattice.x0 + x, this.lattice.y0 + y], i, j, draw });
    }
    return [...best.values()];
  }

  /** The gates of the square by the edge they are on (`gateEdgeOf`): a point of each edge a neighbour lies past, the same for both
   * squares (it is the edge's own draw, moved to ground free of liquid); null while the ground at them is not read. */
  private gates(): Map<string, V2> | null {
    const out = new Map<string, V2>(), [w, h] = this.nav.squares;
    for (const [dx, dy, name] of NEIGHBOURS) {
      const nx = this.sx + dx, ny = this.sy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const gate = this.gateOn(dx, dy);
      if (gate === 'wait') return null;
      if (gate) out.set(name, gate);
    }
    return out;
  }

  /** The gate on the edge toward the neighbour (`dx`, `dy`): the point of the edge the pair's draw gives, or the nearest to it with
   * no liquid either side of the edge, moved `GATE_INSET_M` into the square; none where there is none near; `wait` while the ground
   * is not read there. */
  private gateOn(dx: number, dy: number): V2 | null | 'wait' {
    const { sx, sy, side } = this, vertical = dx !== 0, first = [Math.min(sx, sx + dx), Math.min(sy, sy + dy)];
    const frac = GATE_SPAN[0] + (GATE_SPAN[1] - GATE_SPAN[0]) * unit(first[0], first[1], vertical ? 301 : 302);
    const line = (vertical ? first[0] + 1 : first[1] + 1) * side, along = ((vertical ? sy : sx) + frac) * side;
    const place = (a: number, across: number): V2 => (vertical ? [line + across, a] : [a, line + across]);
    for (let k = 0; k * GATE_STEP_M <= GATE_SEARCH_M; k++) {
      for (const a of k === 0 ? [along] : [along - k * GATE_STEP_M, along + k * GATE_STEP_M]) {
        const sides = [place(a, -0.5), place(a, 0.5)];
        if (!sides.every(p => this.nav.known(p[0], p[1]))) return 'wait';
        if (sides.every(p => this.nav.depthAt(p[0], p[1]) <= 0)) return place(a, -(vertical ? dx : dy) * GATE_INSET_M);
      }
    }
    return null;
  }
}

/** The neighbours a square's edges lead to (east and south of it, then back), each the name `gateEdgeOf` gives its edge. */
const NEIGHBOURS: [number, number, string][] = [[1, 0, 'e'], [-1, 0, 'w'], [0, 1, 's'], [0, -1, 'n']];

/** The edge of its square a way `way` (a unit vector, east and south) leaves by: the one of its larger part. */
const gateEdgeOf = (way: [number, number]): string => (Math.abs(way[0]) >= Math.abs(way[1]) ? (way[0] > 0 ? 'e' : 'w') : way[1] > 0 ? 's' : 'n');
