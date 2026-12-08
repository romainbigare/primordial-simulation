// The groups of the slots of takers in a map's squares, each with a home of its own that stays as the members come and go
// (walk-group.ts), and who exists in them now. The takers' frames (herds.ts `slotTable`) say who stands in each square; where each
// goes is the group's timetable on the page's real clock. Every layer that shows animals (creatures.ts, herd-places.ts) reads the
// one timetable `timetableFor` makes for a frame, so a mark sits where the animal is drawn. A group is kept from frame to frame while
// its slot is in sight, so its day goes on as the world's counts change (walk-census.ts says how a change of the count shows).
import { grazesAt, groupOf } from './walk-kinds';
import { WalkGroup } from './walk-group';
import { GroupSpec, stepsOf } from './walk-bouts';
import { Census, Frame } from './walk-census';
import { lowbias, r2, unit } from './walk-seed';
import type { Nav, V2 } from './walk-types';
import type { SlotTable, SquareSlot, TakerCell, Takers } from './herds';
import { slotTable } from './herds';

/** The step of the draw that tells which animal a slot's groups are, from group to group (the golden ratio's fraction, which
 * spreads the draws evenly: Weyl 1916). */
const GROUP_STEP = 0.6180339887;
/** A group's home is tried this many times along its sequence, each this many groups on, before it is left out (no dry home). */
const HOME_TRIES = 6, HOME_JUMP = 97;
/** The points of a square whose canopy tells how open its land is. */
const OPEN_POINTS = 4;

/** The groups of a map's slots, made square by square as they are asked for. */
export class Timetable {
  /** The groups of each square made, and whether the ground there was known when they were (their homes are judged by it). */
  private groups = new Map<number, { list: WalkGroup[]; known: boolean }>();
  private before: Timetable | null;

  /** `before`: the table of the frame before, whose groups of a square this one's are made from (the groups go on). */
  constructor(readonly table: SlotTable, private nav: Nav, readonly w: number, readonly cellM: number, before: Timetable | null, private arrivedS: number) {
    this.before = before?.nav === nav ? before : null;
    if (before) before.before = null;
  }

  /** The groups of square (sx, sy), in the order of its slots and their groups. With `drawnAt` (real time, s) the groups are those
   * to be drawn: none while the ground of the square is not read (its tile is asked for), then they show, fading in from that time;
   * without it, the groups as far as they can be told (a mark of a herd far off). */
  groupsIn(sx: number, sy: number, drawnAt?: number): WalkGroup[] {
    const at = sy * this.w + sx, held = this.groups.get(at);
    if (drawnAt === undefined) return (held ?? this.make(at, sx, sy, false, -Infinity)).list;
    if (!this.readable(sx, sy)) return [];
    if (held?.known) return held.list;
    return this.make(at, sx, sy, true, drawnAt).list;
  }

  /** How many squares were made again once their ground was read: the groups a mark holds of them are stale (`HerdBadges.place`). */
  rebuilt = 0;

  /** Whether the ground of square (sx, sy) is read (asking asks for its tile). */
  readable(sx: number, sy: number): boolean { return this.nav.known((sx + 0.5) * this.cellM, (sy + 0.5) * this.cellM); }

