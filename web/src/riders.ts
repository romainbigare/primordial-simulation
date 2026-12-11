// The riders (handover 10.4): on each line that shows, one small icon goes along its line and back in `RIDER_LOOP_S`, and never leaves it. The page writes
// its place twice a second (`RIDER_STEP_MS`) as a sign of the style rider (signs.ts `setRiders`) and the signs' shader eases it between two (sign-list.ts
// `SIGN_MOVE_S`). Where two riders would stand closer than `APART_PX` on the screen, the weaker (the line less used) is not drawn. Only lines in view carry one.
import { between } from './between';
import type { AnimalView } from './animal-view';
import { APART_PX } from './herd-layout';
import type { Herd } from './herd-places';
import { REAL_WRAP_S, SIGN_RIDER } from './layout';
import type { Line } from './line-list';
import { Priority, schedule } from './schedule';
import type { SignPlan } from './sign-list';
import type { V2 } from './walk/walk-types';

/** A rider goes along its line and back in this many s (a divisor of `REAL_WRAP_S`, so nothing jumps when the clock wraps). */
export const RIDER_LOOP_S = REAL_WRAP_S / 45;
/** The riders' places are written this often, ms. */
export const RIDER_STEP_MS = 500;
/** A line's `used` (0 to 1) gives its rider this many members, which only order the riders (the strongest first). */
const MEMBERS_FULL = 1000;

/** The point at `length` m along the polyline `points` (the end if it is longer), and how long each of its segments is. */
export function pointAlong(points: V2[], length: number): V2 {
  let left = length;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= d) { const t = d > 0 ? left / d : 0; return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; }
    left -= d;
  }
  return points[points.length - 1];
}

/** The length of the polyline `points`, m. */
export const polylineLength = (points: V2[]): number => points.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);

/** How far along its line a rider is, 0 to 1, at real time `realS` s for a line of seed `seed`: it goes along in half the loop and back in the other half. */
export function riderShare(realS: number, seed: number): number {
  const u = (((realS / RIDER_LOOP_S + seed) % 1) + 1) % 1;
  return u < 0.5 ? 2 * u : 2 * (1 - u);
}

/** The riders of `lines` at real time `realS`: one on each line of an animal that crosses the box `view` (m: west, north, east, south), the strongest line first,
 * none within `apartM` m of one before it. Each stands on its line. */
export function riderPlans(lines: Line[], view: [number, number, number, number], realS: number, apartM: number, lengths: WeakMap<Line, number>): SignPlan[] {
  const plans: SignPlan[] = [];
  for (const line of [...lines].sort((a, b) => b.used - a.used)) {
    if (line.animal < 0 || line.points.length < 2) continue;
    let length = lengths.get(line);
    if (length === undefined) lengths.set(line, length = polylineLength(line.points));
    const [x, y] = pointAlong(line.points, riderShare(realS, line.seed) * length);
    if (x < view[0] || x > view[2] || y < view[1] || y > view[3]) continue;
    if (plans.some(p => Math.hypot(p.x - x, p.y - y) < apartM)) continue;
    plans.push({ animal: line.animal, style: SIGN_RIDER, members: Math.round(line.used * MEMBERS_FULL), x, y, radius: 0, lead: null as unknown as Herd });
  }
  return plans;
}

/** What the riders ride on: the lines in the list and the view. */
export interface RideOn { shown: Line[]; viewBox: [number, number, number, number]; mpp: number }

/** The riders of the lines that show, written every `RIDER_STEP_MS` ms while the long ways show. */
export class Riders {
  private task = 0;
  /** The length of each line (m), made once. */
  private lengths = new WeakMap<Line, number>();
  private shown = false;

  /** `on` says what to ride; `put` takes the riders (signs.ts `setRiders`); `look` says whether the lines show. */
  constructor(private on: RideOn, private put: (plans: SignPlan[]) => void, private look: AnimalView) {}

  /** Asked at each frame of the lines' layer: starts the riders' steps where lines show, and stops them where none do. */
  poke(): void {
    if (this.task) return;
    const at = this.look.at(between.live().ms / 1000);
    if (at.ways + at.paths <= 0 && !this.shown) return;
    this.task = schedule.after(0, this.step, Priority.timer);
  }

  /** Put the riders where they stand now (none where no line shows); true while the long ways show. */
  write(): boolean {
    const at = this.look.at(between.live().ms / 1000), shows = at.ways + at.paths > 0;
    if (!shows && !this.shown) return false;
    this.shown = shows;
    this.put(shows ? riderPlans(this.on.shown, this.on.viewBox, between.live().realS, APART_PX * this.on.mpp, this.lengths) : []);
    return shows;
  }

  private step = (): void => {
    this.task = 0;
    if (this.write()) this.task = schedule.after(RIDER_STEP_MS, this.step, Priority.timer);
  };
}
