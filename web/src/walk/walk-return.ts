// The way home from a scene (walk-chases.ts): the bodies of one group go back to where the group's timetable has them as one
// herd, by one way searched over the ground. The way is that of the body nearest their middle; every other keeps its distance from
// it, and where the ground closes that, joins that body's start and walks its way. Each ends at its own place of the timetable, at
// a time it can walk there by, and waits there for it, so it is taken over with no step. A body that finds no open way fades out.
// The work is cut into steps (the search, then one body each), so a frame takes as many as its budget has time for.
import { Pose } from './walk-types';
import type { Nav, V2 } from './walk-types';
import type { WalkGroup } from './walk-group';
import { Actor, Party, ended, whereIs } from './walk-track';
import { Route, STEADY, advance, apart, routeOf, timeAlong } from './walk-route';

/** The way home of the bodies `actors` of `group`: it is wanted from real time `dueS`, and `steps` are done in turn (none left: laid). */
export interface Return { dueS: number; steps: ((t: number) => void)[] }

/** A way is searched for in this many ms of work (walk-nav.ts counts its nodes by it, so a way is the same each time). */
export const WAY_BUDGET_MS = 5;
/** A body's time of arrival is aimed this many times, each this much over the time the last way took, and this many s more. */
const AIMS = 6, AIM_SLACK = 1.2, AIM_PAD_S = 1;

/** The way of the body that leads: its start, the turns between, and the place it ends. */
interface Lead { from: V2; turns: V2[]; to: V2 }

/** Whether a body may walk the straight legs through `points`. */
const open = (nav: Nav, group: WalkGroup, points: V2[]): boolean => points.every((p, i) => i === 0 || nav.clear(group.body, points[i - 1], p));

/** When a body at `from` that leaves at `depart` can be where its timetable has it: the time, and the way there by `ways` of a
 * target (none: none of them is open). None where it cannot catch up. */
function aim(p: Party, depart: number, walk: number, way: (to: V2) => Route | null): { at: number; route: Route } | null {
  let s = 0;
  for (let k = 0; k < AIMS; k++) {
    const route = way(whereIs(p, depart + s));
    if (!route) return null;
    const need = timeAlong(route, walk);
    if (need <= s) return { at: depart + s, route };
    s = need * AIM_SLACK + AIM_PAD_S;
  }
  return null;
}

/** Lay the way home of body `a` (a member `p` of the group) from real time `t`, beside `lead` (none: no way was found). */
function lay(nav: Nav, p: Party, a: Actor, lead: Lead, t: number): void {
  const { b } = a, group = p.group, walk = group.spec.walkMs;
  if (t > b.t) b.hold(t - b.t, Pose.Stand);
  const from = b.p, off: V2 = [from[0] - lead.from[0], from[1] - lead.from[1]];
  const beside = lead.turns.map((q): V2 => [q[0] + off[0], q[1] + off[1]]);
  const found = aim(p, b.t, walk, to => {
    const own = [from, ...beside, to], points = open(nav, group, own) ? own : [from, lead.from, ...lead.turns, lead.to, to];
    return points === own || open(nav, group, points) ? routeOf(points, group.body, nav) : null;
  });
  if (!found) b.fade(Pose.Stand);
  else {
    b.go(found.route, advance(found.route, walk, STEADY, b.t, 0), Pose.Walk);
    if (found.at > b.t) b.hold(found.at - b.t, Pose.Stand);
  }
  ended(a);
}

/** The way home of the bodies `actors` of one group, wanted `leadS` s before the first of them may leave. */
export function returnOf(nav: Nav, actors: { p: Party; a: Actor }[], leadS: number): Return {
  const dueS = Math.min(...actors.map(x => x.a.b.t)) - leadS;
  let lead: Lead | null = null;
  const search = (t: number): void => {
    const n = actors.length, mid: V2 = [actors.reduce((s, x) => s + x.a.b.p[0], 0) / n, actors.reduce((s, x) => s + x.a.b.p[1], 0) / n];
    const first = actors.reduce((best, x) => (apart(x.a.b.p, mid) < apart(best.a.b.p, mid) ? x : best));
    const { group } = first.p, walk = group.spec.walkMs, from = first.a.b.p, depart = Math.max(first.a.b.t, t);
    let to = whereIs(first.p, depart);
    for (let k = 0; k < AIMS; k++) to = whereIs(first.p, depart + apart(from, to) / walk);
    const way = nav.path(group.body, from, to, WAY_BUDGET_MS) ?? [from, to];
    lead = { from, turns: way.slice(1, -1), to };
  };
  return { dueS, steps: [search, ...actors.map(({ p, a }) => (t: number) => lay(nav, p, a, lead!, t))] };
}
