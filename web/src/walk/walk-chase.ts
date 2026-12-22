// A kill as the walk plays it, on the page's real clock (docs/laws.md "The walk's kills", roadmap 5.9): the hunter stalks the prey at
// its walking speed along the way of most cover the ground allows, charges from a few of its lengths, and runs it down at its top sprint
// (`SlotLife.sprintMs`) while the prey flees at its own; at the catch the prey lies dead, the hunter (and its pack) eats beside it, the rest of the
// prey's group flees a short way and watches, and then every body walks back to where its group's timetable has it. Every number
// of a body's place is a function of real time alone (a chase lasts seconds at every play speed), and no body goes faster than the
// gait its slot's core numbers give (`SlotLife.walkMs`, `sprintMs`). `planChase` makes the legs of every body of one scene; which kills
// are drawn and when they start is the census's (walk-chases.ts).
import { Pose } from './walk-types';
import type { Body, MotionKey, Nav, V2 } from './walk-types';
import type { WalkGroup } from './walk-group';
import { slowWalkMs, strideM } from './walk-gait';
import { FADE_S } from './walk-census';
import { unit } from '../seed';
import { Leg, Piece, Ramp, Route, STEADY, advance, apart, arcAt, headingAt, legPlace, legsOf, pointAt, routeOf, timeAlong } from './walk-route';

/** A body of a scene: its group, its rank in it, and the top sprint of its slot, m/s (`SlotLife.sprintMs`). */
export interface Party { group: WalkGroup; rank: number; sprintMs: number }

/** A leg of a track: a straight stretch with how much of the body shows, its gait's phase at its start and the metres of a stride. */
interface TrackLeg extends Leg { alpha: number; phase0: number; stride: number }
/** What a scene makes of one body: its place in the key texture's rows (`placeOf`), its group and rank, its animal and length, the
 * real time its track begins and ends, and its legs (they follow each other); `early`: until its first leg the body is drawn as its
 * group's timetable has it, in full (the prey, that its frame's census would fade out). */
export interface Track { place: string; group: WalkGroup; rank: number; animal: number; lengthM: number; from: number; end: number; legs: TrackLeg[]; early: boolean }
/** A scene: its tracks, when the hunter charges, how long the chase lasts to the prey's fall, s, and how long the meal lasts, s. */
interface ChasePlan { tracks: Track[]; chargeS: number; chaseS: number; eatS: number }
/** What a scene is made of: the ground, the real time it starts and the time its prey is held from (the census's), the hunter,
 * the hunters that chase with it, the prey and the members of its group that flee. */
interface ChaseIn { nav: Nav; from: number; start: number; hunter: Party; pack: Party[]; prey: Party; herd: Party[] }

/** A body of a scene is named in the key texture's rows by its square, slot and rank. */
export const placeOf = (g: WalkGroup, rank: number): string => `${g.square}:${g.slot}:${rank}`;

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
const CHASE_MOST_S = 10, CONTACT_LENGTHS = 1;
/** The real time between looks at the gap of a chase, s. */
const CATCH_STEP_S = 0.02;
/** A member eats this share of its own mass a second (a lion eats a fifth of its mass in half an hour: Schaller 1972, from memory), a meal
 * is at most this share of its mass, and a meal takes between these seconds. */
const EAT_RATE = 1e-4, FILL_SHARE = 0.2, EAT_LEAST_S = 20, EAT_MOST_S = 900;
/** The members of a group that flee run for this long, s, and then stand and watch for between these seconds. */
const FLEE_S = 4, WATCH_S = [10, 30];
/** A flight turns off its way by up to these radians when its way is closed, looks at the ground every so many metres, and a way is
 * given up when under so many metres long. */
const FLIGHT_TURNS = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, Math.PI], FLIGHT_SAMPLE_M = 4, FLIGHT_LEAST_M = 1;
/** A hunter of a pack stands this many lengths from the next about the kill; a pack is at most this many hunters. */
const CHASE_SPACING_LENGTHS = 1.5, PACK_MOST = 8;
/** The pack arrives this many seconds after the one that kills, one after another. */
const PACK_LAG_S = 0.5;
/** A way is searched for in this many ms of work (walk-nav.ts counts its nodes by it, so a way is the same each time). */
const WAY_BUDGET_MS = 5;
/** A body walks back to where its timetable has it: its way is aimed this many times at where the timetable will have it when it
 * arrives, and it is told within this many seconds. */
const HOME_AIMS = 4;
/** A body fades out over `FADE_S` in this many steps. */
const FADE_STEPS = 8;

const baseOf = (p: Party, t: number): MotionKey => p.group.keyOf(p.rank, t);
/** Where key `k` puts its body at real time `t`. */
const keyPlace = (k: MotionKey, t: number): V2 => { const s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; };
const whereIs = (p: Party, t: number): V2 => keyPlace(baseOf(p, t), t);
const towards = (a: V2, b: V2): V2 => { const d = Math.max(apart(a, b), 1e-9); return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };

