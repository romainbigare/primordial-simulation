// The groups of the slots of takers in a map's squares, each with a home of its own that stays as the members come and go
// (walk-group.ts), and who exists in them now. The takers' frames (herds.ts `slotTable`) say who stands in each square; where each
// goes is the group's timetable on the page's real clock. Every layer that shows animals (walk-source.ts, herd-places.ts) reads the
// one timetable `timetableFor` makes for a frame, so a mark sits where the animal is drawn. A group is kept from frame to frame while
// its slot is in sight, so its day goes on as the world's counts change (walk-census.ts says how a change of the count shows).
import { Company, grazesAt, groupOf } from './walk-kinds';
import { WalkGroup } from './walk-group';
import { GroupSpec, stepDutyOf } from './walk-spec';
import { Census, Frame } from './walk-census';
import { TrailPlan } from './walk-trails';
import type { ShotTiles } from './walk-nav-shot';
import { lowbias, r2, unit } from '../seed';
import { Budget } from './walk-budget';
import type { Hole, Holes } from './walk-holes';
import type { Victim } from './walk-reach';
import { HERD_SLOTS } from '../layout';
import type { Nav, V2 } from './walk-types';
import type { SlotTable, SquareSlot } from '../herds';

/** The step of the draw that tells which animal a slot's groups are, from group to group (the golden ratio's fraction, which
 * spreads the draws evenly: Weyl 1916). */
const GROUP_STEP = 0.6180339887;
/** A group's home is tried this many times along its sequence, each this many groups on, before it is left out (no dry home). */
export const HOME_TRIES = 6;
const HOME_JUMP = 97;
/** The points of a square whose canopy tells how open its land is. */
const OPEN_POINTS = 4;
/** How many groups of the table before are entered in a square's lookup between two looks at the clock. */
const KEPT_CHUNK = 256;

/** The shift of the sequences of slot `s` in its square (seed.ts `r2`). */
const shiftOf = (s: Pick<SquareSlot, 'sx' | 'sy' | 'row'>): [number, number] => [unit(s.sx, s.sy, 61 + s.row), unit(s.sx, s.sy, 71 + s.row)];

/** The point, m from the map's corner, that try `j` of the home of group `k` of slot `s` stands at: along the square's and slot's own
 * sequence, so a group's home does not move as the groups before it come and go, and a mark that stands at a group's first try stands where
 * its bodies will. */
export function homeTry(s: Pick<SquareSlot, 'sx' | 'sy' | 'row'>, k: number, j: number, cellM: number): V2 {
  const [u, v] = r2(k + 1 + j * HOME_JUMP, shiftOf(s));
  return [(s.sx + u) * cellM, (s.sy + v) * cellM];
}

/** The first group of slot `s`, among its first `FIRST_GROUPS`, that is drawn as the animal the slot's first (`first`) or second is (a slot's groups
 * are told apart by the draw `Timetable.groupAt` makes; 0 where none is). */
export function firstGroupOf(s: Pick<SquareSlot, 'sx' | 'sy' | 'row' | 'share'>, first: boolean): number {
  const sq = lowbias(s.sx, s.sy, 60 + s.row) & 0x7fffffff;
  for (let k = 0; k < FIRST_GROUPS; k++) if (drawsFirst(s, sq, k) === first) return k;
  return 0;
}
const FIRST_GROUPS = 64;
/** Whether group `k` of slot `s`, whose draws are those of `sq`, is drawn as the slot's first animal. */
const drawsFirst = (s: Pick<SquareSlot, 'share'>, sq: number, k: number): boolean => (unit(sq, 0, 11) + GROUP_STEP * k) % 1 < s.share;

/** The key of a group among those of its square: its slot, its place in the slot's groups, the size of the groups and its animal. */
const groupKey = (row: number, index: number, size: number, animal: number): string => `${row}:${index}:${size}:${animal}`;

/** A slot's groups in one square: the members are split in groups of `size`, `count` of them, whose draws are those of `sq`. */
interface Lot { s: SquareSlot; company: Company; size: number; most: number; count: number; sq: number }
/** The groups of a square: those made, the slots they come from, how far the making has come (group `k` of slot `lot`), at which
 * smallest body (`least`), and the groups of the table before. */
interface Made { list: WalkGroup[]; known: boolean; lots: Lot[]; lot: number; k: number; least: number; kept: Map<string, WalkGroup>; have: Set<string>; before: WalkGroup[]; keptTo: number }
/** Whether the making of `made` has come to its end: every group of the table before looked up, every group of its lots made. */
const whole = (made: Made): boolean => made.keptTo >= made.before.length && made.lot >= made.lots.length;

