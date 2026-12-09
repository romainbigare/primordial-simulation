// A group of animals as the page walks it (walk-types.ts `Group`): a herd, a pack, or one alone. Its day is a row of bouts on the
// page's real clock, each `BOUT_1KG_S` s of its mass to the quarter long (Calder 1984: an animal's own times grow as its mass to
// the quarter; a big grazer feeds for hours at a stretch, a small one for minutes). What a bout is follows from the day and the
// core's numbers (walk-bouts.ts): feeding in the active hours of the morning and evening, one drink a day, rest in cover the
// rest of the time. A bout is a walk to its ground, then its own stretch (a forage, a drink, a rest); nothing carries from bout to
// bout but where the last one ended, which is a function of that bout alone, so any moment can be asked at once. Each member goes by
// its own legs about the group's: they are straight and of constant velocity, which members.wgsl plays.
import { Activity, Body, Bout, Group, MotionKey, Nav, Pose, V2 } from './walk-types';
import { unit } from './walk-seed';
import { smooth } from './earth';
import { Change, Census, FADE_S, ARRIVE_S, BORN_LIE_S, DYING_S, DEAD_S, GHOST_MOST_S, WALK_IN_SHARE, State } from './walk-census';
import { Bouts, Plan, Way, Creep, Kept, GroupSpec, SUB_S, LEG_SUBS } from './walk-bouts';
import { KindOf, canMove, vigilShare } from './walk-kinds';
import { Shore, follows } from './walk-layout';
import { Budget } from './walk-budget';

export { GroupSpec } from './walk-bouts';
import { chaseKey } from './walk-chases';

/** The ground a walking animal covers in one cycle of its walk's frames, in body lengths (a stride is about as long as the animal;
 * Alexander 1976). */
export const STRIDE_LENGTHS = 0.9;
/** The share of the members that lie at rest (the rest stand, chewing the cud). */
const LIE_SHARE = 0.7;
/** The share of the members' lengths a change of the young's share moves over (see `youngLook`). */
const YOUNG_BAND = 0.05;

/** A straight stretch of a member's way, before it is told its animal, length and how much it shows. */
interface Stretch { p0: V2; v: V2; t0: number; t1: number; heading: number; pose: Pose; phase0: number }
/** A stretch of the group's life planned over one frame of the ground: from real time `t` on, its plans, and the shift of each member's
 * place from the plan's (its place where the stretch began over what the plan gives it there, so a body never jumps when the ground
 * changes under a plan that meets a wall). */
interface Era extends Kept { t: number; shifts: Map<number, V2> }

const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const headingOf = (a: V2, b: V2) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const lerp2 = (a: V2, b: V2, x: number): V2 => [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x];

export class WalkGroup implements Group {
  readonly id: number;
  readonly square: number;
  readonly slot: number;
  readonly ranks: [number, number];
  readonly body: Body;
  readonly home: V2;
  readonly census: Census;
  private readonly bouts: Bouts;
  private eras: Era[] = [{ t: -Infinity, plans: new Map(), mains: new Map(), shifts: new Map() }];
  private seen: number;
  private latest = -Infinity;

  constructor(readonly spec: GroupSpec, private nav: Nav, home: V2, mapW: number, census: Census, private kind: KindOf, private budget: Budget) {
    this.id = ((spec.sy * mapW + spec.sx) * 8 + spec.slot) * 65536 + spec.index;
    this.square = spec.sy * mapW + spec.sx;
    this.slot = spec.slot;
    this.ranks = spec.ranks;
    this.home = home;
    this.census = census;
    this.body = { kg: spec.adultKg, lengthM: spec.adultM, standM: spec.standM, perMJ: spec.perMJ, walkMs: spec.walkMs, restW: spec.restW };
    this.bouts = new Bouts(spec, nav, home, this.body, () => this.kind);
    this.seen = nav.version;
  }

  /** The numbers of the kind now (its warmth changes with the season), and the budget of the frames of the timetable that holds the group now. */
  refresh(kind: KindOf, budget: Budget): void { this.kind = kind; this.budget = budget; }

