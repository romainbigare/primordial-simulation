// A group of animals as the page walks it: a herd, a pack, or one alone. Its day is a row of bouts on the
// page's real clock, each `BOUT_1KG_S` s of its mass to the quarter long (Calder 1984: an animal's own times grow as its mass to
// the quarter; a big grazer feeds for hours at a stretch, a small one for minutes). What a bout is follows from the day and the
// core's numbers (walk-bouts.ts): feeding in the active hours of the morning and evening, one drink a day, rest in cover the
// rest of the time. A bout is a walk to its ground, then its own stretch (a forage, a drink, a rest); nothing carries from bout to
// bout but where the last one ended, which is a function of that bout (and, where a group finds no way, of the bouts just before it), so any
// moment can be asked at once. Each member goes by
// its own legs about the group's: they are straight and of constant velocity, which members.wgsl plays.
import { Activity, Body, MotionKey, Nav, Pose, V2 } from './walk-types';
import { unit } from '../seed';
import { smooth } from '../earth';
import { Change, Census, FADE_S, ARRIVE_S, BORN_LIE_S, DYING_S, DEAD_S, GHOST_MOST_S, WALK_IN_SHARE, State } from './walk-census';
import { Bouts, Plan, Way, Kept } from './walk-bouts';
import { standEndOf } from './walk-observe';
import { Creep } from './walk-places';
import { GroupSpec, SUB_S, LEG_SUBS } from './walk-spec';
import { forageGait, slowWalkMs, stepOf, strideM, wholeStrideM } from './walk-gait';
import { Neighbour, Wander, WanderLeg, memberSalt, wanderAt } from './walk-idle';
import { KindOf, canMove, vigilShare } from './walk-kinds';
import { Shore, follows } from './walk-layout';
import { Budget } from './walk-budget';

export { GroupSpec } from './walk-spec';

/** The share of the members that lie at rest (the rest stand, chewing the cud). */
const LIE_SHARE = 0.7;
/** How far a body wanders from its place, in its lengths: standing at rest among the herd, and grazing on its ground before the group's creep begins. */
const REST_WANDER_LENGTHS = 0.5, GRAZE_WANDER_LENGTHS = 1.5;
/** A wandering body keeps this many of its lengths clear of the other members (its personal distance). */
const KEEP_LENGTHS = 1;
/** The share of its walking speed a body steps at while it wanders. */
const WANDER_PACE_SHARE = 0.25;
/** The stream of the draw that tells bodies' sways apart (see `keyOf`). */
const SWAY_STREAM = 70;
/** The share of the members' lengths a change of the young's share moves over (see `youngLook`). */
const YOUNG_BAND = 0.05;

/** A straight stretch of a member's way, before it is told its animal, length and how much it shows; `stride` m is the stride it walks by
 * (none where it stands: the key then holds the stride of a slow walk). */
interface Stretch { p0: V2; v: V2; t0: number; t1: number; heading: number; pose: Pose; phase0: number; stride?: number }
/** A stretch of the group's life planned over one frame of the ground: from real time `t` on, its plans, and the shift of each member's
 * place from the plan's (its place where the stretch began over what the plan gives it there, so a body never jumps when the ground
 * changes under a plan that meets a wall). */
interface Era extends Kept { t: number; shifts: Map<number, V2> }

const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const headingOf = (a: V2, b: V2) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const lerp2 = (a: V2, b: V2, x: number): V2 => [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x];

/** The places in a slot a group's id tells apart. */
const GROUP_PLACES = 2 ** 22;

export class WalkGroup {
  readonly id: number;
  readonly square: number;
  readonly slot: number;
  readonly ranks: [number, number];
  readonly body: Body;
  readonly home: V2;
  readonly census: Census;
  /** The group's bouts and their eras, made when first asked: many groups that exist are never planned (the view's margin). */
  private boutsMade: Bouts | null = null;
  private erasMade: Era[] | null = null;
  private seen: number;
  private latest = -Infinity;