  private make(at: number, sx: number, sy: number, known: boolean, shownS: number): { list: WalkGroup[]; known: boolean } {
    const slots = this.table.bySquare.get(sy * this.w + sx) ?? [], list = slots.flatMap(slot => this.groupsOf(slot, slots));
    for (const g of list) g.shownS = shownS;
    const made = { list, known };
    if (known) this.rebuilt++;
    this.groups.set(at, made);
    return made;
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

  /** The groups of one slot of a square: its members in groups of the kind's size, each at a home of the square's sequence. */
  private groupsOf(s: SquareSlot, slots: SquareSlot[]): WalkGroup[] {
    const shift: [number, number] = [unit(s.sx, s.sy, 61 + s.row), unit(s.sx, s.sy, 71 + s.row)];
    const { company, size } = groupOf(s, this.openness(s.sx, s.sy, shift), this.preyOf(s, slots)), most = Math.max(s.was, s.is), out: WalkGroup[] = [];
    const sq = lowbias(s.sx, s.sy, 60 + s.row) & 0x7fffffff, kept = this.before?.groups.get(s.sy * this.w + s.sx)?.list ?? [];
    for (let k = 0; k * size < most; k++) {
      const first = (unit(sq, 0, 11) + GROUP_STEP * k) % 1 < s.share, animal = first ? s.first : s.second, shape = s.shapes[first ? 0 : 1], ranks: [number, number] = [k * size, (k + 1) * size];
      const frame = this.frameOf(s, ranks, size), held = kept.find(g => g.slot === s.row && g.spec.index === k && g.spec.size === size && g.spec.animal === animal);
      if (held) { held.refresh(s); held.census.set(frame, this.arrivedS); out.push(held); continue; }
      const adultM = s.adultM * shape, spec: GroupSpec = {
        sx: s.sx, sy: s.sy, side: this.cellM, slot: s.row, index: k, company, size, ranks, seed: [sq, k], range: s.range, animal, grazes: grazesAt(animal),
        ...stepsOf(s.strength > 0), adultKg: s.adultKg, adultM, youngM: s.youngM * shape, walkMs: s.walkMs, perMJ: s.perMJ, restW: s.restW,
      };
      const home = this.homeOf(s, k, shift, spec);
      if (home) out.push(new WalkGroup(spec, this.nav, home, this.w, new Census(frame), s));
    }
    return out;
  }

  /** What the world's frame says of the members of slot `s` that a group of `ranks` holds: how many, how young, and of those that
   * went or came, how many walked to or from another cell. */
  private frameOf(s: SquareSlot, ranks: [number, number], size: number): Frame {
    const n = Math.min(Math.max(s.is - ranks[0], 0), size), drop = Math.max(s.was - s.is, 0), rise = Math.max(s.is - s.was, 0);
    return {
      n, young: s.youngIs, leaving: drop > 0 ? s.moves.out / drop : 0, leavingWay: s.moves.outWay, arriving: rise > 0 ? s.moves.into / rise : 0, arrivingWay: s.moves.intoWay,
    };
  }

  /** The home of group `k` of slot `s`: the first dry point of its tries along the square's R2 sequence (the sequence is the
   * square's and slot's: a group's home does not move as the groups before it come and go), or none. */
  private homeOf(s: SquareSlot, k: number, shift: [number, number], spec: GroupSpec): V2 | null {
    const body = { kg: spec.adultKg, lengthM: spec.adultM, standM: 0, perMJ: spec.perMJ, walkMs: spec.walkMs, restW: spec.restW };
    for (let j = 0; j < HOME_TRIES; j++) {
      const [u, v] = r2(k + 1 + j * HOME_JUMP, shift), p: V2 = [(s.sx + u) * this.cellM, (s.sy + v) * this.cellM];
      if (!this.nav.wall(body, p[0], p[1])) return p;
    }
    return null;
  }
}

/** The timetable made for the takers `after` read from `source` (and `before`, the frame before; the month `month`), asked for
 * again with the same buffer: the same one (so every layer reads the same groups). It changes when the takers do, or the ground does (`nav.version`),
 * and its groups go on from the table before. */
let tableKept: { key: unknown[]; made: Timetable } | null = null;
export function timetableFor(source: Uint8Array, before: TakerCell[] | null, after: Takers, w: number, slots: number, month: number, cellM: number, nav: Nav, nowS: number): Timetable {
  const key = [source, month, nav, w, cellM];
  if (tableKept && tableKept.key.every((k, i) => k === key[i])) return tableKept.made;
  tableKept = { key, made: new Timetable(slotTable(before, after, w, slots, month, cellM), nav, w, cellM, tableKept?.made ?? null, nowS) };
  return tableKept.made;
}