/** The groups of a map's slots, made square by square as they are asked for. */
export class Timetable {
  /** The groups of each square made, and whether the ground there was known when they were (their homes are judged by it). */
  private groups = new Map<number, Made>();
  private before: Timetable | null;
  /** The time (ms of the page's clock) by which the groups of a frame are to be made; groups left over wait for the next frame. */
  private deadline = Infinity;
  /** Whether a square asked for still has groups to make. */
  building = false;
  /** What the groups' plans may take of a frame (`WalkGroup.settle`). */
  readonly budget: Budget;

  /** `before`: the table of the frame before, whose groups of a square this one's are made from (the groups go on); `holes`: the members tools named dead. */
  constructor(readonly table: SlotTable, private nav: Nav, readonly w: number, readonly cellM: number, before: Timetable | null, private arrivedS: number, planMs: number, private holes: Holes) {
    this.budget = new Budget(planMs);
    this.before = before?.nav === nav ? before : null;
    if (before) before.before = null;
  }

  /** A frame begins: it makes groups for no more than `ms` ms of the page's clock (groups to be made wait for the next frame). */
  startFrame(ms: number): void { this.deadline = performance.now() + ms; this.building = false; }

  /** The groups of square (sx, sy). With `drawn` the groups are those to be drawn: none while the ground of the square is not read
   * (its tile is asked for), then those made so far that are `least` m long or more (the rest in the frames after: `startFrame`);
   * without it, all the groups as far as they can be told (a mark of a herd far off). */
  groupsIn(sx: number, sy: number, drawn = false, least = 0): WalkGroup[] {
    const at = sy * this.w + sx, held = this.groups.get(at);
    if (!drawn) return (held ?? this.make(at, sx, sy, false)).list;
    if (!this.readable(sx, sy)) return [];
    const made = held?.known ? held : this.make(at, sx, sy, true);
    this.grow(made, least, this.deadline);
    return made.list;
  }

  /** The least body, m, down to which the groups of square (sx, sy) are all made on its ground read (those of the squares in sight
   * are, as long as they are drawn: `groupsIn` with `drawn`); Infinity where none are, or their making is under way. */
  madeDownTo(sx: number, sy: number): number {
    const made = this.groups.get(sy * this.w + sx);
    return made?.known && whole(made) ? made.least : Infinity;
  }

  /** How many times the groups of a square were all made on its ground read, down to a smaller body than before: the herds a mark
   * holds of it are stale (`HerdBadges.place`). */
  rebuilt = 0;

  /** Whether the ground of square (sx, sy) is read (asking asks for its tile). */
  readable(sx: number, sy: number): boolean { return this.nav.known((sx + 0.5) * this.cellM, (sy + 0.5) * this.cellM); }

  /** The ground around square (sx, sy) for the worker that settles its trails (null while a tile of it is not read). */
  shot(sx: number, sy: number): ShotTiles | null { return this.nav.shot(sx, sy); }

  /** What the ground has changed by (walk-nav.ts `changes`): the trails and paths are built from it. */
  get ground(): number { return this.nav.changes; }

  /** The plan of the ways of square (sx, sy) from its slots and the homes of its groups (walk-trails.ts). */
  trailPlan(sx: number, sy: number): TrailPlan {
    return new TrailPlan(sx, sy, this.cellM, this.nav, this.groupsIn(sx, sy), this.table.bySquare.get(sy * this.w + sx) ?? []);
  }

  private make(at: number, sx: number, sy: number, known: boolean): Made {
    const slots = this.table.bySquare.get(sy * this.w + sx) ?? [], lots = slots.map(slot => this.lotOf(slot, slots));
    const before = this.before?.groups.get(at)?.list ?? [];
    const made: Made = { list: [], known, lots, lot: 0, k: 0, least: Infinity, kept: new Map(), have: new Set(), before, keptTo: 0 };
    if (!known) this.grow(made, 0, Infinity);
    this.groups.set(at, made);
    return made;
  }

