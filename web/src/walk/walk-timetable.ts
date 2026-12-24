// The groups of the slots of takers in a map's squares, each with a home of its own that stays as the members come and go
// (walk-homes.ts), and who exists in them now. The takers' frames of cells (herd-cells.ts) say who stands in each square; where each
// goes is the group's timetable on the page's real clock. A group exists only where its animals can be in view (`look`: the groups
// whose homes lie in the view's window grown by how far they go, walk-sight.ts), and never many more than can be drawn (walk-lots.ts
// `groupsFor`); whoever needs one other group asks for it by slot and place (`group`). Every layer that shows animals
// (walk-source.ts, herd-places.ts) reads the one timetable (`Timetables`), so a mark sits where the animal is drawn. A group is kept
// while it is in the window, over the frames of the world too, so its day goes on as the world's counts change (walk-census.ts says
// how a change of the count shows). A frame of the world changes only the squares whose slots are other objects (herd-cells.ts): a
// square's groups are told its new numbers then, and those of the other squares are left as they are.
import { WalkGroup } from './walk-group';
import type { GroupSpec } from './walk-spec';
import { Census, Frame } from './walk-census';
import { TRAIL_GROUPS, TRAIL_WALKED_MOST, TrailGroups, TrailPlan } from './walk-trails';
import { Box, Dry, firstHome, homesIn, inBox, shiftOf } from './walk-homes';
import { Lot, groupsFor, homeBody, lotOf, specOf } from './walk-lots';
import { Sight, grownBox } from './walk-sight';
import type { ShotTiles } from './walk-nav-shot';
import { r2 } from '../seed';
import { Budget } from './walk-budget';
import type { Hole } from './walk-holes';
import type { Victim } from './walk-reach';
import { HERD_SLOTS } from '../layout';
import type { Nav, V2 } from './walk-types';
import { SquareSlot, TakerCells, KillScene } from '../herd-cells';

/** The points of a square whose canopy tells how open its land is. */
const OPEN_POINTS = 4;
/** A group's key among those of its square is its slot's row times this and its place (more than any slot holds). */
const PLACES = 2 ** 22;

/** `g` where it is what `spec` makes its group: of as many members, of the same animal. */
const reusable = (g: WalkGroup | undefined, spec: GroupSpec): WalkGroup | null => (g && g.spec.size === spec.size && g.spec.animal === spec.animal ? g : null);
/** A square's groups that exist, the slots they were told, and what they were looked for by: the sight (`gen`), its window, the groups of
 * each slot's row looked among (`counts`), and the longest body left out as too short to be drawn. */
interface Square { slots: readonly SquareSlot[]; held: Map<number, WalkGroup>; gen: number; read: boolean; window: Box; counts: Map<number, number>; skipped: number }
const NO_HELD: readonly WalkGroup[] = [];

/** The groups of a map's slots: those a view looks at, and any one asked for. */
export class Timetable {
  private squares = new Map<number, Square>();
  private lots = new WeakMap<readonly SquareSlot[], Lot[]>();
  private sight: Sight | null = null;
  /** The frame the squares of the sight were listed from. */
  private listedFrom: TakerCells | null = null;
  private sights = 0;
  private found: WalkGroup[] = [];
  /** Grows when the groups that exist change: the herds a mark holds are stale then (herd-set.ts). */
  changes = 0;
  /** What the groups' plans may take of a frame (`WalkGroup.settle`). */
  readonly budget: Budget;
  /** Grows with each frame of the world taken up (`follow`). */
  revision = 0;
  readonly w: number;
  readonly cellM: number;

  /** `cells`: the takers' frame of cells; `arrivedS`: the real time it was taken up. */
  constructor(public cells: TakerCells, readonly nav: Nav, private arrivedS: number, planMs: () => number) {
    this.budget = new Budget(planMs);
    this.w = cells.map.w;
    this.cellM = cells.map.cellM;
  }

