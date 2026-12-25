// A kill as the walk plays it, on the page's real clock (docs/laws.md "The walk's kills", roadmap 5.9): the hunter stalks the prey at
// its walking speed along the way of most cover the ground allows, charges from a few of its lengths, and runs it down at its top sprint
// (`SlotLife.sprintMs`) while the prey flees at its own; at the catch the prey falls and lies (`Fallen`), the hunter (and its pack) eats at it (walk-meal.ts), the rest of the
// prey's group flees a short way and watches, and then every body walks back to where its group's timetable has it. Every number
// of a body's place is a function of real time alone (a chase lasts seconds at every play speed), and no body goes faster than the
// gait its slot's core numbers give (`SlotLife.walkMs`, `sprintMs`). `planChase` makes the legs of every body of one scene; which kills
// are played and when they start is walk-chases.ts.
import { Pose } from './walk-types';
import type { Body, Nav, V2 } from './walk-types';
import { Actor, Party, Track, begin, keyPlace, whereIs } from './walk-track';
import { Return, WAY_BUDGET_MS, returnOf } from './walk-return';
import { unit } from '../seed';
import { Ramp, Route, STEADY, advance, apart, arcAt, headingAt, pointAt, routeOf, timeAlong } from './walk-route';
import { Fallen, PACK_MOST, fallOf, eaterPlace } from './walk-meal';

/** A scene: its tracks, the ways home still to lay, when the hunter charges, how long the chase lasts to the prey's fall, s, and how long the meal lasts, s,
 * and the real times the hunter is at the body and leaves it. */
interface ChasePlan { tracks: Track[]; homes: Return[]; chargeS: number; chaseS: number; eatS: number; mealS: number; eatEndS: number; fallen: Fallen }
/** What a scene is made of: the ground, the real time it starts and the time its prey is held from (the census's), the hunter,
 * the hunters that chase with it, the prey and the members of its group that flee. */
interface ChaseIn { nav: Nav; from: number; start: number; hunter: Party; pack: Party[]; prey: Party; herd: Party[] }

/** The hunter charges when it is this many of its lengths from the prey: about 30 m for a body 1 m long (a lion stalks to about 30 m of a
 * prey: Elliott, McTaggart Cowan and Holling 1977, from memory), so the sprint to the catch lasts seconds, not a blink. */
const CHARGE_LENGTHS = 30;
/** A kill is made a scene only if its hunter reaches the charge place within this many seconds of walking (a stalk a person can watch);
 * the other kills happen out of view. */
export const STALK_MOST_S = 120;
/** How far from its prey a hunter that walks at `walkMs` m/s, `lengthM` m long, may stand for a kill of it to be a scene, m. */
export const huntReachM = (walkMs: number, lengthM: number): number => STALK_MOST_S * walkMs + CHARGE_LENGTHS * lengthM;
/** A stalk tries this many places to charge from, spread by this many radians about the way the hunter comes by, and costs a way
 * this many times its own excess length less than a way's cover (the mean canopy, 0..1). */
const STALK_TRIES = 5, STALK_STEP = 0.5, DETOUR_COST = 0.5;
/** The prey reacts after this long, s, and gets to its gallop over the first 1.5 s, at half of it at first (an animal takes seconds to
 * reach its top speed: Elliott, McTaggart Cowan and Holling 1977; from memory). */
const REACT_S = 0.4, PREY_RAMP: Ramp = [[1.5, 0.5], [Infinity, 1]];
/** A chase lasts at most this long, s (lions and wolves close or give up in seconds: Elliott, McTaggart Cowan and Holling 1977; Hilborn
 * et al. 2012; from memory); the prey the core says is killed falls then where it is, and the hunter runs on to it. The hunter is at
 * the prey when it is within this many of its lengths. */
export const CHASE_MOST_S = 10;
const CONTACT_LENGTHS = 1;
/** The real time between looks at the gap of a chase, s. */
const CATCH_STEP_S = 0.02;
/** A member eats this share of its own mass a second (a lion eats a fifth of its mass in half an hour: Schaller 1972, from memory), a meal
 * is at most this share of its mass, and a meal takes between these seconds. */
const EAT_RATE = 1e-4, FILL_SHARE = 0.2, EAT_LEAST_S = 20;
export const EAT_MOST_S = 900;
/** The members of a group that flee run for this long, s, and then stand and watch for between these seconds. A way home is wanted
 * the least watch before the first of its herd may leave. */