  /** Plan the bout that holds `t` (if the frame's budget allows) and the one after it, so a bout's plan is there before its start: whether the
   * bout that holds `t` is planned. A group not planned is not asked for places: it keeps what it has and plans in a later frame. */
  settle(t: number): boolean {
    const n = this.bouts.slotAt(t), era = this.eraAt(t);
    const planned = (k: number): boolean => era.plans.has(k) || (this.budget.open() && (this.budget.charge(() => this.bouts.plan(k, era)), true));
    const now = planned(n);
    if (now) planned(n + 1);
    return now;
  }

  /** The bout that holds `t`, as the walk's `Bout`: its walk to its ground, then what it is. */
  boutAt(t: number): Bout {
    const p = this.planAt(t), walking = t < p.start + p.travelS;
    return { n: p.n, activity: walking ? Activity.Travel : p.activity, t0: p.start, t1: p.start + (walking ? p.travelS : this.bouts.boutS), from: p.from.at, to: walking ? p.main.enter : p.main.exit.at };
  }

  /** How far from its middle the group's bodies reach, m: its widest layout, and a file as long as the group. */
  get reachM(): number { return this.bouts.reachM; }

  /** The bank the group drinks at (none: no liquid in reach it can walk to), the same rule its drinking bouts read (walk-bouts.ts `bankAt`). */
  get bank(): Shore | null { return this.bankKept === undefined ? (this.bankKept = this.bouts.bankAt(0)) : this.bankKept; }
  private bankKept: Shore | null | undefined;

  /** Where the group's middle is at `t`, m from the map's corner. */
  middleAt(t: number): V2 { return this.placeOf(this.pieceOf(t, -1), t); }

  private placeOf(piece: Stretch, t: number): V2 {
    const s = Math.min(Math.max(t, piece.t0), piece.t1) - piece.t0;
    return [piece.p0[0] + piece.v[0] * s, piece.p0[1] + piece.v[1] * s];
  }

  /** The plan of the bout that holds `t`. */
  planAt(t: number): Plan { return this.bouts.plan(this.bouts.slotAt(t), this.eraAt(t)); }

  /** The era that holds real time `t`. A change of the ground, noticed at the latest time asked, keeps every plan under way as it is
   * (a bout keeps its path until it ends) unless the bout now under way meets a wall of the new ground: then a new era begins at that
   * time, planned afresh, its bodies shifted to stand where they stood. Bouts not begun are planned anew. */
  private eraAt(t: number): Era {
    this.latest = Math.max(this.latest, t);
    if (this.nav.version !== this.seen) {
      const era = this.eras[this.eras.length - 1], n = this.bouts.slotAt(this.latest), under = era.plans.get(n), meets = under !== undefined && this.bouts.meetsWall(under);
      // (A plan that meets a wall is planned afresh in a frame with time to; till then the body goes on by the plan it has.)
      if (!meets || this.budget.open()) {
        this.seen = this.nav.version;
        for (const key of [...era.plans.keys()]) if (key > n) era.plans.delete(key);
        if (meets) this.eras.push({ t: this.latest, plans: new Map(), mains: new Map(), shifts: new Map() });
      }
    }
    let k = this.eras.length - 1;
    while (k > 0 && this.eras[k].t > t) k--;
    return this.eras[k];
  }