/** The key of track `tr` at real time `t`: none outside it. */
export function trackKey(tr: Track, t: number): MotionKey | null {
  if (t < tr.from || t >= tr.end) return null;
  if (t < tr.legs[0].t0) return tr.early ? { ...tr.group.keyOf(tr.rank, t), alpha: 1 } : null;
  const l = tr.legs.find(q => t >= q.t0 && t < q.t1);
  return l ? { p0: l.p0, v: l.v, t0: l.t0, t1: l.t1, heading: l.heading, pose: l.pose, phase0: l.phase0, stride: l.stride, animal: tr.animal, lengthM: tr.lengthM, alpha: l.alpha } : null;
}

/** The legs of one body, laid one after the other from where it stands. */
class Builder {
  legs: TrackLeg[] = [];
  private phase = 0;
  /** The stride of the last leg that went, m: what a leg that stands holds. */
  private stride: number;
  /** `h` is the height of its hip, m; `walkMs` the walking speed of its kind (a body that stands holds the stride of its slow walk). */
  constructor(public p: V2, public t: number, public heading: number, private h: number, walkMs: number) { this.stride = strideM(h, slowWalkMs(walkMs)); }

  /** It stands (or lies) in `pose` for `s` seconds, facing `heading` (as it did where none is given), `alpha` of it showing. */
  hold(s: number, pose: Pose, heading = this.heading, alpha = 1): void {
    this.legs.push({ p0: this.p, v: [0, 0], t0: this.t, t1: this.t + s, heading, pose, alpha, phase0: this.phase, stride: this.stride });
    this.t += s;
    this.heading = heading;
  }

  /** It goes along `pieces` of way `r` in `pose` (a gallop in `Pose.Run`, else a walk). */
  go(r: Route, pieces: Piece[], pose: Pose): void {
    for (const l of legsOf(r, pieces, pose)) {
      const speed = Math.hypot(l.v[0], l.v[1]);
      if (speed > 0) this.stride = strideM(this.h, speed);
      this.legs.push({ ...l, alpha: 1, phase0: this.phase, stride: this.stride });
      this.phase += speed * (l.t1 - l.t0) / this.stride;
      this.p = legPlace(l, l.t1);
      this.t = l.t1;
      this.heading = l.heading;
    }
  }

  /** It fades out where it stands over `FADE_S`. */
  fade(pose: Pose): void {
    for (let k = 0; k < FADE_STEPS; k++) this.hold(FADE_S / FADE_STEPS, pose, this.heading, 1 - (k + 1) / FADE_STEPS);
  }
}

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

/** Body `p` goes back to where its group's timetable has it: it walks at its walking speed to where the timetable will have it on its
 * arrival (aimed `HOME_AIMS` times), by a way round the walls; where none is found it fades out. */
function homeward(b: Builder, p: Party, nav: Nav): void {
  const body = p.group.body, walk = p.group.spec.walkMs;
  let s = 0, to = b.p;
  for (let k = 0; k < HOME_AIMS; k++) { to = whereIs(p, b.t + s); s = apart(b.p, to) / walk; }
  const way = apart(b.p, to) < 1e-3 ? null : nav.path(body, b.p, whereIs(p, b.t + s), WAY_BUDGET_MS);
  if (!way) { b.fade(Pose.Stand); return; }
  const r = routeOf(way, body, nav);
  b.go(r, advance(r, walk, STEADY, b.t, 0), Pose.Walk);
}

/** The track of body `p` that starts at `from` where its timetable has it (its look: its animal and length): the builder to lay legs by. */
function begin(p: Party, from: number, t: number): { b: Builder; tr: Track } {
  const k = baseOf(p, t), b = new Builder(keyPlace(k, t), t, k.heading, p.group.spec.standM * k.lengthM / p.group.spec.adultM, p.group.spec.walkMs);
  return { b, tr: { place: placeOf(p.group, p.rank), group: p.group, rank: p.rank, animal: k.animal, lengthM: k.lengthM, from, end: t, legs: b.legs, early: false } };
}
const finish = (b: Builder, tr: Track): Track => ({ ...tr, end: b.t });

/** The hunter that does not kill goes after the prey with the pack: stalks to a place beside the charge, charges to a place beside the
 * kill so as to arrive `lag` s after the kill, stands head down there until `eatEnd`, and goes back. */
