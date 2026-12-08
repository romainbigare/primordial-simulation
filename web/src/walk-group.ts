// A group of animals as the page walks it (walk-types.ts `Group`): a herd, a pack, a mother with her young, or one alone. Its
// day is a timetable on the page's real clock, a pure function of its seed and the real time: cycles of two bouts' length, each
// a walk to new ground, a forage over it and a rest (Calder 1984: a bout takes as long as the animal's own time, which grows as
// its mass to the quarter, so a big grazer forages for hours at a stretch, a small one for minutes). Between cycles nothing is
// remembered: a cycle's forage starts at a place chosen by the cycle's number alone, so any moment can be asked at once.
// Each member goes by its own legs about the group's: at fixed offsets as a loose cluster while it grazes, one after the other
// as a short file when it walks. Its legs are straight and of constant velocity: members.wgsl plays them.
import { Activity, Body, Bout, Group, MotionKey, Nav, Pose, V2 } from './walk-types';
import { unit } from './walk-seed';
import { smooth } from './earth';
import { chaseKey } from './walk-chases';

/** The bout of a mammal of 1 kg, s, and the power of its mass it grows as (Calder 1984: physiological times scale as mass to the
 * quarter; anchored so a 100 kg grazer forages for about 1.5 h). A cycle is this many bouts long: a forage and a rest as long. */
const BOUT_1KG_S = 1700, BOUT_EXP = 0.25, CYCLE_BOUTS = 2;
/** A forage takes this share of a bout (least, most): groups differ, and no two cycles are as long. */
const FORAGE_SHARE = [0.6, 0.9];
/** A forager creeps at this share of its walking speed (a stand-in until the core's forage speed arrives). */
const CREEP_SHARE = 0.15;
/** A forager goes in strides: in each `SUB_S` s it stands head down for part of it and walks for `STEP_DUTY` of it, at the
 * speed that makes up its creep. A forage leg is `LEG_SUBS` of them long, and goes one way. */
const SUB_S = 30, STEP_DUTY = 0.5, LEG_SUBS = 6;
/** A leg turns this many radians either way of the last (most), tries other ways `LEG_TRIES` times when its way is closed, and
 * is looked at for liquid every `LEG_SAMPLE_M` m. */
const TURN_MOST = 1.8, LEG_TRIES = 6, LEG_SAMPLE_M = 10;
/** A group picks the place it forages at among this many tries about its home. */
const STOP_TRIES = 6;
/** The work a search for a way round the ground may take, ms (nav.path counts its nodes by it, so a way is the same each time). */
const PATH_BUDGET_MS = 5;
/** A walk to new ground may take no longer than this share of a cycle, and a group ranges no farther than it can walk in this
 * share of one (so a slow animal of a wide range does not spend its day walking). */
const TRAVEL_MOST_SHARE = 0.4, TRAVEL_REACH_SHARE = 0.1;
/** The lengths from one member to the next as a group walks in file. */
const FILE_GAP_LENGTHS = 1.3;
/** The ground a walking animal covers in one cycle of its walk's frames, in body lengths (a stride is about as long as the animal;
 * Alexander 1976). */
export const STRIDE_LENGTHS = 0.9;
/** The height an animal stands, in its lengths: a stand-in until the core's own (`stand_lengths`) is sent. */
const STAND_LENGTHS = 0.5;
/** A member born or dying fades in or out over this long, s of real time. */
export const FADE_S = 1;
/** The step between the draws of one cycle and the next (an odd number: each cycle's draws are a stream of their own). */
const CYCLE_STRIDE = 92821;
const TAU = 2 * Math.PI;

/** What a group is made of: its square (column `sx`, row `sy`, `side` m wide), its slot, its place among the slot's groups, the
 * members it holds at most and its ranks, its draws; its home range's radius, m, its animal (the library's index), whether that
 * animal grazes with its head down, and how far the members spread about its middle, m; the mass, kg, and length, m,
 * of an adult and the length of a young member, the walking speed of an adult, m/s, the work of its walk, J a m, and its upkeep at rest, W. */