  /** `roamM`: how far from `home` its bodies may go, m (walk-lots.ts `lotRoamM`). */
  constructor(readonly spec: GroupSpec, private nav: Nav, home: V2, readonly roamM: number, mapW: number, census: Census, private kind: KindOf, private budget: Budget) {
    // (A slot holds up to millions of groups; a body's id, this times `GROUP_IDS` and more, is still a whole number of a float.)
    this.id = ((spec.sy * mapW + spec.sx) * 8 + spec.slot) * GROUP_PLACES + spec.index;
    this.square = spec.sy * mapW + spec.sx;
    this.slot = spec.slot;
    this.ranks = spec.ranks;
    this.home = home;
    this.census = census;
    this.body = { kg: spec.adultKg, lengthM: spec.adultM, standM: spec.standM, perMJ: spec.perMJ, walkMs: spec.walkMs, restW: spec.restW };
    this.seen = nav.version;
  }

  private get bouts(): Bouts { return (this.boutsMade ??= new Bouts(this.spec, this.nav, this.home, this.body, () => this.kind)); }

  private get eras(): Era[] { return (this.erasMade ??= [{ t: -Infinity, plans: new Map(), mains: new Map(), shifts: new Map() }]); }

  /** The numbers of the kind now (its warmth changes with the season), and the budget of the frames of the timetable that holds the group now. */
  refresh(kind: KindOf, budget: Budget): void { this.kind = kind; this.budget = budget; }

  /** Whether the group has been planned before (its plan may be at its end; a group new to the view has none). */
  get walked(): boolean { return this.boutsMade !== null; }

  /** Plan the bout that holds `t` (if the frame's budget allows) and the one after it, so a bout's plan is there before its start: whether the
   * bout that holds `t` is planned. A group not planned is not asked for places: it keeps what it has and plans in a later frame. */
  settle(t: number): boolean {
    if (!this.boutsMade) {
      if (!this.budget.open()) return false;
      this.budget.charge(() => this.bouts);
    }
    const n = this.bouts.slotAt(t), era = this.eraAt(t);
    const planned = (k: number): boolean => era.plans.has(k) || (this.budget.open() && (this.budget.charge(() => this.bouts.plan(k, era)), true));
    const now = planned(n);
    if (now) planned(n + 1);
    return now;
  }

  /** How far from its middle the group's bodies reach, m: its widest layout, and a file as long as the group. */
  get reachM(): number { return this.bouts.reachM; }

  /** The bank the group drinks at (none: no liquid in reach it can walk to), the same rule its drinking bouts read (walk-bouts.ts `bankAt`). */
  get bank(): Shore | null { return this.bankKept === undefined ? (this.bankKept = this.bouts.bankAt(0)) : this.bankKept; }
  private bankKept: Shore | null | undefined;
  /** Whether the ground at a point is open to the body (a wall of the ground kept now closes it: no tile is asked for). */
  private readonly open = (x: number, y: number): boolean => !this.nav.onKept(() => this.nav.wall(this.body, x, y));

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
  private rawPiece(plan: Plan, t: number, i: number, crowded = true): Stretch {
    const b = this.bouts, local = t - plan.start, delay = b.delayOf(plan, i), o = (l: typeof plan.from.layout) => (i < 0 ? [0, 0] as V2 : l.at(i));
    const r = i < 0 ? 1 : this.lengthOf(this.ranks[0] + i, t) / this.spec.adultM;
    const oFrom = o(plan.from.layout), oTo = o(plan.main.layout), s = local - delay, w = plan.way;
    if (s < 0) return { p0: add(plan.from.at, oFrom), v: [0, 0], t0: plan.start, t1: plan.start + delay, heading: plan.from.heading, pose: Pose.Stand, phase0: 0 };
    if (s < plan.walkS) return this.walkPiece(plan, w, s, delay, oFrom, oTo, r);
    const at = plan.start + delay + plan.walkS, arrived = add(plan.main.enter, oTo), m = plan.main;
    if (m.activity === Activity.Rest) {
      if (this.lies(i, m.key)) return { p0: arrived, v: [0, 0], t0: at, t1: plan.start + b.boutS, heading: m.heading, pose: Pose.Lie, phase0: 0 };
      return this.wandering(plan, i, t, { place: arrived, t0: at, t1: plan.start + b.boutS, heading: m.heading, hipM: this.spec.standM * r }, Pose.Stand, REST_WANDER_LENGTHS, crowded);
    }
    const trackAt = plan.start + m.trackLocal;
    if (m.drink && local < m.trackLocal) {
      const regroupAt = standEndOf(plan), ofTrack = o(m.drink.after);
      if (t < regroupAt) return { p0: arrived, v: [0, 0], t0: at, t1: regroupAt, heading: m.drink.heading, pose: Pose.HeadDown, phase0: 0 };
      const to = add(m.drink.inland, ofTrack), far = dist(arrived, to);
      return { p0: arrived, v: [(to[0] - arrived[0]) / m.drink.regroupS, (to[1] - arrived[1]) / m.drink.regroupS], t0: regroupAt, t1: trackAt, heading: m.track!.heading, pose: Pose.Walk, phase0: 0, stride: this.strideOver(far, far / m.drink.regroupS, r) };
    }
    const ofTrack = o(m.drink ? m.drink.after : m.layout);
    if (t < trackAt) return this.wandering(plan, i, t, { place: add(m.enter, ofTrack), t0: at, t1: trackAt, heading: m.heading, hipM: this.spec.standM * r }, this.spec.grazes ? Pose.HeadDown : Pose.Stand, GRAZE_WANDER_LENGTHS, crowded);
    return this.foragePiece(plan, m.track!, local - m.trackLocal, i, ofTrack, r);
  }