  /** Take up the frame of cells `cells` at real time `nowS`. */
  follow(cells: TakerCells, nowS: number): void {
    if (cells === this.cells) return;
    this.cells = cells;
    this.arrivedS = nowS;
    this.revision++;
  }

  /** The kills of the cells that hold `groups`, cell by cell. */
  kills(groups: readonly WalkGroup[]): KillScene[] {
    const ids = [...new Set(groups.map(g => this.cells.cellAt(g.square)))].filter(id => id >= 0).sort((a, b) => a - b);
    return ids.flatMap(id => this.cells.cell(id)?.kills ?? []);
  }

  /** The groups whose animals can be in `view` (m from the map's corner), of bodies `least` m long or more, about `bodiesMost` bodies
   * of a slot in view at most; of the squares past the view only where all the squares looked in are `squaresMost` at most (the walk's
   * ground is kept for no more). A square whose ground is not read gives none (`waiting`; its tile is asked for). The same list while
   * nothing changes. */
  look(view: Box, least: number, bodiesMost: number, squaresMost: number): readonly WalkGroup[] {
    let changed = false;
    if (!this.sight || this.sight.stale(view, least, bodiesMost)) {
      this.sight = new Sight(++this.sights, view, least, bodiesMost);
      this.listedFrom = null;
      changed = true;
    }
    const sight = this.sight;
    if (this.listedFrom !== this.cells) {
      this.listedFrom = this.cells;
      const squares = this.squaresOf(view, sight.window, squaresMost), keep = new Set(squares);
      changed ||= squares.length !== sight.squares.length || squares.some((at, i) => at !== sight.squares[i]);
      sight.squares = squares;
      for (const at of this.squares.keys()) if (!keep.has(at)) this.squares.delete(at);
    }
    sight.waiting.length = 0;
    for (const at of sight.squares) {
      const read = this.readable(at % this.w, Math.floor(at / this.w)), square = this.squares.get(at);
      if (!read) sight.waiting.push(at);
      if (read && (square?.gen !== sight.gen || square.slots !== this.cells.square(at))) { this.search(at, sight); changed = true; }
      else if (square && square.read !== read) { square.read = read; changed = true; }
    }
    if (changed) {
      this.found = sight.squares.flatMap(at => this.heldAt(at));
      this.changes++;
    }
    return this.found;
  }

  /** The squares (row by row) of the last view looked at whose ground is not read. */
  get waiting(): readonly number[] { return this.sight?.waiting ?? []; }

  /** The groups that exist in square (`sx`, `sy`), on its ground read. */
  heldIn(sx: number, sy: number): readonly WalkGroup[] { return this.heldAt(sy * this.w + sx); }

  private heldAt(at: number): readonly WalkGroup[] {
    const square = this.squares.get(at);
    return square?.read && this.cells.holdsSquare(at, square.slots) ? [...square.held.values()] : NO_HELD;
  }

  /** How many groups exist. */
  get held(): number {
    let n = 0;
    for (const square of this.squares.values()) n += square.held.size;
    return n;
  }

  /** Group `k` of slot `s`, the one that exists or one made for the asking (none: the slot has no such group, or it has no dry home). */
  group(s: SquareSlot, k: number): WalkGroup | null {
    const lot = this.lotFor(s);
    if (!lot || k < 0 || k >= lot.count) return null;
    const home = firstHome(s, k, this.cellM, this.dryOf(lot));
    return home && this.make(lot, k, home);
  }

  /** The group of slot `s` that holds rank `rank` of its square. */
  groupOfRank(s: SquareSlot, rank: number): WalkGroup | null {
    const lot = this.lotFor(s);
    return lot ? this.group(s, Math.floor(rank / lot.size)) : null;
  }

