// The layout of the herds' signs (signs.ts): for a zoom by doublings, the herds gathered into badges where their animals are too small to
// see, and the herds ringed where they are wide enough on the screen. It is made a few herds at a frame (`Layouter.next`), so a world of
// tens of thousands of herds does not stop the page (signs.ts runs it as a task of the schedule).
import type { Herd } from './herd-places';

/** The side of a square of the map whose herds of one animal are first gathered together, css px at the zoom the marks
 * are laid out for; then gatherings of one animal whose middles lie closer than `MERGE_PX` are gathered into one badge,
 * the largest first; and no two badges of any animals stand closer than `APART_PX`. */
const GATHER_PX = 48, MERGE_PX = 96;
/** No two badges (and no two riders) of any animals stand closer than this, css px. */
export const APART_PX = 44;
/** The space between badges is a whole number of these, css px, so a screen that changes a little (a window dragged) does not lay the signs out again. */
const APART_STEP_PX = 16;
/** About this many badges show on one screen at most: no two stand closer than the side of a square of the screen's area over this (`apartFor`). */
export const SIGNS_ON_SCREEN = 12;
/** A herd of a group whose animals are long enough to be seen from this many css px is not badged: its animals show. */
export const SEEN_FROM_PX = 8;
/** A herd is ringed in place of a badge where its radius takes this many css px. */
export const RING_FROM_PX = 16;
/** The layout takes this many ms of a frame at most (the rest waits for the next frame), the clock looked at every `LAYOUT_CHUNK` herds. */
const LAYOUT_BUDGET_MS = 3, LAYOUT_CHUNK = 64;

/** Herds of one animal gathered into one badge: where it stands, map squares from the map's corner (while gathering, the
 * sums of x and y by members; once laid out, its largest herd's place, which is on the ground the herd stands on where a mean
 * could fall in a lake between them), its members, its animal, and whether it shows its members, and its largest herd and
 * that herd's place, map squares. */
export interface Gathered { x: number; y: number; members: number; animal: number; lead: Herd; leadAt: [number, number]; counted?: boolean }

/** The marks laid out for the zoom of `level` (the log2 of css px a square): the badges, in the order they are shown
 * (`spread`), and the herds ringed; of the herds `herds` and the animal `chosen`. */
export interface Layout { level: number; herds: Herd[]; chosen: number; apart: number; badges: Gathered[]; ringed: Herd[] }

/** A grid of side `reach` over places (map squares), to find what stands within `reach` of a place. */
class Near<T extends { x: number; y: number }> {
  private cells = new Map<string, T[]>();
  constructor(private reach: number, private at: (t: T) => [number, number]) {}
  /** The first held thing within `reach` of (x, y) that `fits`. */
  find(x: number, y: number, fits: (t: T) => boolean): T | undefined {
    const [cx, cy] = [Math.floor(x / this.reach), Math.floor(y / this.reach)];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const t = this.cells.get(`${cx + i},${cy + j}`)?.find(t => { const [tx, ty] = this.at(t); return Math.hypot(tx - x, ty - y) < this.reach && fits(t); });
        if (t) return t;
      }
    }
    return undefined;
  }
  /** Hold `t`, at (x, y). */
  add(t: T, x: number, y: number): void {
    const key = `${Math.floor(x / this.reach)},${Math.floor(y / this.reach)}`;
    const held = this.cells.get(key);
    if (held) held.push(t); else this.cells.set(key, [t]);
  }
}

/** How far apart (css px) no two badges stand on a screen of `w` by `h` css px: so no more than about `SIGNS_ON_SCREEN` show at once. */
export function apartFor(w: number, h: number): number { return Math.max(APART_PX, Math.round(Math.sqrt((w * h) / SIGNS_ON_SCREEN) / APART_STEP_PX) * APART_STEP_PX); }

/** Gatherings `g` (their places as sums by members) gathered again so no two of one animal lie closer than `reach`: each,
 * the largest first, joins a kept one of its animal within reach of where that was first kept, else is kept; the kept
 * ones, largest first, each at its largest herd. */
function merged(g: Gathered[], reach: number): Gathered[] {
  const kept: Gathered[] = [], near = new Near<Gathered>(reach, k => [k.x / k.members, k.y / k.members]);
  for (const a of g.sort((p, q) => q.members - p.members)) {
    const [x, y] = [a.x / a.members, a.y / a.members];
    const to = near.find(x, y, k => k.animal === a.animal);
    if (!to) { kept.push(a); near.add(a, x, y); continue; }
    to.x += a.x; to.y += a.y; to.members += a.members;
    if (a.lead.members > to.lead.members) { to.lead = a.lead; to.leadAt = a.leadAt; }
  }
  return kept.map(k => ({ ...k, x: k.leadAt[0], y: k.leadAt[1] }));
}