export interface GroupSpec {
  sx: number; sy: number; side: number; slot: number; index: number; size: number; ranks: [number, number]; seed: [number, number];
  range: number; animal: number; grazes: boolean; spread: number;
  adultKg: number; adultM: number; youngM: number; walkMs: number; perMJ: number; restW: number;
}

/** Who stands in a group before a frame of the world and after it (the ranks below `was` and `is`), how many of them are
 * young, and when the frame came, s of real time; `fades` where a frame before it was shown, and `shownS` when its square's ground became known (the group shows from then, fading in). */
export interface Census { was: number; is: number; youngWas: number; youngIs: number; arrivedS: number; fades: boolean; shownS: number }

/** A way of straight legs: its points and the length at each. */
interface Way { points: V2[]; at: number[]; length: number }
/** The forage of a cycle: the points of its legs (one more than the legs), the heading of each leg, and how long a leg takes. */
interface Forage { points: V2[]; headings: number[]; legS: number }
/** A cycle of a group's day: when it starts, its walk (none: the group stays), the seconds its walk and forage take. */
interface Plan { c: number; start: number; way: Way | null; walkS: number; travelS: number; forage: Forage; forageS: number }
/** A stretch of the group's life planned over one frame of the ground: from real time `t` on (the first, from always), its cycles'
 * plans and foragings, and the shift of each member's place from the plan's (its place where the stretch began over what the plan
 * gives it there, so a body never jumps when the ground changes under a plan that meets a wall). */
interface Era { t: number; plans: Map<number, Plan>; foraged: Map<number, Forage>; shifts: Map<number, V2> }
/** A straight stretch of a member's way, before it is told its animal, length and how much it shows. */
interface Piece { p0: V2; v: V2; t0: number; t1: number; heading: number; pose: Pose; phase0: number }

const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const headingOf = (a: V2, b: V2) => Math.atan2(b[1] - a[1], b[0] - a[0]);

export class WalkGroup implements Group {
  readonly id: number;
  readonly square: number;
  readonly slot: number;
  readonly ranks: [number, number];
  readonly body: Body;
  readonly home: V2;
  census: Census = { was: 0, is: 0, youngWas: 0, youngIs: 0, arrivedS: 0, fades: false, shownS: -Infinity };
  /** The seconds of a cycle, the shift of its start by a draw of the group's own, how far the group ranges, and how long the
   * last member of the file starts after the first. */
  private readonly cycleS: number;
  private readonly shift: number;
  private readonly reach: number;
  private readonly lagS: number;
  private eras: Era[] = [{ t: -Infinity, plans: new Map(), foraged: new Map(), shifts: new Map() }];
  /** The version of the ground the plans were made over, and the latest real time asked (when a change of the ground is told). */
  private seen: number;
  private latest = -Infinity;

  constructor(readonly spec: GroupSpec, private nav: Nav, home: V2, mapW: number) {
    this.id = ((spec.sy * mapW + spec.sx) * 8 + spec.slot) * 1024 + spec.index;
    this.square = spec.sy * mapW + spec.sx;
    this.slot = spec.slot;
    this.ranks = spec.ranks;
    this.home = home;
    this.body = { kg: spec.adultKg, lengthM: spec.adultM, standM: STAND_LENGTHS * spec.adultM, perMJ: spec.perMJ, walkMs: spec.walkMs, restW: spec.restW };
    this.cycleS = CYCLE_BOUTS * BOUT_1KG_S * Math.pow(Math.max(spec.adultKg, 1e-6), BOUT_EXP);
    this.shift = this.cycleS * unit(spec.seed[0], spec.seed[1], 96);
    this.reach = this.walks() ? Math.min(spec.range, TRAVEL_REACH_SHARE * this.cycleS * spec.walkMs) : 0;
    this.seen = nav.version;
    this.lagS = (spec.size - 1) * FILE_GAP_LENGTHS * spec.adultM / Math.max(spec.walkMs, 1e-6);
  }

