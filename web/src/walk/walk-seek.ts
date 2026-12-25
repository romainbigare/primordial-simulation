// What the player asks the walk to find (take-me.ts): the hunt of the largest prey (walk-chases.ts `wished`), the group that drinks
// first, the largest herd. Each is a search over the whole island in steps: it asks the clock and the takers' numbers first, which need
// no ground, then reads the ground of one square at a time, the likeliest first, the nearer of equals before. A step is given the real
// time it is done at and yields true while it waits for a square's ground.
import { Activity, Nav, V2 } from './walk-types';
import { Company, drinksADay, groupOf } from './walk-kinds';
import { standEndOf } from './walk-observe';
import { Day } from './walk-day';
import { keyPlace } from './walk-track';
import { lotSeedOf } from './walk-lots';
import type { Chases, Hunt } from './walk-chases';
import type { Timetable } from './walk-timetable';
import type { SquareSlot } from '../herd-cells';

/** A drink is found where its stand begins this soon at most, and has this long to go at least, real s. */
const DRINK_WAIT_S = 60, DRINK_LEFT_S = 10;
/** The first groups of each slot whose clocks are asked for a drink, and the groups whose ground is read for one, at most. */
const CLOCK_GROUPS = 32, DRINKS_TRIED = 200;

/** A search in steps (`T`: what it finds). */
export type Seek<T> = Generator<boolean | void, T, number>;
/** A group to look at: its name, where it is to be seen, m from the map's corner, how far its bodies spread, m, and an adult's length. */
export interface Seen { id: number; at: V2; wideM: number; lengthM: number }

/** The slots of the whole island, each with how far the middle of its square is from `mid`. */
function slotsOf(table: Timetable, mid: V2): { s: SquareSlot; away: number }[] {
  const out: { s: SquareSlot; away: number }[] = [];
  for (let sy = 0; sy < table.cells.map.h; sy++) {
    for (let sx = 0; sx < table.w; sx++) {
      const away = Math.hypot((sx + 0.5) * table.cellM - mid[0], (sy + 0.5) * table.cellM - mid[1]);
      for (const s of table.cells.square(sy * table.w + sx)) out.push({ s, away });
    }
  }
  return out;
}

/** The hunt of the largest prey that can be a scene now, `not` passed over (walk-chases.ts `wished`). */
export function* seekHunt(table: Timetable, chases: Chases, nav: Nav, mid: V2, not: string): Seek<Hunt | null> {
  yield;
  const prey = new Map<string, number>(), away = (sx: number, sy: number) => Math.hypot((sx + 0.5) * table.cellM - mid[0], (sy + 0.5) * table.cellM - mid[1]);
  for (const { s } of slotsOf(table, mid)) prey.set(`${s.sx}:${s.sy}:${s.row}`, s.adultKg);
  const kills = table.cells.readings.now.takers.cells.flatMap(c => table.cells.cell(c.cell)?.kills ?? []);
  const kg = (k: (typeof kills)[number]) => prey.get(`${k.sx}:${k.sy}:${k.preyRow}`) ?? 0;
  kills.sort((a, b) => kg(b) - kg(a) || away(a.sx, a.sy) - away(b.sx, b.sy));
  return yield* chases.wished(table, kills, nav, not);
}

/** The group whose next stand at the water comes first, one standing there now before all, the nearest of those; none where no group
 * drinks within `DRINK_WAIT_S`. `not` is passed over. */
export function* seekDrink(table: Timetable, mid: V2, not: number): Seek<Seen | null> {
  let t = yield;
  const asks: { s: SquareSlot; k: number; boutAt: number; away: number }[] = [];
  for (const { s, away } of slotsOf(table, mid)) {
    const drinks = drinksADay(s);
    if (drinks <= 0 || s.walkMs <= 0) continue;
    for (let k = 0; k < Math.min(CLOCK_GROUPS, s.is); k++) {
      const day = new Day({ adultKg: s.adultKg, seed: [lotSeedOf(s), k] }), now = day.slotAt(t);
      for (const n of [now, now + 1]) if (day.startOf(n) <= t + DRINK_WAIT_S && day.drinkBout(n, drinks)) asks.push({ s, k, boutAt: Math.max(day.startOf(n), t), away });
    }
  }
  asks.sort((a, b) => a.away - b.away || a.boutAt - b.boutAt);
  let best: Seen | null = null, soonest = Infinity, tried = 0;
  for (const a of asks) {
    if (soonest <= 0 || tried >= DRINKS_TRIED) break;
    while (!table.readable(a.s.sx, a.s.sy)) t = yield true;
    const g = table.group(a.s, a.k);
    if (!g || g.id === not || g.census.shown <= 0) continue;
    const plan = g.planAt(Math.max(a.boutAt, t));
    tried++;
    t = yield;
    if (plan.activity !== Activity.Drink) continue;
    const wait = Math.max(plan.start + plan.travelS - t, 0);
    if (wait <= DRINK_WAIT_S && wait < soonest && standEndOf(plan) - t - wait >= DRINK_LEFT_S) {
      soonest = wait;
      // (A drinker's own place: a large group's stand is spread along the bank, far wider than a close view.)
      best = { id: g.id, at: keyPlace(g.keyOf(g.ranks[0], t + wait), t + wait), wideM: 2 * g.reachM, lengthM: g.spec.adultM };
    }
  }
  return best;
}

/** The largest herd of an animal one can see (a slot of takers holds no other), the nearest of equals; `not` is passed over. */
export function* seekHerd(table: Timetable, mid: V2, not: number): Seek<Seen | null> {
  let t = yield;
  // (A herd is largest on open land: that bounds what its ground can make it, so the search ends where no bound beats the best.)
  const asks = slotsOf(table, mid).flatMap(({ s, away }) => {
    const { company, size } = groupOf(s, 1, s.preyKg);
    return company === Company.Herd && s.is > 1 ? [{ s, away, most: Math.min(size, s.is) }] : [];
  });
  asks.sort((a, b) => b.most - a.most || a.away - b.away);
  let best: Seen | null = null, members = 1;
  for (const a of asks) {
    if (a.most <= members) break;
    while (!table.readable(a.s.sx, a.s.sy)) t = yield true;
    const g = table.group(a.s, 0);
    t = yield;
    if (!g || g.id === not || g.census.shown <= members) continue;
    members = g.census.shown;
    best = { id: g.id, at: g.settle(t) ? g.middleAt(t) : g.home, wideM: 2 * g.reachM, lengthM: g.spec.adultM };
  }
  return best;
}