  /** Make the groups of `made` that are `least` m long or more, from where the making stands (from the start again where `least`
   * is smaller than before: the groups made are kept), until `deadline`. */
  private grow(made: Made, least: number, deadline: number): void {
    if (least < made.least) { made.least = least; made.lot = 0; made.k = 0; }
    const was = whole(made);
    for (; made.keptTo < made.before.length; made.keptTo++) {
      if (made.keptTo % KEPT_CHUNK === 0 && performance.now() > deadline) { this.building = true; return; }
      const g = made.before[made.keptTo];
      made.kept.set(groupKey(g.slot, g.spec.index, g.spec.size, g.spec.animal), g);
    }
    for (; made.lot < made.lots.length; made.lot++, made.k = 0) {
      const lot = made.lots[made.lot];
      for (; made.k < lot.count; made.k++) {
        if (performance.now() > deadline) { this.building = true; return; }
        const g = this.groupAt(lot, made.k, made.least, made, made.have);
        if (g) made.list.push(g);
      }
    }
    if (!was && made.known) this.rebuilt++;
  }

  /** The members `victims` (walk-reach.ts) are dead from real time `tS`, named by stroke `stroke`: each is gone at once (walk-census.ts `setNamed`) and its rank in its
   * cell's count a hole (walk-holes.ts). The members named, with their groups. */
  slay(victims: Victim[], tS: number, stroke: number): { group: WalkGroup; rank: number }[] {
    const named: { group: WalkGroup; rank: number }[] = [];
    for (const v of victims) {
      const slot = this.table.bySquare.get(v.sy * this.w + v.sx)?.find(s => s.cell === v.cell && s.slot === v.group % HERD_SLOTS && s.root === v.root);
      const group = slot && this.groupsIn(v.sx, v.sy).find(g => g.slot === slot.row && v.rank >= g.ranks[0] && v.rank < g.ranks[1]);
      if (!slot || !group) continue;
      this.holes.name(slot.cell, slot.slot, slot.root, v.rank * slot.squares + slot.at, tS, stroke);
      this.tell(group, slot);
      named.push({ group, rank: v.rank });
    }
    return named;
  }

  /** The holes `gone` (walk-holes.ts `undo`) are let go: the groups of their slots forget the names. */
  unname(gone: readonly Hole[]): void {
    for (const h of gone) {
      const lineage = this.table.slots.filter(s => s.cell === h.cell && s.slot === h.slot && s.root === h.root), slot = lineage.find(s => s.at === h.rank % (lineage[0]?.squares ?? 1));
      if (slot) for (const g of this.groupsIn(slot.sx, slot.sy)) if (g.slot === slot.row) this.tell(g, slot);
    }
  }

  /** Tell the census of group `g` of slot `s` which of its members the ledger names dead (and so forget those it names no more). */
  private tell(g: WalkGroup, s: SquareSlot): void {
    const named: [number, number][] = [];
    for (const h of this.holes.of(s.cell, s.slot, s.root)) {
      const rank = Math.floor(h.rank / s.squares);
      if (h.rank % s.squares === s.at && rank >= g.ranks[0] && rank < g.ranks[1]) named.push([rank - g.ranks[0], h.at]);
    }
    g.census.setNamed(named);
  }

  /** The constants of the groups of slot `s` in its square. */
  private lotOf(s: SquareSlot, slots: SquareSlot[]): Lot {
    const { company, size } = groupOf(s, this.openness(s.sx, s.sy, shiftOf(s)), this.preyOf(s, slots)), most = Math.max(s.top.was, s.top.is);
    return { s, company, size, most, count: Math.ceil(most / size), sq: lowbias(s.sx, s.sy, 60 + s.row) & 0x7fffffff };
  }

  /** How open the land of square (sx, sy) is, 0 (closed) to 1 (open): one minus the mean canopy at a few points of its sequence. */
  private openness(sx: number, sy: number, shift: [number, number]): number {
    let canopy = 0;
    for (let k = 0; k < OPEN_POINTS; k++) { const [u, v] = r2(k + 1, shift); canopy += this.nav.canopyAt((sx + u) * this.cellM, (sy + v) * this.cellM); }
    return 1 - Math.min(Math.max(canopy / OPEN_POINTS, 0), 1);
  }

  /** The heaviest prey, kg, that a taker of `s` can take among `slots` of its square: members of a slot that takes none, no heavier than
   * its strength times its own mass (none: 0). */
  private preyOf(s: SquareSlot, slots: SquareSlot[]): number {
    return slots.reduce((most, o) => (o !== s && o.is > 0 && o.strength <= 0 && o.adultKg <= s.strength * s.adultKg ? Math.max(most, o.adultKg) : most), 0);
  }