  /** The stretch of member `i`'s way (-1: the middle) that holds `t`, before its shift: in the plan's walk to its ground, its stand,
   * or its own stretch. */
  private rawPiece(plan: Plan, t: number, i: number): Stretch {
    const b = this.bouts, local = t - plan.start, delay = b.delayOf(plan, i), o = (l: typeof plan.from.layout) => (i < 0 ? [0, 0] as V2 : l.at(i));
    const oFrom = o(plan.from.layout), oTo = o(plan.main.layout), s = local - delay, w = plan.way;
    if (s < 0) return { p0: add(plan.from.at, oFrom), v: [0, 0], t0: plan.start, t1: plan.start + delay, heading: plan.from.heading, pose: Pose.Stand, phase0: 0 };
    if (s < plan.walkS) return this.walkPiece(plan, w, s, delay, oFrom, oTo);
    const at = plan.start + delay + plan.walkS, arrived = add(plan.main.enter, oTo), m = plan.main;
    if (m.activity === Activity.Rest) return { p0: arrived, v: [0, 0], t0: at, t1: plan.start + b.boutS, heading: m.heading, pose: unit(this.spec.seed[0], i, 9 + m.key) < LIE_SHARE ? Pose.Lie : Pose.Stand, phase0: 0 };
    const trackAt = plan.start + m.trackLocal;
    if (m.drink && local < m.trackLocal) {
      const regroupAt = plan.start + m.trackLocal - m.drink.regroupS, ofTrack = o(m.drink.after);
      if (t < regroupAt) return { p0: arrived, v: [0, 0], t0: at, t1: regroupAt, heading: m.drink.heading, pose: Pose.HeadDown, phase0: 0 };
      const to = add(m.drink.inland, ofTrack);
      return { p0: arrived, v: [(to[0] - arrived[0]) / m.drink.regroupS, (to[1] - arrived[1]) / m.drink.regroupS], t0: regroupAt, t1: trackAt, heading: m.track!.heading, pose: Pose.Walk, phase0: i < 0 ? 0 : unit(this.spec.seed[0], i, 42) };
    }
    const ofTrack = o(m.drink ? m.drink.after : m.layout);
    if (t < trackAt) return { p0: add(m.enter, ofTrack), v: [0, 0], t0: at, t1: trackAt, heading: m.heading, pose: this.spec.grazes ? Pose.HeadDown : Pose.Stand, phase0: 0 };
    return this.foragePiece(plan, m.track!, local - m.trackLocal, i, ofTrack);
  }

  /** The stretch of a walk (member at `delay` s behind the first, offsets `oFrom` to `oTo` over the walk) that holds `s` s into it. */
  private walkPiece(plan: Plan, w: Way, s: number, delay: number, oFrom: V2, oTo: V2): Stretch {
    const k = s / plan.walkS, last = w.points.length - 1;
    let j = 0;
    while (j < last - 1 && w.at[j + 1] / w.length <= k) j++;
    const f0 = w.length > 0 ? w.at[j] / w.length : 0, f1 = w.length > 0 ? w.at[j + 1] / w.length : 1, t0 = plan.start + delay + f0 * plan.walkS, t1 = plan.start + delay + f1 * plan.walkS;
    const p0 = add(w.points[j], lerp2(oFrom, oTo, f0)), p1 = add(w.points[j + 1], lerp2(oFrom, oTo, f1)), span = Math.max(t1 - t0, 1e-6);
    const heading = dist(w.points[j], w.points[j + 1]) > 1e-9 ? headingOf(w.points[j], w.points[j + 1]) : plan.from.heading;
    return { p0, v: [(p1[0] - p0[0]) / span, (p1[1] - p0[1]) / span], t0, t1, heading, pose: Pose.Walk, phase0: w.at[j] / (STRIDE_LENGTHS * this.spec.adultM) };
  }