  /** Whether the group moves at all: its animal walks at some speed. */
  private walks(): boolean { return this.spec.walkMs > 0; }

  private draw(n: number, k: number): number { return unit(this.spec.seed[0] ^ Math.imul(n, CYCLE_STRIDE), this.spec.seed[1], k); }

  /** Whether `p` is in the group's square and its range. */
  private inside(p: V2): boolean {
    const s = this.spec, x = p[0] - s.sx * s.side, y = p[1] - s.sy * s.side;
    return x >= 0 && y >= 0 && x <= s.side && y <= s.side && dist(p, this.home) <= this.reach;
  }

  /** Whether the straight way from `a` to `b` has no ground the nav closes on it. */
  private straight(a: V2, b: V2): boolean {
    const n = Math.max(1, Math.ceil(dist(a, b) / LEG_SAMPLE_M));
    for (let i = 0; i <= n; i++) if (this.nav.wall(this.body, a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false;
    return true;
  }

  /** The place cycle `c` forages from: the first of a few about the home that is open and has a way to it from the home. */
  private stopOf(c: number): V2 {
    if (!this.walks()) return this.home;
    for (let k = 0; k < STOP_TRIES; k++) {
      const a = TAU * this.draw(c, 110 + 2 * k), r = this.reach * Math.sqrt(this.draw(c, 111 + 2 * k)), p = add(this.home, [r * Math.cos(a), r * Math.sin(a)]);
      if (this.inside(p) && !this.nav.wall(this.body, p[0], p[1]) && this.nav.path(this.body, this.home, p, PATH_BUDGET_MS)) return p;
    }
    return this.home;
  }

  /** The forage of cycle `c`: legs of the creep, each a few strides long, turning a little each time. */
  private forageOf(c: number, era: Era): Forage {
    const held = era.foraged.get(c);
    if (held) return held;
    const s = this.spec, legS = LEG_SUBS * SUB_S, bout = BOUT_1KG_S * Math.pow(Math.max(s.adultKg, 1e-6), BOUT_EXP);
    const legs = Math.max(1, Math.round(bout * (FORAGE_SHARE[0] + (FORAGE_SHARE[1] - FORAGE_SHARE[0]) * this.draw(c, 90)) / legS));
    const creepM = this.walks() ? CREEP_SHARE * s.walkMs * legS : 0, points = [this.stopOf(c)], headings: number[] = [];
    let heading = TAU * this.draw(c, 100);
    for (let k = 0; k < legs; k++) {
      const p = points[k];
      let next = p;
      for (let tries = 0; tries < LEG_TRIES && creepM > 0 && next === p; tries++) {
        const a = tries === 0 ? heading + (this.draw(c, 200 + k * LEG_TRIES) - 0.5) * 2 * TURN_MOST : TAU * this.draw(c, 200 + k * LEG_TRIES + tries);
        const q = add(p, [creepM * Math.cos(a), creepM * Math.sin(a)]);
        if (this.inside(q) && this.straight(p, q)) { next = q; heading = a; }
      }
      points.push(next);
      headings.push(heading);
    }
    const made = { points, headings, legS };
    era.foraged.set(c, made);
    return made;
  }

  /** The way of straight legs from `a` to `b` round the ground the nav closes (else by the home); none where no way is found or it
 * is longer than a travel may take: the group then stays where it is. */
  private wayOf(a: V2, b: V2): Way | null {
    if (dist(a, b) < 1e-3) return null;
    const direct = this.nav.path(this.body, a, b, PATH_BUDGET_MS), out = this.nav.path(this.body, a, this.home, PATH_BUDGET_MS), back = this.nav.path(this.body, this.home, b, PATH_BUDGET_MS);
    const found = direct ?? (out && back ? [...out, ...back.slice(1)] : null);
    if (!found) return null;
    let points = found, at = [0];
    points.forEach((p, i) => { if (i > 0) at.push(at[i - 1] + dist(points[i - 1], p)); });
    if (at[at.length - 1] > TRAVEL_MOST_SHARE * this.cycleS * this.spec.walkMs) return null;
    return { points, at, length: at[at.length - 1] };
  }

  private plan(c: number, era: Era): Plan {
    const held = era.plans.get(c);
    if (held) return held;
    if (era.plans.size > 4) { era.plans.clear(); era.foraged.clear(); }
    const forage = this.forageOf(c, era), before = this.forageOf(c - 1, era), way = this.walks() ? this.wayOf(before.points[before.points.length - 1], forage.points[0]) : null;
    const walkS = way ? way.length / this.spec.walkMs : 0;
    const made: Plan = { c, start: c * this.cycleS - this.shift, way, walkS, travelS: way ? walkS + this.lagS : 0, forage, forageS: forage.headings.length * forage.legS };
    era.plans.set(c, made);
    return made;
  }

  /** The offset of member `i` from the group's middle while it grazes, m: a loose cluster, a golden angle apart. */
  private offset(i: number): V2 {
    if (this.spec.size === 1) return [0, 0];
    const a = 2.399963 * i + TAU * unit(this.spec.seed[0], this.spec.seed[1], 3), r = this.spec.spread * Math.sqrt(i + 0.5);
    return [r * Math.cos(a), r * Math.sin(a)];
  }

  boutAt(t: number): Bout {
    const era = this.eraAt(t), c = Math.floor((t + this.shift) / this.cycleS), p = this.plan(c, era), f = p.forage, last = f.points[f.points.length - 1], before = this.forageOf(c - 1, era);
    const forageAt = p.start + p.travelS, restAt = forageAt + p.forageS;
    const bouts: Bout[] = [
      { n: 3 * c, activity: Activity.Travel, t0: p.start, t1: forageAt, from: before.points[before.points.length - 1], to: f.points[0] },
      { n: 3 * c + 1, activity: Activity.Forage, t0: forageAt, t1: restAt, from: f.points[0], to: last },
      { n: 3 * c + 2, activity: Activity.Rest, t0: restAt, t1: p.start + this.cycleS, from: last, to: last },
    ];
    return bouts.find(b => t < b.t1) ?? bouts[2];
  }

  /** The stretch of a walk in file (member `delayS` s behind the first, offset `o`) that holds `local` s into the cycle's walk. */
  private travelPiece(p: Plan, delayS: number, local: number, o: V2): Piece {
    const w = p.way!, v = this.spec.walkMs, s = local - delayS, last = w.points.length - 1;
    if (s < 0) return { p0: add(w.points[0], o), v: [0, 0], t0: p.start, t1: p.start + delayS, heading: headingOf(w.points[0], w.points[1]), pose: Pose.Stand, phase0: 0 };
    if (s >= p.walkS) return { p0: add(w.points[last], o), v: [0, 0], t0: p.start + delayS + p.walkS, t1: p.start + p.travelS, heading: headingOf(w.points[last - 1], w.points[last]), pose: Pose.Stand, phase0: 0 };
    let j = 0;
    while (j < last - 1 && w.at[j + 1] <= s * v) j++;
    const a = w.points[j], b = w.points[j + 1], len = dist(a, b);
    return { p0: add(a, o), v: [(b[0] - a[0]) / len * v, (b[1] - a[1]) / len * v], t0: p.start + delayS + w.at[j] / v, t1: p.start + delayS + w.at[j + 1] / v, heading: headingOf(a, b), pose: Pose.Walk, phase0: w.at[j] / (STRIDE_LENGTHS * this.spec.adultM) };
  }

  /** The stretch of a forage (a member of draw `u`, offset `o`) that holds `local` s into the forage: it stands head down, steps
   * on and stands again in each `SUB_S`, so at each one's end it is where the group's creep has come to. */
  private foragePiece(p: Plan, u: number, local: number, o: V2): Piece {
    const f = p.forage, k = Math.min(Math.floor(local / f.legS), f.headings.length - 1), s = Math.min(Math.floor((local - k * f.legS) / SUB_S), LEG_SUBS - 1);
    const a = f.points[k], b = f.points[k + 1], at = (n: number): V2 => [a[0] + (b[0] - a[0]) * n / LEG_SUBS + o[0], a[1] + (b[1] - a[1]) * n / LEG_SUBS + o[1]];
    const sub0 = p.start + p.travelS + k * f.legS + s * SUB_S, pause = (1 - STEP_DUTY) * SUB_S * u, step = STEP_DUTY * SUB_S, heading = f.headings[k];
    const still = (n: number, t0: number, t1: number): Piece => ({ p0: at(n), v: [0, 0], t0, t1, heading, pose: this.spec.grazes ? Pose.HeadDown : Pose.Stand, phase0: 0 });
    if (dist(a, b) < 1e-6) return still(0, p.start + p.travelS + k * f.legS, p.start + p.travelS + (k + 1) * f.legS);
    const into = local - k * f.legS - s * SUB_S;
    if (into < pause) return still(s, sub0, sub0 + pause);
    if (into >= pause + step) return still(s + 1, sub0 + pause + step, sub0 + SUB_S);
    const from = at(s), to = at(s + 1);
    return { p0: from, v: [(to[0] - from[0]) / step, (to[1] - from[1]) / step], t0: sub0 + pause, t1: sub0 + pause + step, heading, pose: Pose.Walk, phase0: unit(this.spec.seed[0], k * LEG_SUBS + s, 41) };
  }

  /** The stretch of a member's way (member `i`, -1 the middle; `delayS`, `u` and `o` as above) that holds `t`, by the plans of era
   * `k`, before its shift. */
  private rawPiece(k: number, t: number, delayS: number, u: number, o: V2): Piece {
    const era = this.eras[k], p = this.plan(Math.floor((t + this.shift) / this.cycleS), era), local = t - p.start, f = p.forage;
    if (p.way && local < p.travelS) return this.travelPiece(p, delayS, local, o);
    if (local < p.travelS + p.forageS) return this.foragePiece(p, u, local - p.travelS, o);
    return { p0: add(f.points[f.points.length - 1], o), v: [0, 0], t0: p.start + p.travelS + p.forageS, t1: p.start + this.cycleS, heading: f.headings[f.headings.length - 1], pose: Pose.Lie, phase0: 0 };
  }

  /** The stretch of a member's way that holds `t`, by the plans of era `k`, shifted so a body stands where the era before left it. */
  private pieceIn(k: number, t: number, i: number, delayS: number, u: number, o: V2): Piece {
    const piece = this.rawPiece(k, t, delayS, u, o);
    if (k === 0) return piece;
    const era = this.eras[k];
    let shift = era.shifts.get(i);
    if (!shift) {
      const was = this.placeOf(this.pieceIn(k - 1, era.t, i, delayS, u, o), era.t), now = this.placeOf(this.rawPiece(k, era.t, delayS, u, o), era.t);
      shift = [was[0] - now[0], was[1] - now[1]];
      era.shifts.set(i, shift);
    }
    return { ...piece, p0: add(piece.p0, shift) };
  }

  private placeOf(piece: Piece, t: number): V2 {
    const s = Math.min(Math.max(t, piece.t0), piece.t1) - piece.t0;
    return [piece.p0[0] + piece.v[0] * s, piece.p0[1] + piece.v[1] * s];
  }

  private pieceAt(t: number, i: number, delayS: number, u: number, o: V2): Piece {
    const era = this.eraAt(t);
    return this.pieceIn(this.eras.indexOf(era), t, i, delayS, u, o);
  }

  /** The era that holds real time `t`. A change of the ground, noticed at the latest time asked, keeps every plan under way as it
   * is (a bout keeps its path until it ends) unless the cycle now under way meets a wall of the new ground: then a new era
   * begins at that time, planned afresh, its bodies shifted to stand where they stood. Cycles not begun are planned anew. */
  private eraAt(t: number): Era {
    this.latest = Math.max(this.latest, t);
    if (this.nav.version !== this.seen) {
      this.seen = this.nav.version;
      const era = this.eras[this.eras.length - 1], c = Math.floor((this.latest + this.shift) / this.cycleS);
      for (const key of [...era.plans.keys()]) if (key > c) era.plans.delete(key);
      for (const key of [...era.foraged.keys()]) if (key > c) era.foraged.delete(key);
      const under = era.plans.get(c);
      if (under && this.meetsWall(under, this.forageOf(c - 1, era))) this.eras.push({ t: this.latest, plans: new Map(), foraged: new Map(), shifts: new Map() });
    }
    let k = this.eras.length - 1;
    while (k > 0 && this.eras[k].t > t) k--;
    return this.eras[k];
  }

  /** Whether the way or the forage of `plan` (that of the cycle after `before`) meets a wall of the ground now. */
  private meetsWall(plan: Plan, before: Forage): boolean {
    const legs: V2[][] = [plan.forage.points, plan.way?.points ?? [], [before.points[before.points.length - 1], plan.forage.points[0]]];
    return legs.some(points => points.some((q, j) => (j > 0 && !this.straight(points[j - 1], q)) || this.nav.wall(this.body, q[0], q[1])));
  }

  /** How far from its middle the group's bodies reach, m: the cluster, and a file as long as the group. */
  get reachM(): number { return this.spec.spread * Math.sqrt(this.spec.size) + this.spec.size * FILE_GAP_LENGTHS * this.spec.adultM; }

  /** Where the group's middle is at `t`, m from the map's corner. */
  middleAt(t: number): V2 {
    const piece = this.pieceAt(t, -1, this.lagS / 2, 0.5, [0, 0]), s = Math.min(Math.max(t, piece.t0), piece.t1) - piece.t0;
    return [piece.p0[0] + piece.v[0] * s, piece.p0[1] + piece.v[1] * s];
  }

  /** How much of member `rank` shows at `t` (0..1) and how long it is, m: it fades in or out, and grows or shrinks, over `FADE_S`
   * from the frame's arrival. */
  lookOf(rank: number, t: number): { alpha: number; lengthM: number } {
    const c = this.census, x = c.fades ? smooth(0, 1, (t - c.arrivedS) / FADE_S) : 1, was = rank < c.was, is = rank < c.is, draw = unit(this.spec.seed[0], rank, 7);
    const long = (young: number) => (draw < young ? this.spec.youngM : this.spec.adultM);
    const shown = smooth(0, 1, (t - c.shownS) / FADE_S);
    return { alpha: shown * (was && is ? 1 : is ? x : was ? 1 - x : 0), lengthM: c.fades ? long(c.youngWas) + (long(c.youngIs) - long(c.youngWas)) * x : long(c.youngIs) };
  }

  /** Whether the members' looks still change at `t` (a frame came less than `FADE_S` ago). */
  changing(t: number): boolean { return (this.census.fades && t - this.census.arrivedS < FADE_S) || t - this.census.shownS < FADE_S; }

  /** The key of member `rank` at `t`: a scene's (walk-chases.ts) where the body is in one, else its group's timetable's. */
  keyOf(rank: number, t: number): MotionKey { return chaseKey(this, rank, t) ?? this.baseKeyOf(rank, t); }

  /** The key of member `rank` at `t` by the group's timetable alone. */
  baseKeyOf(rank: number, t: number): MotionKey {
    const i = rank - this.ranks[0], delayS = i * FILE_GAP_LENGTHS * this.spec.adultM / Math.max(this.spec.walkMs, 1e-6);
    const piece = this.pieceAt(t, i, delayS, unit(this.spec.seed[0], i, 40), this.offset(i)), look = this.lookOf(rank, t);
    return { ...piece, stride: STRIDE_LENGTHS * look.lengthM, animal: this.spec.animal, lengthM: look.lengthM, alpha: look.alpha };
  }
}