const FLEE_S = 4, WATCH_S = [10, 30];
/** A flight turns off its way by up to these radians when its way is closed, looks at the ground every so many metres, and a way is
 * given up when under so many metres long. */
const FLIGHT_TURNS = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, Math.PI], FLIGHT_SAMPLE_M = 4, FLIGHT_LEAST_M = 1;
/** A hunter of a pack charges this many of its lengths from the next. */
const CHASE_SPACING_LENGTHS = 1.5;
/** The pack arrives this many seconds after the one that kills, one after another. */
const PACK_LAG_S = 0.5;
const baseOf = (p: Party, t: number) => p.group.keyOf(p.rank, t);
const towards = (a: V2, b: V2): V2 => { const d = Math.max(apart(a, b), 1e-9); return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };

/** A way of the straight stretch from `from` towards `heading` as far as the ground is open to `body`, up to `most` m, turning off by
 * the first of `FLIGHT_TURNS` that gives the whole length (else the longest found); none under `FLIGHT_LEAST_M`. */
function flight(nav: Nav, body: Body, from: V2, heading: number, most: number): V2[] | null {
  let best: V2 | null = null, far = FLIGHT_LEAST_M;
  for (const turn of FLIGHT_TURNS) {
    const a = heading + turn, d: V2 = [Math.cos(a), Math.sin(a)];
    let reach = 0;
    while (reach < most && !nav.wall(body, from[0] + d[0] * (reach + FLIGHT_SAMPLE_M), from[1] + d[1] * (reach + FLIGHT_SAMPLE_M))) reach += FLIGHT_SAMPLE_M;
    reach = Math.min(reach, most);
    if (reach > far) { far = reach; best = [from[0] + d[0] * reach, from[1] + d[1] * reach]; }
    if (reach >= most) break;
  }
  return best ? [from, best] : null;
}

/** The mean canopy (0..1) over way `r`. */
function coverAlong(nav: Nav, r: Route): number {
  let sum = 0, n = 0;
  for (let a = 0; a <= r.length; a += FLIGHT_SAMPLE_M * 2.5) { const p = pointAt(r, a); sum += nav.canopyAt(p[0], p[1]); n++; }
  return n ? sum / n : 0;
}

/** The way the hunter stalks from `from` to a place `reach` m from `prey`: of a few places about the prey, the way with most cover
 * (less its detour). None where no way is found. */
function stalk(nav: Nav, body: Body, from: V2, prey: V2, reach: number): Route | null {
  if (apart(from, prey) <= reach) return routeOf([from], body, nav);
  const base = Math.atan2(from[1] - prey[1], from[0] - prey[0]);
  let best: { r: Route; score: number } | null = null;
  for (let k = 0; k < STALK_TRIES; k++) {
    const a = base + STALK_STEP * (k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2)), to: V2 = [prey[0] + reach * Math.cos(a), prey[1] + reach * Math.sin(a)];
    if (nav.wall(body, to[0], to[1])) continue;
    const way = nav.path(body, from, to, WAY_BUDGET_MS);
    if (!way) continue;
    const r = routeOf(way, body, nav), score = coverAlong(nav, r) - DETOUR_COST * (r.length / Math.max(apart(from, to), 1) - 1);
    if (!best || score > best.score) best = { r, score };
  }
  return best?.r ?? null;
}

/** Hunter `i` of the pack goes after the prey: stalks to a place beside the charge, charges to its place at the fallen body so as to arrive `lag` s after the
 * killer, and stands head down there until it is left. */
function chaseWith(inp: ChaseIn, p: Party, i: number, charge: V2, fallen: Fallen, chargeS: number, arriveS: number): Actor | null {
  const { nav } = inp, body = p.group.body, k = baseOf(p, inp.start), len = k.lengthM, side = (i % 2 ? 1 : -1) * Math.ceil((i + 1) / 2) * CHASE_SPACING_LENGTHS * len;
  const perp = towards(charge, [fallen.x, fallen.y]), from = keyPlace(k, inp.start), to: V2 = [charge[0] - perp[1] * side, charge[1] + perp[0] * side];
  const feed = eaterPlace(fallen, i + 1, k.animal, len);
  if (nav.wall(body, to[0], to[1]) || nav.wall(body, feed.at[0], feed.at[1])) return null;
  const in1 = apart(from, to) < 1e-3 ? [from] : nav.path(body, from, to, WAY_BUDGET_MS), run = nav.path(body, to, feed.at, WAY_BUDGET_MS);
  if (!in1 || !run) return null;
  const a = begin(p, inp.start, inp.start), { b } = a, walk = routeOf(in1, body, nav), rush = routeOf(run, body, nav);
  b.go(walk, advance(walk, p.group.spec.walkMs, STEADY, b.t, 0), Pose.Walk);
  const wait = Math.max(chargeS, arriveS + PACK_LAG_S * (i + 1) - timeAlong(rush, p.sprintMs)) - b.t;
  if (wait > 0) b.hold(wait, Pose.Stand, Math.atan2(fallen.y - to[1], fallen.x - to[0]));
  b.go(rush, advance(rush, p.sprintMs, STEADY, b.t, 0), Pose.Run);
  b.hold(Math.max(fallen.leftS - b.t, EAT_LEAST_S), Pose.HeadDown, feed.heading);
  return a;
}