/** Badges `b` (largest first) in the order they are shown, so each animal shows: those of the animal `chosen` first, then the largest of each animal, then
 * the second of each, and so on, each step largest first; but none closer than `apart` to one before it. A badge left out for standing too close to a
 * kept one is counted into it (its members are added; where it is the larger of the two the kept sign takes its animal, its largest herd and its place, so
 * the sign stands for the most of what it holds), unless the kept one is of the animal `chosen`. */
function spread(b: Gathered[], apart: number, chosen: number): Gathered[] {
  const rank = new Map<number, number>(), ranked = b.map(g => { const r = g.animal === chosen ? -1 : rank.get(g.animal) ?? 0; if (r >= 0) rank.set(g.animal, r + 1); return { g, r }; });
  ranked.sort((p, q) => p.r - q.r || q.g.members - p.g.members);
  const kept: Gathered[] = [], near = new Near<Gathered>(apart, g => [g.x, g.y]), size = new Map<Gathered, number>();
  for (const { g } of ranked) {
    const to = near.find(g.x, g.y, () => true);
    if (!to) { kept.push(g); near.add(g, g.x, g.y); size.set(g, g.members); continue; }
    const biggest = size.get(to)!;
    to.members += g.members;
    if (g.members > biggest && to.animal !== chosen) { to.animal = g.animal; to.lead = g.lead; size.set(to, g.members); }
  }
  return kept;
}

/** The layouts of the herds, one at a time: the last made, and the one under way. */
export class Layouter {
  /** The layout last made (none before the first, and after `clear`). */
  layout: Layout | null = null;
  private laying: { level: number; herds: Herd[]; chosen: number; apart: number; next: number; gathered: Map<string, Gathered>; ringed: Herd[] } | null = null;

  /** Whether a layout is under way (the map draws again until it is made). */
  get building(): boolean { return this.laying !== null; }

  /** Put the layouts away. */
  clear(): void { this.layout = null; this.laying = null; }

  /** The marks laid out for the zoom of `level`, on a map of `cellM` m squares (kept while the level, the herds, the animal chosen and `apart`, css px, the least space between two badges, stay): the herds gathered where they stand (`at`: the middle of a herd, m from the map's corner) as they are laid out, a few at a
   * frame. While it is made the layout before is kept (none after `clear`). */
  next(level: number, cellM: number, herds: Herd[], chosen: number, at: (d: Herd) => [number, number], apart: number): Layout | null {
    const l = this.layout;
    if (l && l.level === level && l.herds === herds && l.chosen === chosen && l.apart === apart) return l;
    let b = this.laying;
    if (!b || b.level !== level || b.herds !== herds || b.chosen !== chosen || b.apart !== apart) b = this.laying = { level, herds, chosen, apart, next: 0, gathered: new Map(), ringed: [] };
    const s = 2 ** level, mpp = cellM / s, until = performance.now() + LAYOUT_BUDGET_MS;
    while (b.next < b.herds.length && (b.next % LAYOUT_CHUNK !== 0 || performance.now() < until)) {
      const d = b.herds[b.next++];
      // (Only a herd of a group, whose animals are drawn once they are long enough, gives way to them: a herd of a slot, whose group is not made,
      // keeps its badge however near. A herd of the chosen kind keeps its ring however near, so the herd Find flew to stays marked.)
      if (d.group) {
        const seen = d.length / mpp >= SEEN_FROM_PX;
        if (seen && d.animal !== chosen) continue;
        if (seen || d.radius / mpp >= RING_FROM_PX) { b.ringed.push(d); continue; }
      }
      const [x, y] = at(d).map(v => v / cellM);
      const key = `${d.animal},${Math.floor((x * s) / GATHER_PX)},${Math.floor((y * s) / GATHER_PX)}`;
      const g = b.gathered.get(key) ?? { x: 0, y: 0, members: 0, animal: d.animal, lead: d, leadAt: [x, y] };
      g.x += x * d.members; g.y += y * d.members; g.members += d.members;
      if (d.members > g.lead.members) { g.lead = d; g.leadAt = [x, y]; }
      b.gathered.set(key, g);
    }
    if (b.next < b.herds.length) return l;
    this.layout = { level, herds, chosen, apart, badges: spread(merged([...b.gathered.values()], MERGE_PX / s), apart / s, chosen), ringed: b.ringed };
    this.laying = null;
    return this.layout;
  }
}