  /** Whether member `i` lies at rest in the block `key` of the day (the rest stand). */
  private lies(i: number, key: number): boolean { return unit(this.spec.seed[0], i, 9 + key) < LIE_SHARE; }

  /** The stretch of member `i`'s wander `where` (walk-idle.ts) that holds `t`: it stands in `pose` between its short steps, over `rangeLengths` of its
   * length about its place and `KEEP_LENGTHS` of its length clear of the members near it (the middle, -1, and a body that cannot walk stand still;
   * `crowded` false: the neighbours' own wander, which keeps clear of none). */
  private wandering(plan: Plan, i: number, t: number, where: Pick<Wander, 'place' | 't0' | 't1' | 'heading' | 'hipM'>, pose: Pose, rangeLengths: number, crowded: boolean): Stretch {
    const pace = WANDER_PACE_SHARE * this.walkMs();
    if (i < 0 || pace <= 0) return { p0: where.place, v: [0, 0], t0: where.t0, t1: where.t1, heading: where.heading, pose, phase0: 0 };
    const rangeM = rangeLengths * this.spec.adultM, keepM = KEEP_LENGTHS * this.spec.adultM;
    const crowd = crowded ? this.neighbours(plan, i, where.place, 2 * (keepM + rangeM)) : [];
    const leg: WanderLeg = wanderAt({ ...where, seed: this.spec.seed[0], salt: memberSalt(this.ranks[0] + i, plan.n), rangeM, paceMs: pace, keepM, crowd }, t, this.open);
    return { p0: leg.p0, v: leg.v, t0: leg.t0, t1: leg.t1, heading: leg.heading, pose: leg.walks ? Pose.Walk : pose, phase0: 0, stride: leg.walks ? leg.stride : undefined };
  }

  /** The other members of the group whose places in bout `plan` lie within `reachM` m of `place` (member `i`'s): each as it stands or wanders there
   * (without keeping clear of anyone). */
  private neighbours(plan: Plan, i: number, place: V2, reachM: number): Neighbour[] {
    const m = plan.main, rest = m.activity === Activity.Rest, layout = rest || !m.drink ? m.layout : m.drink.after, out: Neighbour[] = [];
    for (const j of layout.near(place[0] - m.enter[0], place[1] - m.enter[1], reachM)) {
      if (j !== i && dist(add(m.enter, layout.at(j)), place) <= reachM) out.push({ at: t => this.placeOf(this.rawPiece(plan, t, j, false), t), stays: rest && this.lies(j, m.key) });
    }
    return out;
  }