function chaseWith(inp: ChaseIn, p: Party, i: number, charge: V2, kill: V2, chargeS: number, arriveS: number, eatEnd: number): Track | null {
  const { nav } = inp, body = p.group.body, k = baseOf(p, inp.start), len = k.lengthM, side = (i % 2 ? 1 : -1) * Math.ceil((i + 1) / 2) * CHASE_SPACING_LENGTHS * len;
  const perp = towards(charge, kill), n: V2 = [-perp[1], perp[0]];
  const from = keyPlace(k, inp.start), to: V2 = [charge[0] + n[0] * side, charge[1] + n[1] * side], feed: V2 = [kill[0] + n[0] * side - perp[0] * len, kill[1] + n[1] * side - perp[1] * len];
  if (nav.wall(body, to[0], to[1]) || nav.wall(body, feed[0], feed[1])) return null;
  const in1 = apart(from, to) < 1e-3 ? [from] : nav.path(body, from, to, WAY_BUDGET_MS), run = nav.path(body, to, feed, WAY_BUDGET_MS);
  if (!in1 || !run) return null;
  const { b, tr } = begin(p, inp.start, inp.start), walk = routeOf(in1, body, nav), rush = routeOf(run, body, nav);
  b.go(walk, advance(walk, p.group.spec.walkMs, STEADY, b.t, 0), Pose.Walk);
  const wait = Math.max(chargeS, arriveS + PACK_LAG_S * (i + 1) - timeAlong(rush, p.sprintMs)) - b.t;
  if (wait > 0) b.hold(wait, Pose.Stand, Math.atan2(kill[1] - to[1], kill[0] - to[0]));
  b.go(rush, advance(rush, p.sprintMs, STEADY, b.t, 0), Pose.Run);
  b.hold(Math.max(eatEnd - b.t, EAT_LEAST_S), Pose.HeadDown, Math.atan2(kill[1] - feed[1], kill[0] - feed[0]));
  homeward(b, p, nav);
  return finish(b, tr);
}

/** The track of member `p` that flees `from` a place that a danger came to at real time `t`: it reacts a moment after, runs away for `FLEE_S` s
 * as far as the ground is open (each member's own way off by a little), stands and watches, and walks back to where its timetable has it. */
export function fleeTrack(nav: Nav, p: Party, from: V2, t: number): Track {
  const draw = (k: number) => unit(p.group.id, p.rank, 700 + k), go = t + REACT_S * (0.5 + draw(0)), here = whereIs(p, go), { b, tr } = begin(p, go, go);
  const way = flight(nav, p.group.body, here, Math.atan2(here[1] - from[1], here[0] - from[0]) + (draw(1) - 0.5) * 0.8, FLEE_S * p.sprintMs);
  if (way) { const r = routeOf(way, p.group.body, nav); b.go(r, advance(r, p.sprintMs, PREY_RAMP, b.t, 0, r.length, b.t + FLEE_S), Pose.Run); }
  b.hold(WATCH_S[0] + (WATCH_S[1] - WATCH_S[0]) * draw(2), Pose.Stand);
  homeward(b, p, nav);
  return finish(b, tr);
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
  const arriveS = hunterPieces.length ? hunterPieces[hunterPieces.length - 1].t1 : chargeS, fallS = Math.max(catchS, chargeS + REACT_S);
  // The meal: the prey's mass (a young one weighs less by its length cubed) shared by those that eat, at the rate of a body's own mass.
  const preyKg = pGroup.spec.adultKg * (baseOf(prey, start).lengthM / pGroup.spec.adultM) ** 3, eaters = Math.min(inp.pack.length, PACK_MOST) + 1;
  const eatS = Math.min(Math.max(Math.min(preyKg, FILL_SHARE * hGroup.spec.adultKg * eaters) / (eaters * EAT_RATE * hGroup.spec.adultKg), EAT_LEAST_S), EAT_MOST_S);
  const eatEnd = arriveS + eatS, killAt = pointAt(hRoute, fall), tracks: Track[] = [];
  // The hunter that kills.
  const h = begin(hunter, start, start);
  h.b.go(way, advance(way, hGroup.spec.walkMs, STEADY, start, 0), Pose.Walk);
  h.b.go(hRoute, hunterPieces, Pose.Run);
  h.b.hold(eatEnd - h.b.t, Pose.HeadDown, headingAt(hRoute, fall));
  homeward(h.b, hunter, nav);
  tracks.push(finish(h.b, h.tr));
  // The prey: as its timetable has it until the hunter charges, then it stands, gallops and falls where it is caught, and lies dead.
  const q = begin(prey, inp.from, chargeS);
  q.tr.early = true;
  q.b.hold(REACT_S, Pose.Stand, Math.atan2(charge[1] - pc[1], charge[0] - pc[0]));
  q.b.go(pRoute, preyPieces, Pose.Run);
  q.b.hold(eatEnd - q.b.t, Pose.Dead, headingAt(pRoute, fall));
  q.b.fade(Pose.Dead);
  tracks.push(finish(q.b, q.tr));
  // The pack follows the hunter; the rest of the prey's group flees, watches, and goes back.
  inp.pack.slice(0, PACK_MOST).forEach((p, i) => { const t = chaseWith(inp, p, i, charge, killAt, chargeS, arriveS, eatEnd); if (t) tracks.push(t); });
  for (const p of inp.herd) tracks.push(fleeTrack(nav, p, charge, chargeS));
  return { tracks, chargeS, chaseS: fallS - chargeS, eatS };
}