  /** Group `k` of `lot`: the group of the table before where it was (on ground read, only where its home is dry on it: one judged
   * before the ground was read may stand in a pond), or a new one (none: it is shorter than `least`, is made already, or has no
   * dry home). */
  private groupAt(lot: Lot, k: number, least: number, made: Made, have: Set<string>): WalkGroup | null {
    const { s, company, size, sq } = lot, ranks: [number, number] = [k * size, (k + 1) * size];
    const first = drawsFirst(s, sq, k), animal = first ? s.first : s.second, shape = s.shapes[first ? 0 : 1];
    const key = groupKey(s.row, k, size, animal);
    if (have.has(key)) return null;
    const adultM = s.adultM * shape, frame = this.frameOf(s, ranks, size), held = made.kept.get(key);
    if (held && (!made.known || this.dry(held.spec, held.home))) { held.refresh(s, this.budget); this.tell(held, s); held.census.set(frame, this.arrivedS); have.add(key); return held; }
    if (adultM < least) return null;
    const spec: GroupSpec = {
      sx: s.sx, sy: s.sy, side: this.cellM, slot: s.row, index: k, company, size, ranks, seed: [sq, k], range: s.range, animal, grazes: grazesAt(animal),
      stepDuty: stepDutyOf(s.strength > 0), adultKg: s.adultKg, adultM, youngM: s.youngM * shape, standM: s.standM, walkMs: s.walkMs, perMJ: s.perMJ, restW: s.restW,
    };
    const home = this.homeOf(s, k, spec);
    if (!home) return null;
    have.add(key);
    const group = new WalkGroup(spec, this.nav, home, this.w, new Census(frame), s, this.budget);
    this.tell(group, s);
    return group;
  }

  /** What the world's frame says of the members of slot `s` that a group of `ranks` holds: how many ranks (the holes in them count), how young,
   * and of those that went or came, how many walked to or from another cell. */
  private frameOf(s: SquareSlot, ranks: [number, number], size: number): Frame {
    const n = Math.min(Math.max(s.top.is - ranks[0], 0), size), drop = Math.max(s.top.was - s.top.is, 0), rise = Math.max(s.top.is - s.top.was, 0);
    return {
      n, young: s.youngIs, leaving: drop > 0 ? s.moves.out / drop : 0, leavingWay: s.moves.outWay, arriving: rise > 0 ? s.moves.into / rise : 0, arrivingWay: s.moves.intoWay,
    };
  }

  /** The home of group `k` of slot `s`: the first dry point of its tries along the square's R2 sequence (the sequence is the
   * square's and slot's: a group's home does not move as the groups before it come and go), or none. */
  private homeOf(s: SquareSlot, k: number, spec: GroupSpec): V2 | null {
    for (let j = 0; j < HOME_TRIES; j++) {
      const p = homeTry(s, k, j, this.cellM);
      if (this.dry(spec, p)) return p;
    }
    return null;
  }

  /** Whether point `p` may be the home of a group of `spec`: dry ground its adults stand on (no liquid at all over it). */
  private dry(spec: GroupSpec, p: V2): boolean {
    return !this.nav.wall({ kg: spec.adultKg, lengthM: spec.adultM, standM: 0, perMJ: spec.perMJ, walkMs: spec.walkMs, restW: spec.restW }, p[0], p[1]);
  }
}

/** The timetables the page asks for, one at a time: the one made for the takers `after` read from `source`, asked for again with the same
 * buffer, is the same one (so every layer reads the same groups). It changes when the takers do, or the ground does (`nav`), and its groups go on
 * from the table before. */
export class Timetables {
  private kept: { key: unknown[]; made: Timetable } | null = null;

  /** The timetable for the takers `source` (month `month`, map `w` squares across of `cellM` m, ground `nav`, the ways at `ways`), made at real time
   * `nowS` from the slots `slots` (herds.ts `slotTable`, made ahead in steps; asked only when the timetable is new) and the members `holes` names dead, its plans each frame taking
   * `planMs` ms at most (`Timetable.budget`). */
  of(source: Uint8Array, month: number, nav: Nav, w: number, cellM: number, ways: number, slots: () => SlotTable, nowS: number, holes: Holes, planMs = Infinity): Timetable {
    const key = [source, month, nav, w, cellM, ways];
    if (this.kept && this.kept.key.every((k, i) => k === key[i])) return this.kept.made;
    this.kept = { key, made: new Timetable(slots(), nav, w, cellM, this.kept?.made ?? null, nowS, planMs, holes) };
    return this.kept.made;
  }
}