  /** The groups of slot `s` whose animals can be in `box`, about `bodiesMost` bodies in it at most. */
  near(s: SquareSlot, box: Box, bodiesMost: number): WalkGroup[] {
    const lot = this.lotFor(s), out: WalkGroup[] = [];
    if (!lot) return out;
    const k = groupsFor(lot, (box[2] - box[0]) * (box[3] - box[1]), this.cellM * this.cellM, bodiesMost);
    homesIn(s, k, this.cellM, grownBox(box, lot.roamM), null, this.dryOf(lot), (i, home) => out.push(this.make(lot, i, home)));
    return out;
  }

  /** An even share of the groups of slot `s`, the same wherever one looks, for its trails (walk-trails.ts): every few-th of the
   * first `TRAIL_GROUPS` with a dry home, `TRAIL_WALKED_MOST` at most. */
  sample(s: SquareSlot): TrailGroups {
    const lot = this.lotFor(s);
    if (!lot) return { groups: NO_HELD, each: 0 };
    const first = Math.min(lot.count, TRAIL_GROUPS), homes: [number, V2][] = [], dry = this.dryOf(lot);
    for (let k = 0; k < first; k++) {
      const home = firstHome(s, k, this.cellM, dry);
      if (home) homes.push([k, home]);
    }
    const every = Math.max(Math.ceil(homes.length / TRAIL_WALKED_MOST), 1);
    return { groups: homes.filter((_, i) => i % every === 0).map(([k, home]) => this.make(lot, k, home)), each: (every * lot.count) / first };
  }

  /** Whether the ground of square (sx, sy) is read (asking asks for its tile). */
  readable(sx: number, sy: number): boolean { return this.nav.known((sx + 0.5) * this.cellM, (sy + 0.5) * this.cellM); }

  /** The ground around square (sx, sy) for the worker that settles its trails (null while a tile of it is not read). */
  shot(sx: number, sy: number): ShotTiles | null { return this.nav.shot(sx, sy); }

  /** What the ground has changed by (walk-nav.ts `changes`): the trails and paths are built from it. */
  get ground(): number { return this.nav.changes; }

  /** The plan of the ways of square (sx, sy) from its slots and the homes of its groups (walk-trails.ts). */
  trailPlan(sx: number, sy: number): TrailPlan {
    return new TrailPlan(sx, sy, this.cellM, this.nav, s => this.sample(s), this.cells.square(sy * this.w + sx));
  }