  /** The stretch of a walk (member at `delay` s behind the first, offsets `oFrom` to `oTo` over the walk) that holds `s` s into it. */
  private walkPiece(plan: Plan, w: Way, s: number, delay: number, oFrom: V2, oTo: V2, r: number): Stretch {
    const k = s / plan.walkS, last = w.points.length - 1;
    let j = 0;
    while (j < last - 1 && w.at[j + 1] / w.length <= k) j++;
    const f0 = w.length > 0 ? w.at[j] / w.length : 0, f1 = w.length > 0 ? w.at[j + 1] / w.length : 1, t0 = plan.start + delay + f0 * plan.walkS, t1 = plan.start + delay + f1 * plan.walkS;
    const p0 = add(w.points[j], lerp2(oFrom, oTo, f0)), p1 = add(w.points[j + 1], lerp2(oFrom, oTo, f1)), span = Math.max(t1 - t0, 1e-6);
    const heading = dist(w.points[j], w.points[j + 1]) > 1e-9 ? headingOf(w.points[j], w.points[j + 1]) : plan.from.heading;
    const far = w.length + dist(oFrom, oTo), stride = this.strideOver(far, far / plan.walkS, r), v: V2 = [(p1[0] - p0[0]) / span, (p1[1] - p0[1]) / span];
    return dist(p0, p1) > 0 ? { p0, v, t0, t1, heading, pose: Pose.Walk, phase0: (f0 * far) / stride, stride } : { p0, v, t0, t1, heading, pose: Pose.Stand, phase0: 0 };
  }