/** The track of member `p` that flees `from` a place that a danger came to at real time `t`, as far as its watch: it reacts a moment
 * after, runs away for `FLEE_S` s as far as the ground is open (each member's own way off by a little), and stands and watches. */
export function fleeTrack(nav: Nav, p: Party, from: V2, t: number): Actor {
  const draw = (k: number) => unit(p.group.id, p.rank, 700 + k), go = t + REACT_S * (0.5 + draw(0)), a = begin(p, go, go), { b } = a, here = b.p;
  const way = flight(nav, p.group.body, here, Math.atan2(here[1] - from[1], here[0] - from[0]) + (draw(1) - 0.5) * 0.8, FLEE_S * p.sprintMs);
  if (way) { const r = routeOf(way, p.group.body, nav); b.go(r, advance(r, p.sprintMs, PREY_RAMP, b.t, 0, r.length, b.t + FLEE_S), Pose.Run); }
  b.hold(WATCH_S[0] + (WATCH_S[1] - WATCH_S[0]) * draw(2), Pose.Stand);
  return a;
}

/** The ways home of the bodies `actors` with their parties, one for each group of them. */
export function homesOf(nav: Nav, actors: { p: Party; a: Actor }[]): Return[] {
  const groups = new Map<Party['group'], { p: Party; a: Actor }[]>();
  for (const x of actors) { const g = groups.get(x.p.group); if (g) g.push(x); else groups.set(x.p.group, [x]); }
  return [...groups.values()].map(of => returnOf(nav, of, WATCH_S[0]));
}

