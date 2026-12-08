// The groups of the slots of takers in a map's squares, each with a home of its own that stays as the members come and go
// (walk-group.ts), and who exists in them now. The takers' frames (herds.ts `slotTable`) say who stands in each square; where each
// goes is the group's timetable on the page's real clock. Every layer that shows animals (creatures.ts, herd-places.ts) reads the
// one timetable `timetableFor` makes for a frame, so a mark sits where the animal is drawn.
import { grazesAt, groupSize } from './walk-kinds';
import { WalkGroup, GroupSpec } from './walk-group';
import { lowbias, r2, unit } from './walk-seed';
import type { Nav, V2 } from './walk-types';
import type { SlotTable, SquareSlot, TakerCell, Takers } from './herds';
import { slotTable } from './herds';

/** The step of the draw that tells which animal a slot's groups are, from group to group (the golden ratio's fraction, which
 * spreads the draws evenly: Weyl 1916), the lengths between neighbours in a group, and the radius of a disc of unit area. */
const GROUP_STEP = 0.6180339887, SPACING_LENGTHS = 2.5, UNIT_DISC_RADIUS = 0.5641896;
/** A group's home is tried this many times along its sequence, each this many groups on, before it is left out (no dry home). */
const HOME_TRIES = 6, HOME_JUMP = 97;

/** The groups of a map's slots, made square by square as they are asked for. */
export class Timetable {
  /** The groups of each square made, and whether the ground there was known when they were (their homes are judged by it). */
  private groups = new Map<number, { list: WalkGroup[]; known: boolean }>();

  constructor(readonly table: SlotTable, private nav: Nav, readonly w: number, readonly cellM: number, private arrivedS: number, private fades: boolean) {}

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
    const list = (this.table.bySquare.get(sy * this.w + sx) ?? []).flatMap(slot => this.groupsOf(slot));
    for (const g of list) g.census.shownS = shownS;
    const made = { list, known };
    if (known) this.rebuilt++;
    this.groups.set(at, made);
    return made;
  }

  /** The groups of one slot of a square: its members in groups of the kind's size, each at a home of the square's sequence. */
  private groupsOf(s: SquareSlot): WalkGroup[] {
    const size = groupSize(s.keep), most = Math.max(s.was, s.is), out: WalkGroup[] = [];
    const sq = lowbias(s.sx, s.sy, 60 + s.row) & 0x7fffffff, shift: [number, number] = [unit(s.sx, s.sy, 61 + s.row), unit(s.sx, s.sy, 71 + s.row)];
    for (let k = 0; k * size < most; k++) {
      const first = (unit(sq, 0, 11) + GROUP_STEP * k) % 1 < s.share, animal = first ? s.first : s.second, shape = s.shapes[first ? 0 : 1];
      const adultM = s.adultM * shape, spec: GroupSpec = {
        sx: s.sx, sy: s.sy, side: this.cellM, slot: s.row, index: k, size, ranks: [k * size, (k + 1) * size], seed: [sq, k], range: s.range, animal,
        grazes: grazesAt(animal), spread: SPACING_LENGTHS * adultM * UNIT_DISC_RADIUS,
        adultKg: s.adultKg, adultM, youngM: s.youngM * shape, walkMs: s.walkMs, perMJ: s.perMJ, restW: s.restW,
      };
      const home = this.homeOf(s, k, shift, spec);
      if (!home) continue;
      const g = new WalkGroup(spec, this.nav, home, this.w);
      g.census = { was: s.was, is: s.is, youngWas: s.youngWas, youngIs: s.youngIs, arrivedS: this.arrivedS, fades: this.fades, shownS: -Infinity };
      out.push(g);
    }
    return out;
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
 * again with the same buffer: the same one (so every layer reads the same groups). It changes when the takers do, or the ground does (`nav.version`).
 * `nowS` is the real time the frame arrived at, s. */
let tableKept: { key: unknown[]; made: Timetable } | null = null;
export function timetableFor(source: Uint8Array, before: TakerCell[] | null, after: Takers, w: number, slots: number, month: number, cellM: number, nav: Nav, nowS: number): Timetable {
  const key = [source, month, nav, w, cellM];
  if (tableKept && tableKept.key.every((k, i) => k === key[i])) return tableKept.made;
  tableKept = { key, made: new Timetable(slotTable(before, after, w, slots, month, cellM), nav, w, cellM, nowS, before !== null) };
  return tableKept.made;
}