  /** The stretch of a forage (member `i`, offset `o`) that holds `local` s into it: it stands (head down, or head up for the moments
   * it keeps watch), steps on and stands again in each `SUB_S`, so at each one's end it is where the group's creep has come to. */
  private foragePiece(plan: Plan, f: Creep, local: number, i: number, o: V2): Stretch {
    const sp = this.spec, legs = f.headings.length, end = plan.start + this.bouts.boutS;
    if (local >= legs * f.legS) return { p0: add(f.points[legs], o), v: [0, 0], t0: plan.start + plan.main.trackLocal + legs * f.legS, t1: end, heading: f.heading, pose: sp.grazes ? Pose.HeadDown : Pose.Stand, phase0: 0 };
    const k = Math.floor(local / f.legS), s = Math.min(Math.floor((local - k * f.legS) / SUB_S), LEG_SUBS - 1);
    const a = f.points[k], b = f.points[k + 1], at = (n: number): V2 => [a[0] + (b[0] - a[0]) * n / LEG_SUBS + o[0], a[1] + (b[1] - a[1]) * n / LEG_SUBS + o[1]];
    const base = plan.start + plan.main.trackLocal, sub0 = base + k * f.legS + s * SUB_S, step = sp.stepDuty * SUB_S, pause = (1 - sp.stepDuty) * SUB_S * unit(sp.seed[0], i, 40), heading = f.headings[k];
    const watch = unit(sp.seed[0], k * LEG_SUBS + s, 50 + i) < vigilShare(sp.size), down = sp.grazes ? Pose.HeadDown : Pose.Stand;
    const still = (n: number, t0: number, t1: number, up: boolean): Stretch => ({ p0: at(n), v: [0, 0], t0, t1, heading, pose: up ? Pose.Stand : down, phase0: 0 });
    if (dist(a, b) < 1e-6) return still(0, base + k * f.legS, base + (k + 1) * f.legS, false);
    const into = local - k * f.legS - s * SUB_S;
    if (into < pause) return still(s, sub0, sub0 + pause, watch);
    if (into >= pause + step) return still(s + 1, sub0 + pause + step, sub0 + SUB_S, false);
    const from = at(s), to = at(s + 1);
    return { p0: from, v: [(to[0] - from[0]) / step, (to[1] - from[1]) / step], t0: sub0 + pause, t1: sub0 + pause + step, heading, pose: Pose.Walk, phase0: unit(sp.seed[0], k * LEG_SUBS + s, 41) };
  }

  /** The stretch of member `i`'s way that holds `t`, by the plans of era `k`, shifted so a body stands where the era before left it. */
  private pieceIn(k: number, t: number, i: number): Stretch {
    const era = this.eras[k], plan = this.bouts.plan(this.bouts.slotAt(t), era), piece = this.rawPiece(plan, t, i);
    if (k === 0) return piece;
    let shift = era.shifts.get(i);
    if (!shift) {
      const eraPlan = this.bouts.plan(this.bouts.slotAt(era.t), era), was = this.placeOf(this.pieceIn(k - 1, era.t, i), era.t), now = this.placeOf(this.rawPiece(eraPlan, era.t, i), era.t);
      shift = [was[0] - now[0], was[1] - now[1]];
      era.shifts.set(i, shift);
    }
    return { ...piece, p0: add(piece.p0, shift) };
  }

  private pieceOf(t: number, i: number): Stretch { return this.pieceIn(this.eras.indexOf(this.eraAt(t)), t, i); }

  /** How long member `rank` is, m: a follower is young while the young's share is over its draw, the length moving over a band of it. */
  private lengthOf(rank: number, t: number): number {
    const sp = this.spec, i = rank - this.ranks[0], young = follows(i, sp.size) || sp.size === 1 ? Math.min(this.census.youngAt(t) * (sp.size === 1 ? 1 : 4 / 3), 1) : 0;
    const x = Math.min(Math.max((young - unit(sp.seed[0], rank, 7)) / YOUNG_BAND + 0.5, 0), 1);
    return sp.adultM + (sp.youngM - sp.adultM) * x;
  }

  /** Whether member `rank` shows at all at `t` (it has not gone). */
  visible(rank: number, t: number): boolean { return this.census.stateOf(rank - this.ranks[0], t).change !== Change.Gone; }

  /** Whether the members' looks change by the clock at `t` (a fade or a growth is under way). */
  changing(t: number): boolean { return this.census.fading(t); }

  /** The key of member `rank` at `t`: a scene's (walk-chases.ts) where the body is in one, else its group's timetable's. */
  keyOf(rank: number, t: number): MotionKey { return chaseKey(this, rank, t) ?? this.baseKeyOf(rank, t); }