/** The scene of `inp`, or none where the hunter cannot reach its charge place within `STALK_MOST_S`, or no way to stalk by is found. */
export function planChase(inp: ChaseIn): ChasePlan | null {
  const { nav, start, hunter, prey } = inp, hGroup = hunter.group, pGroup = prey.group, hBody = hGroup.body, pBody = pGroup.body;
  const kh = baseOf(hunter, start), h0 = keyPlace(kh, start), reach = CHARGE_LENGTHS * kh.lengthM;
  if (apart(h0, whereIs(prey, start)) > huntReachM(hGroup.spec.walkMs, kh.lengthM)) return null;
  // The prey goes on grazing while the hunter stalks, so the place the hunter charges from is aimed at where it will be.
  let way = stalk(nav, hBody, h0, whereIs(prey, start), reach);
  if (!way) return null;
  way = stalk(nav, hBody, h0, whereIs(prey, start + timeAlong(way, hGroup.spec.walkMs)), reach) ?? way;
  const walkS = timeAlong(way, hGroup.spec.walkMs);
  if (walkS > STALK_MOST_S) return null;
  const chargeS = start + walkS, charge = pointAt(way, way.length), pc = whereIs(prey, chargeS);
  // The chase runs along one line: from the charge place through the prey's place and on, as far as the ground is open.
  const away = Math.atan2(pc[1] - charge[1], pc[0] - charge[0]), gap = apart(charge, pc);
  const run = flight(nav, pBody, pc, away, prey.sprintMs * CHASE_MOST_S), points: V2[] = [charge, pc, ...(run ? [run[1]] : [])];
  const hRoute = routeOf(points, hBody, nav), pRoute = routeOf(points, pBody, nav), contact = CONTACT_LENGTHS * kh.lengthM;
  const preyRuns = (until: number) => advance(pRoute, prey.sprintMs, PREY_RAMP, chargeS + REACT_S, gap, pRoute.length, until);
  const hunterRuns = (until: number) => advance(hRoute, hunter.sprintMs, STEADY, chargeS, 0, hRoute.length, until);
  // The catch: the first moment the gap along the way is under the contact, else the chase's end, when the prey falls and the hunter runs on to it.
  const lastS = chargeS + CHASE_MOST_S, ahead = preyRuns(lastS), behind = hunterRuns(lastS);
  let catchS = lastS;
  for (let t = chargeS; t < lastS; t += CATCH_STEP_S) if (arcAt(ahead, t, gap) - arcAt(behind, t, 0) <= contact) { catchS = t; break; }
  const preyPieces = catchS < lastS ? preyRuns(catchS) : ahead, fall = arcAt(preyPieces, catchS, gap);
  const hunterPieces = catchS < lastS ? hunterRuns(catchS) : [...behind, ...advance(hRoute, hunter.sprintMs, STEADY, lastS, arcAt(behind, lastS, 0), Math.max(fall - contact, arcAt(behind, lastS, 0)))];
  const fallS = Math.max(catchS, chargeS + REACT_S);
  // The prey is thrown on by the speed it is caught at, and lies there.
  const speed = preyPieces.length && preyPieces[preyPieces.length - 1].t1 >= fallS ? preyPieces[preyPieces.length - 1].speed : 0;
  const side = unit(prey.group.id, prey.rank, 710) < 0.5 ? 1 : -1;
  const fallen = fallOf(pRoute, fall, speed, headingAt(pRoute, fall), side, { ent: baseOf(prey, start).animal, len: baseOf(prey, start).lengthM, atS: fallS, leftS: 0 });
  // The hunter that kills runs on to its place at the body, slowing to a stand (half its sprint over the way, as a body that sheds its speed evenly).
  const h = begin(hunter, start, start);
  h.b.go(way, advance(way, hGroup.spec.walkMs, STEADY, start, 0), Pose.Walk);
  h.b.go(hRoute, hunterPieces, Pose.Run);
  const meal = eaterPlace(fallen, 0, h.tr.animal, h.tr.lengthM), last = routeOf([h.b.p, meal.at], hBody, nav);
  h.b.go(last, advance(last, hunter.sprintMs / 2, STEADY, h.b.t, 0), Pose.Run);
  const arriveS = h.b.t;
  // The meal: the prey's mass (a young one weighs less by its length cubed) shared by those that eat, at the rate of a body's own mass.
  const preyKg = pGroup.spec.adultKg * (baseOf(prey, start).lengthM / pGroup.spec.adultM) ** 3, eaters = Math.min(inp.pack.length, PACK_MOST) + 1;
  const eatS = Math.min(Math.max(Math.min(preyKg, FILL_SHARE * hGroup.spec.adultKg * eaters) / (eaters * EAT_RATE * hGroup.spec.adultKg), EAT_LEAST_S), EAT_MOST_S);
  const eatEnd = arriveS + eatS, tracks: Track[] = [];
  fallen.leftS = eatEnd;
  h.b.hold(eatS, Pose.HeadDown, meal.heading);
  // The prey: as its timetable has it until the hunter charges, then it stands and gallops until it is caught.
  const q = begin(prey, inp.from, chargeS);
  q.tr.early = true;
  q.b.hold(REACT_S, Pose.Stand, Math.atan2(charge[1] - pc[1], charge[0] - pc[0]));
  q.b.go(pRoute, preyPieces, Pose.Run);
  if (fallS > q.b.t) q.b.hold(fallS - q.b.t, Pose.Stand);
  // (From its fall it is a body that lies, source-slain.ts: the track holds its member unseen until the scene is let go, so no group draws it.)
  q.b.hold(eatEnd - q.b.t, Pose.Dead, fallen.heading, 0);
  tracks.push(h.tr, q.tr);
  // The pack follows the hunter; the rest of the prey's group flees and watches. Each group then goes home.
  const back = [{ p: hunter, a: h }];
  inp.pack.slice(0, PACK_MOST).forEach((p, i) => { const a = chaseWith(inp, p, i, charge, fallen, chargeS, arriveS); if (a) { back.push({ p, a }); tracks.push(a.tr); } });
  for (const p of inp.herd) { const a = fleeTrack(nav, p, charge, chargeS); back.push({ p, a }); tracks.push(a.tr); }
  return { tracks, homes: homesOf(nav, back), chargeS, chaseS: fallS - chargeS, eatS, mealS: arriveS, eatEndS: eatEnd, fallen };
}
