// The riders of the lines (plan 4.7 e): a line that shows carries one sign, its herd's small icon, that goes along the line and back in `RIDER_LOOP_S`. A rider never leaves
// its line; where two would stand closer than `RIDER_APART_PX` the less used is left out. The places are put twice a second (`RIDER_BEAT_MS`, by lines.ts) and the card
// eases between them (signs.wgsl).
import { SIGN_RIDER } from './layout';
import type { Line } from './line-list';
import type { SignPlan } from './sign-list';

/** A rider goes along its line and back in this long, s; its place is put this often, ms. */
export const RIDER_LOOP_S = 90, RIDER_BEAT_MS = 500;
/** A line carries its rider while the share of its class shows is over this. */
export const RIDER_SHOWS = 0.5;
/** Two riders stand at least this far apart, css px. */
export const RIDER_APART_PX = 28;

/** The distances along the points of a line, m (the first 0). */
export function alongOf(points: [number, number][]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return out;
}

/** The point at distance `s` m along a line of `points` whose distances are `along`. */
export function pointAlong(points: [number, number][], along: number[], s: number): [number, number] {
  let lo = 0, hi = along.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (along[mid] <= s) lo = mid; else hi = mid; }
  const span = along[hi] - along[lo], u = span > 0 ? Math.min(Math.max((s - along[lo]) / span, 0), 1) : 0;
  return [points[lo][0] + (points[hi][0] - points[lo][0]) * u, points[lo][1] + (points[hi][1] - points[lo][1]) * u];
}

/** The riders at time `t` (s): one for each line of `lines` that has a herd and whose class shows (`shareOf` of its kind is over `RIDER_SHOWS`), the less used of two
 * closer than `apartM` m left out. */
export function ridersOf(lines: Line[], t: number, shareOf: (kind: number) => number, apartM: number): SignPlan[] {
  const found: { plan: SignPlan; used: number }[] = [];
  for (const l of lines) {
    if (!l.herd || shareOf(l.kind) <= RIDER_SHOWS || l.points.length < 2) continue;
    const along = alongOf(l.points), u = (((t / RIDER_LOOP_S + l.seed) % 1) + 1) % 1, there = u < 0.5 ? 2 * u : 2 - 2 * u;
    const [x, y] = pointAlong(l.points, along, there * along[along.length - 1]);
    found.push({ plan: { animal: l.herd.animal, style: SIGN_RIDER, members: l.herd.members, x, y, radius: 0, lead: l.herd }, used: l.used });
  }
  found.sort((a, b) => b.used - a.used);
  const kept: typeof found = [];
  for (const f of found) if (kept.every(k => Math.hypot(k.plan.x - f.plan.x, k.plan.y - f.plan.y) >= apartM)) kept.push(f);
  return kept.map(k => k.plan);
}