  /** The stretch of a forage (member `i`, offset `o`, its length `r` of an adult's) that holds `local` s into it: in each `SUB_S` it stands (head
   * down, or head up for the moments it keeps watch) and takes the whole strides of its leg that fall in it (walk-gait.ts `stepOf`), so at each
   * one's end it is where the group's creep has come to and its legs go round whenever it moves. */
  private foragePiece(plan: Plan, f: Creep, local: number, i: number, o: V2, r: number): Stretch {
    const sp = this.spec, legs = f.headings.length, end = plan.start + this.bouts.boutS;
    if (local >= legs * f.legS) return { p0: add(f.points[legs], o), v: [0, 0], t0: plan.start + plan.main.trackLocal + legs * f.legS, t1: end, heading: f.heading, pose: sp.grazes ? Pose.HeadDown : Pose.Stand, phase0: 0 };
    const k = Math.floor(local / f.legS), s = Math.min(Math.floor((local - k * f.legS) / SUB_S), LEG_SUBS - 1);
    const a = f.points[k], b = f.points[k + 1], legM = dist(a, b), along = (m: number): V2 => { const x = legM > 0 ? m / legM : 0; return [a[0] + (b[0] - a[0]) * x + o[0], a[1] + (b[1] - a[1]) * x + o[1]]; };
    const base = plan.start + plan.main.trackLocal, sub0 = base + k * f.legS + s * SUB_S, heading = f.headings[k];
    const watch = unit(sp.seed[0], k * LEG_SUBS + s, 50 + i) < vigilShare(sp.size), down = sp.grazes ? Pose.HeadDown : Pose.Stand;
    const still = (m: number, t0: number, t1: number, up: boolean): Stretch => ({ p0: along(m), v: [0, 0], t0, t1, heading, pose: up ? Pose.Stand : down, phase0: 0 });
    if (legM < 1e-6) return still(0, base + k * f.legS, base + (k + 1) * f.legS, false);
    const gait = forageGait(legM, f.legS, sp.standM * r, f.walkMs), step = stepOf(gait, legM, f.legS, s, LEG_SUBS, SUB_S);
    const into = local - k * f.legS - s * SUB_S, pause = (SUB_S - step.walkS) * unit(sp.seed[0], i, 40);
    if (step.toM <= step.fromM) return still(step.fromM, sub0, sub0 + SUB_S, watch);
    if (into < pause) return still(step.fromM, sub0, sub0 + pause, watch);
    if (into >= pause + step.walkS) return still(step.toM, sub0 + pause + step.walkS, sub0 + SUB_S, false);
    const from = along(step.fromM), to = along(step.toM);
    return { p0: from, v: [(to[0] - from[0]) / step.walkS, (to[1] - from[1]) / step.walkS], t0: sub0 + pause, t1: sub0 + pause + step.walkS, heading, pose: Pose.Walk, phase0: step.phase0, stride: gait.stride };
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

  /** Whether some member's look changes by the clock at `t` (a fade or a growth is under way): the draw's rows are told by this. */
  fading(t: number): boolean { return this.census.fading(t); }

  /** Whether the look of member `rank` changes by the clock at `t`: it is in a change (a fade, a birth, a walk in or off, a death) or the
   * members grow. */
  changing(rank: number, t: number): boolean {
    if (this.census.growing(t)) return true;
    const change = this.census.stateOf(rank - this.ranks[0], t).change;
    return change !== Change.Whole && change !== Change.Gone;
  }

  /** The key of member `rank` at `t`, as its group's timetable has it (a scene may hold the body instead, walk-chases.ts): its stretch of way as
   * the census makes it, its place from the group's plan, or the change it is in (a birth, a walk in or off, a death). */
  keyOf(rank: number, t: number): MotionKey {
    const i = rank - this.ranks[0], st = this.census.stateOf(i, t), len = this.lengthOf(rank, t);
    const made = this.changed(st, i, this.pieceOf(t, i), len / this.spec.adultM);
    const cycle = made.piece.pose === Pose.Walk || made.piece.pose === Pose.Run;
    // (A body that does not walk has no gait phase: its key holds the draw its sway is told apart by, members.wgsl `sway_of`.)
    return { ...made.piece, phase0: cycle ? made.piece.phase0 : unit(this.spec.seed[0], rank, SWAY_STREAM), stride: made.piece.stride ?? this.slowStrideM(len / this.spec.adultM), animal: this.spec.animal, lengthM: len, alpha: made.alpha };
  }

  /** The piece and the share shown of a member in change `st` at `t`, given the plan's piece `base` of it. */
  private changed(st: State, i: number, base: Stretch, r: number): { piece: Stretch; alpha: number } {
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
        return { piece: { p0: from, v: [(to[0] - from[0]) / ARRIVE_S, (to[1] - from[1]) / ARRIVE_S], t0: at, t1: end, heading: headingOf(from, to), pose: Pose.Walk, phase0: 0, stride: this.strideOver(dist(from, to), dist(from, to) / ARRIVE_S, r) }, alpha: fadeIn };
      }
      case Change.Leave: {
        const p0 = this.placeOf(this.pieceOf(at, i), at), speed = this.walkMs() * WALK_IN_SHARE, reach = this.clear(p0, st.way, speed * GHOST_MOST_S);
        return { piece: { p0, v: [(reach[0] - p0[0]) / GHOST_MOST_S, (reach[1] - p0[1]) / GHOST_MOST_S], t0: at, t1: at + GHOST_MOST_S, heading: Math.atan2(st.way[1], st.way[0]), pose: Pose.Walk, phase0: 0, stride: this.strideOver(dist(p0, reach), dist(p0, reach) / GHOST_MOST_S, r) }, alpha: st.age > GHOST_MOST_S - FADE_S ? smooth(0, 1, (GHOST_MOST_S - st.age) / FADE_S) : 1 };
      }
      default: {
        const p = this.placeOf(this.pieceOf(at, i), at), lying = st.age < DYING_S;
        return { piece: { ...held(p, lying ? Pose.Lie : Pose.Dead, lying ? at + DYING_S : at + DEAD_S), t0: lying ? at : at + DYING_S }, alpha: st.age > DEAD_S - FADE_S ? smooth(0, 1, (DEAD_S - st.age) / FADE_S) : 1 };
      }
    }
  }

  /** The stride, m, of a body `r` of an adult's length that walks `distM` m at `v` m/s: whole strides over the way (walk-gait.ts). */
  private strideOver(distM: number, v: number, r: number): number { return wholeStrideM(distM, this.spec.standM * r, v); }

  /** The stride of a body `r` of an adult's length at its slow walk, m: what a key that stands holds. */
  private slowStrideM(r: number): number { return strideM(this.spec.standM * r, slowWalkMs(this.spec.walkMs)); }

  /** The walking speed of the kind now, m/s. */
  private walkMs(): number { return canMove(this.kind) ? this.kind.walkMs : 0; }

  /** The point `reach` m from `to` toward `way` (a unit vector), shortened till the ground there is open to the body. */
  private clear(to: V2, way: V2, reach: number): V2 {
    let r = reach;
    for (let tries = 0; tries < 5 && r > 0 && this.nav.wall(this.body, to[0] + way[0] * r, to[1] + way[1] * r); tries++) r /= 2;
    return [to[0] + way[0] * r, to[1] + way[1] * r];
  }
}