  /** The stretch of member `rank`'s way at `t` as the census makes it: its place from the group's plan, or the change it is in (a
   * birth, a walk in or off, a death). */
  baseKeyOf(rank: number, t: number): MotionKey {
    const i = rank - this.ranks[0], st = this.census.stateOf(i, t), len = this.lengthOf(rank, t);
    const made = this.changed(st, i, rank, this.pieceOf(t, i));
    return { ...made.piece, stride: STRIDE_LENGTHS * len, animal: this.spec.animal, lengthM: len, alpha: made.alpha };
  }

  /** The piece and the share shown of a member in change `st` at `t`, given the plan's piece `base` of it. */
  private changed(st: State, i: number, rank: number, base: Stretch): { piece: Stretch; alpha: number } {
    const fadeIn = smooth(0, 1, st.age / FADE_S), at = st.at, held = (p: V2, pose: Pose, t1: number): Stretch => ({ p0: p, v: [0, 0], t0: at, t1, heading: base.heading, pose, phase0: 0 });
    switch (st.change) {
      case Change.Whole: return { piece: base, alpha: 1 };
      case Change.Gone: return { piece: base, alpha: 0 };
      case Change.FadeIn: return { piece: base, alpha: fadeIn };
      case Change.FadeOut: return { piece: held(this.placeOf(this.pieceOf(at, i), at), base.pose, at + FADE_S), alpha: 1 - fadeIn };
      case Change.Born: {
        const lies = base.v[0] === 0 && base.v[1] === 0;
        return { piece: lies ? { ...base, t1: Math.min(base.t1, at + BORN_LIE_S), pose: Pose.Lie } : base, alpha: fadeIn };
      }
      case Change.Arrive: {
        const end = at + ARRIVE_S, to = this.placeOf(this.pieceOf(end, i), end), reach = this.walkMs() * WALK_IN_SHARE * ARRIVE_S, from = this.clear(to, [st.way[0], st.way[1]], reach);
        return { piece: { p0: from, v: [(to[0] - from[0]) / ARRIVE_S, (to[1] - from[1]) / ARRIVE_S], t0: at, t1: end, heading: headingOf(from, to), pose: Pose.Walk, phase0: unit(this.spec.seed[0], rank, 43) }, alpha: fadeIn };
      }
      case Change.Leave: {
        const p0 = this.placeOf(this.pieceOf(at, i), at), speed = this.walkMs() * WALK_IN_SHARE, reach = this.clear(p0, st.way, speed * GHOST_MOST_S);
        return { piece: { p0, v: [(reach[0] - p0[0]) / GHOST_MOST_S, (reach[1] - p0[1]) / GHOST_MOST_S], t0: at, t1: at + GHOST_MOST_S, heading: Math.atan2(st.way[1], st.way[0]), pose: Pose.Walk, phase0: unit(this.spec.seed[0], rank, 44) }, alpha: st.age > GHOST_MOST_S - FADE_S ? smooth(0, 1, (GHOST_MOST_S - st.age) / FADE_S) : 1 };
      }
      default: {
        const p = this.placeOf(this.pieceOf(at, i), at), lying = st.age < DYING_S;
        return { piece: { ...held(p, lying ? Pose.Lie : Pose.Dead, lying ? at + DYING_S : at + DEAD_S), t0: lying ? at : at + DYING_S }, alpha: st.age > DEAD_S - FADE_S ? smooth(0, 1, (DEAD_S - st.age) / FADE_S) : 1 };
      }
    }
  }

  /** The walking speed of the kind now, m/s. */
  private walkMs(): number { return canMove(this.kind) ? this.kind.walkMs : 0; }

  /** The point `reach` m from `to` toward `way` (a unit vector), shortened till the ground there is open to the body. */
  private clear(to: V2, way: V2, reach: number): V2 {
    let r = reach;
    for (let tries = 0; tries < 5 && r > 0 && this.nav.wall(this.body, to[0] + way[0] * r, to[1] + way[1] * r); tries++) r /= 2;
    return [to[0] + way[0] * r, to[1] + way[1] * r];
  }
}