  /** The squares of `view`, then those past it whose slots' groups may reach `window`, all of them `most` at most (else the view's alone). */
  private squaresOf(view: Box, window: Box, most: number): number[] {
    const side = this.cellM, south = this.nav.squares[1] - 1;
    const span = (box: Box) => [Math.max(Math.floor(box[0] / side), 0), Math.max(Math.floor(box[1] / side), 0), Math.min(Math.floor(box[2] / side), this.w - 1), Math.min(Math.floor(box[3] / side), south)];
    const [x0, y0, x1, y1] = span(view), inView: number[] = [], past: number[] = [];
    for (let sy = y0; sy <= y1; sy++) for (let sx = x0; sx <= x1; sx++) inView.push(sy * this.w + sx);
    if (inView.length >= most) return inView;
    // (No group goes farther than a square from its home.)
    const [a0, b0, a1, b1] = span(grownBox(window, side));
    for (let sy = b0; sy <= b1; sy++) {
      for (let sx = a0; sx <= a1; sx++) {
        if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) continue;
        const slots = this.cells.square(sy * this.w + sx);
        // (The largest herds the slot may keep, on any land: the ground there may not be read.)
        const roam = slots.reduce((r, s) => Math.max(r, lotOf(s, 1).roamM), -Infinity), box = grownBox(window, roam);
        if (box[0] < (sx + 1) * side && box[2] > sx * side && box[1] < (sy + 1) * side && box[3] > sy * side) past.push(sy * this.w + sx);
      }
    }
    return inView.length + past.length <= most ? [...inView, ...past] : inView;
  }

  /** The groups of square `at` whose homes lie in `sight`'s window grown by how far they go. Those that exist stay, and what the
   * search before told is not judged again: a pan looks only at what the window newly covers. */
  private search(at: number, sight: Sight): void {
    const slots = this.cells.square(at), last = this.squares.get(at), was = last && last.slots === slots && last.skipped < sight.least ? last : null;
    const square: Square = { slots, held: new Map(), gen: sight.gen, read: true, window: sight.window, counts: new Map(), skipped: was?.skipped ?? -Infinity };
    for (const lot of this.lotsAt(at)) {
      const longest = Math.max(lot.bodies[0].lengthM, lot.bodies[1].lengthM);
      if (longest < sight.least) { square.skipped = Math.max(square.skipped, longest); continue; }
      const count = groupsFor(lot, sight.areaM2, this.cellM * this.cellM, sight.bodiesMost), box = grownBox(sight.window, lot.roamM);
      const keep = (k: number, group: () => WalkGroup): void => {
        const length = homeBody(lot, k).lengthM;
        if (length < sight.least) square.skipped = Math.max(square.skipped, length);
        else square.held.set(lot.s.row * PLACES + k, group());
      };
      const known = was && { box: grownBox(was.window, lot.roamM), count: was.counts.get(lot.s.row) ?? 0 };
      for (const g of known ? was!.held.values() : []) if (g.slot === lot.s.row && g.spec.index < count && inBox(box, g.home[0], g.home[1])) keep(g.spec.index, () => g);
      homesIn(lot.s, count, this.cellM, box, known, this.dryOf(lot), (k, home) => keep(k, () => this.make(lot, k, home)));
      square.counts.set(lot.s.row, count);
    }
    this.squares.set(at, square);
    sight.skippedM = Math.max(sight.skippedM, square.skipped);
  }

  /** The slots' lots of square `at`, kept once its ground is read (how open the land is tells the size of a herd). */
  private lotsAt(at: number): Lot[] {
    const slots = this.cells.square(at), kept = this.lots.get(slots);
    if (kept) return kept;
    const lots = slots.map(s => lotOf(s, this.openness(s)));
    if (this.readable(at % this.w, Math.floor(at / this.w))) this.lots.set(slots, lots);
    return lots;
  }

  private lotFor(s: SquareSlot): Lot | undefined { return this.lotsAt(s.sy * this.w + s.sx).find(lot => lot.s.row === s.row); }

  /** Group `k` of `lot` with its home at `home`: the one that exists, told the numbers of its square's slots where those are other ones
   * than it was told, if its home is dry still (one judged before the ground was read may stand in a pond); else a new one. */
  private make(lot: Lot, k: number, home: V2): WalkGroup {
    const { s, size } = lot, at = s.sy * this.w + s.sx, key = s.row * PLACES + k, spec = specOf(lot, k, this.cellM);
    const square = this.squares.get(at), old = reusable(square?.held.get(key), spec);
    if (old && square!.slots === this.cells.square(at)) return old;
    const frame = this.frameOf(s, spec.ranks, size);
    if (old && this.dryOf(lot)(k, old.home[0], old.home[1])) {
      old.refresh(s, this.budget);
      this.tell(old, s);
      old.census.set(frame, this.arrivedS);
      return old;
    }
    const group = new WalkGroup(spec, this.nav, home, lot.roamM, this.w, new Census(frame), s, this.budget);
    if (this.cells.holes.any) this.tell(group, s);
    return group;
  }

  /** What may be a home of `lot`'s groups: dry ground its adults stand on (no liquid at all over it). */
  private dryOf(lot: Lot): Dry { return (k, x, y) => !this.nav.wall(homeBody(lot, k), x, y); }

  /** The members `victims` (walk-reach.ts) are dead from real time `tS`, named by stroke `stroke`: each is gone at once (walk-census.ts `setNamed`) and its rank in its
   * cell's count a hole (walk-holes.ts). The members named, with their groups. */
  slay(victims: Victim[], tS: number, stroke: number): { group: WalkGroup; rank: number }[] {
    const named: { group: WalkGroup; rank: number }[] = [];
    for (const v of victims) {
      const slot = this.cells.square(v.sy * this.w + v.sx).find(s => s.cell === v.cell && s.slot === v.group % HERD_SLOTS && s.root === v.root);
      const group = slot && this.groupOfRank(slot, v.rank);
      if (!slot || !group) continue;
      this.cells.holes.name(slot.cell, slot.slot, slot.root, v.rank * slot.squares + slot.at, tS, stroke);
      this.tell(group, slot);
      named.push({ group, rank: v.rank });
    }
    return named;
  }

  /** The holes `gone` (walk-holes.ts `undo`) are let go: the groups that exist of their slots forget the names (one made later is
   * told as it is made). */
  unname(gone: readonly Hole[]): void {
    for (const h of gone) {
      const lineage = (this.cells.cell(h.cell)?.slots ?? []).filter(s => s.slot === h.slot && s.root === h.root), slot = lineage.find(s => s.at === h.rank % (lineage[0]?.squares ?? 1));
      if (!slot) continue;
      for (const g of this.squares.get(slot.sy * this.w + slot.sx)?.held.values() ?? []) if (g.slot === slot.row) this.tell(g, slot);
    }
  }

  /** Tell the census of group `g` of slot `s` which of its members the ledger names dead (and so forget those it names no more). */
  private tell(g: WalkGroup, s: SquareSlot): void {
    const named: [number, number][] = [];
    for (const h of this.cells.holes.of(s.cell, s.slot, s.root)) {
      const rank = Math.floor(h.rank / s.squares);
      if (h.rank % s.squares === s.at && rank >= g.ranks[0] && rank < g.ranks[1]) named.push([rank - g.ranks[0], h.at]);
    }
    g.census.setNamed(named);
  }

  /** What the world's frame says of the members of slot `s` that a group of `ranks` holds: how many ranks (the holes in them count), how young,
   * and of those that went or came, how many walked to or from another cell. */
  private frameOf(s: SquareSlot, ranks: [number, number], size: number): Frame {
    const n = Math.min(Math.max(s.top.is - ranks[0], 0), size), drop = Math.max(s.top.was - s.top.is, 0), rise = Math.max(s.top.is - s.top.was, 0);
    return {
      n, young: s.youngIs, leaving: drop > 0 ? s.moves.out / drop : 0, leavingWay: s.moves.outWay, arriving: rise > 0 ? s.moves.into / rise : 0, arrivingWay: s.moves.intoWay,
    };
  }

  /** How open the land of the square of `s` is, 0 (closed) to 1 (open): one minus the mean canopy at a few points of its sequence. */
  private openness(s: SquareSlot): number {
    let canopy = 0;
    for (let k = 0; k < OPEN_POINTS; k++) { const [u, v] = r2(k + 1, shiftOf(s)); canopy += this.nav.canopyAt((s.sx + u) * this.cellM, (s.sy + v) * this.cellM); }
    return 1 - Math.min(Math.max(canopy / OPEN_POINTS, 0), 1);
  }
}

/** The timetable the page asks for: one for as long as the ground is the same, following the takers' frames of cells, so every layer reads
 * the same groups. */
export class Timetables {
  private kept: Timetable | null = null;

  /** How many groups exist (the debug log's). */
  get held(): number { return this.kept?.held ?? 0; }

  /** The timetable over the ground `nav` for the frame of cells `cells`, asked at real time `nowS`, its work each frame taking `planMs()`
   * ms at most (`Timetable.budget`). */
  of(cells: TakerCells, nav: Nav, nowS: number, planMs: () => number = () => Infinity): Timetable {
    if (this.kept?.nav !== nav) this.kept = new Timetable(cells, nav, nowS, planMs);
    this.kept.follow(cells, nowS);
    return this.kept;
  }

  /** Let the timetable go (a new world). */
  clear(): void { this.kept = null; }
}
