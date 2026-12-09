// A group's bouts: which bout each stretch of the real clock is, where it is spent and how the group gets there (walk-group.ts plays
// it as keys). The day on the page's clock has two active windows, one each side of midday, and rest in cover the rest of the time
// (grazers' feeding is bimodal: Owen-Smith 1998, from memory). In an active window a bout is a forage with the chance that makes the
// day's feeding the share of it the core says the kind is out eating; one bout a day (more where the core says so) is a drink where
// open liquid is in reach: the group walks to the bank, stands head down there and goes on grazing from it. Where one bout ends is a
// function of that bout alone (so any moment can be asked at once): a forage ends where its creep has come to, a rest where it
// lies, a drink where its creep ends.
import { Activity, Body, Nav, V2 } from './walk-types';
import { DAY_S } from './between';
import { unit } from './walk-seed';
import { Company, KindOf, canMove, drinksADay, foragePace, forageShare } from './walk-kinds';
import { Layout, OPEN_LIQUID_M, Shore, bank, layoutsOf, regroupM, shoreFrom } from './walk-layout';

/** The bout of a mammal of 1 kg, s, and the power of its mass it grows as (Calder 1984: physiological times scale as mass to the
 * quarter; anchored so a 100 kg grazer feeds for about 1.5 h at a stretch). */
const BOUT_1KG_S = 1700, BOUT_EXP = 0.25;
/** The blocks of a day (dawn window, midday, dusk window, night): a group rests in one place a block. */
export const BLOCKS_A_DAY = 4;
/** The windows of the day (shares of it) in which a group is active: dawn to the morning, and the afternoon to dusk. */
const WINDOWS = [[0.22, 0.42], [0.58, 0.78]];
/** The share of the day the windows take. */
const WINDOWS_SHARE = 0.4;
/** The walk to a bout's ground takes no more than this share of the bout, and a group ranges no farther than it walks in this share of
 * one (the way has room for its detours). */
const TRAVEL_MOST_SHARE = 0.4, TRAVEL_REACH_SHARE = 0.1;
/** The share of its walking speed a group walks to its ground at (the rest is room for the members' offsets to change on the way), and
 * at which its members change their places where they stand. */
const TRAVEL_PACE = 0.85, REGROUP_SHARE = 0.4;
/** The share of the time a forager steps: a grazer stands and steps in turn, a kind that takes prey patrols walking all the time. */
const GRAZE_STEP_DUTY = 0.5, HUNT_STEP_DUTY = 1;
/** A forager goes in strides: in each `SUB_S` s it stands for part of it and walks for the share of it its kind steps. A forage leg is
 * `LEG_SUBS` of them (`LEG_S` s) long and goes one way, turning at most `TURN_MOST` rad either way of the last, trying other ways `LEG_TRIES`
 * times when its way is closed, looked at for liquid every `LEG_SAMPLE_M` m. A group picks its ground among `STOP_TRIES` tries. */
export const SUB_S = 30, LEG_SUBS = 6, LEG_S = SUB_S * LEG_SUBS;
const TURN_MOST = 1.8, LEG_TRIES = 6, LEG_SAMPLE_M = 10, STOP_TRIES = 6;
/** A group rests where the cover is thickest of `REST_TRIES` tries about its home. */
export const REST_TRIES = 6;
/** The points about a group's middle looked at for liquid or cliff, so its members do not stand in it: a ring of this many at each
 * of these shares of its radius. */
const CLEAR_POINTS = 8, CLEAR_RINGS = [1, 0.7, 0.4], INLAND_STEPS = [1, 1.5, 2.5, 4];
/** A drink takes `DRINK_1KG_S` s of a mammal of 1 kg (as its mass to the quarter), no more than `DRINK_MOST_SHARE` of a bout. */
const DRINK_1KG_S = 100, DRINK_MOST_SHARE = 0.15;
/** The lengths from one member to the next as a pack walks in file. */
const FILE_GAP_LENGTHS = 1.3;
/** The work a search for a way round the ground may take, ms (nav.path counts its nodes by it, so a way is the same each time). */
const PATH_BUDGET_MS = 5;
/** Plans kept at once, and how many bouts a rest that cannot walk stays where the bout before left it, at most. */
const PLANS_KEPT = 6, STAY_MOST = 4;
/** How many bouts back a plan looks to know where its group stands when the bout starts. */
const STAND_DEPTH = 2;
const TAU = 2 * Math.PI;

/** What a group is made of: its square (column `sx`, row `sy`, `side` m wide), its slot, its place among the slot's groups, its company
 * and the members it holds at most and their ranks, its draws; its home range's radius, m, its animal (the library's index), whether that
 * animal grazes with its head down, how much of its time its kind steps while it forages, the creep's share of its walk; the mass, kg, and
 * length, m, of an adult and the length of a young member, the height an adult stands, m, its walking speed when the group was made,
 * m/s, the work of its walk, J a m, and its upkeep at rest, W. */
export interface GroupSpec {
  sx: number; sy: number; side: number; slot: number; index: number; company: Company; size: number; ranks: [number, number]; seed: [number, number];
  range: number; animal: number; grazes: boolean; stepDuty: number;
  adultKg: number; adultM: number; youngM: number; standM: number; walkMs: number; perMJ: number; restW: number;
}
/** The share of the time a forager of a kind that takes prey (or not) steps. */
export const stepDutyOf = (hunter: boolean): number => (hunter ? HUNT_STEP_DUTY : GRAZE_STEP_DUTY);

/** A way of straight legs: its points and the length at each. */
export interface Way { points: V2[]; at: number[]; length: number }
/** The forage of a bout: the points of its legs (one more than the legs), the heading of each leg, how long a leg takes, and the
 * heading it ends facing. The legs are whole: what is left of the bout after them is spent standing where the last ends. */
export interface Creep { points: V2[]; headings: number[]; legS: number; heading: number }
/** Where members stand at a bout's end, and which way they face. */
export interface Place { at: V2; layout: Layout; heading: number }
/** What a bout is apart from the walk to it: its activity, the key of the place it rests at (its block of the day), where the walk ends
 * and how the members stand there, which way they face, the creep (a forage, and a drink after its stand), when the creep begins, s into
 * the bout, and where and how the bout ends. A drink: how long the stand takes, the regroup after it, the layout after. */
export interface Main {
  activity: Activity; key: number; enter: V2; layout: Layout; heading: number; track: Creep | null; trackLocal: number; exit: Place;
  drink: { heading: number; regroupS: number; after: Layout; inland: V2 } | null;
}
/** A bout planned: its number, when it starts, its main, the place the bout before ended at, the walk between them, how long that takes
 * the first member and the last. */
export interface Plan { n: number; start: number; activity: Activity; main: Main; from: Place; way: Way; walkS: number; lagS: number; travelS: number }
/** What the plans of an era are kept in. */
export interface Kept { plans: Map<number, Plan>; mains: Map<number, Main> }

/** The length of a bout of a group of adults of `kg` kg, s. */
export const boutSOf = (kg: number): number => BOUT_1KG_S * Math.pow(Math.max(kg, 1e-6), BOUT_EXP);
/** How far from its home a group of `spec` ranges for its bouts, m: its home range, and no farther than it walks (at `warmMs`, its
 * walk at its full work; none known: `spec.walkMs`) in `TRAVEL_REACH_SHARE` of a bout; none where it cannot walk. */
export const rangeReachM = (spec: Pick<GroupSpec, 'adultKg' | 'range' | 'walkMs'>, warmMs: number): number =>
  spec.walkMs > 0 ? Math.min(spec.range, TRAVEL_REACH_SHARE * boutSOf(spec.adultKg) * (warmMs > 0 ? warmMs : spec.walkMs)) : 0;

export class Bouts {
  readonly boutS: number;
  private readonly slotShift: number;
  private readonly dayShift: number;
  private readonly reach: number;
  private readonly layouts: { about: Layout; rest: Layout };
  readonly reachM: number;

  constructor(private spec: GroupSpec, private nav: Nav, private home: V2, private body: Body, private kind: () => KindOf) {
    this.boutS = boutSOf(spec.adultKg);
    this.slotShift = this.boutS * unit(spec.seed[0], spec.seed[1], 96);
    this.dayShift = DAY_S * unit(spec.seed[0], spec.seed[1], 97);
    this.reach = rangeReachM(spec, kind().warmMs);
    this.layouts = layoutsOf(spec.company, spec.size, spec.adultM, spec.seed, unit(spec.seed[0], spec.seed[1], 5));
    this.reachM = Math.max(this.layouts.about.radius, this.layouts.rest.radius, spec.company === Company.Pack ? spec.size * FILE_GAP_LENGTHS * spec.adultM : 0);
  }

  /** The bout that holds real time `t`. */
  slotAt(t: number): number { return Math.floor((t + this.slotShift) / this.boutS); }

  private draw(n: number, k: number): number { return unit(this.spec.seed[0] ^ Math.imul(n, 92821), this.spec.seed[1], k); }
  private startOf(n: number): number { return n * this.boutS - this.slotShift; }
  private inside(p: V2): boolean {
    const s = this.spec, x = p[0] - s.sx * s.side, y = p[1] - s.sy * s.side;
    return x >= 0 && y >= 0 && x <= s.side && y <= s.side && Math.hypot(p[0] - this.home[0], p[1] - this.home[1]) <= this.reach;
  }
  private around(n: number, k: number): V2 {
    const a = TAU * this.draw(n, 110 + 2 * k), r = this.reach * Math.sqrt(this.draw(n, 111 + 2 * k));
    return [this.home[0] + r * Math.cos(a), this.home[1] + r * Math.sin(a)];
  }
  /** The members of the group along the bank `shore`. */
  private bankOf(shore: Shore): Layout {
    return bank(this.spec.size, this.spec.adultM, shore.heading, shore.at, (x, y) => this.nav.depthAt(x, y) >= OPEN_LIQUID_M);
  }
  /** Whether a group whose members stand up to `radius` m from `p` has open ground all about: `p` and points of rings of that circle. */
  private clear(p: V2, radius: number): boolean {
    for (let k = 0; k < (radius > 0 ? CLEAR_POINTS * CLEAR_RINGS.length : 0); k++) {
      const a = (TAU * k) / CLEAR_POINTS, r = radius * CLEAR_RINGS[Math.floor(k / CLEAR_POINTS)];
      if (this.nav.wall(this.body, p[0] + r * Math.cos(a), p[1] + r * Math.sin(a))) return false;
    }
    return !this.nav.wall(this.body, p[0], p[1]);
  }
  /** Whether the walk may go from home to `p`, the members standing up to `radius` m from it: the ground is open and there is a way to it. */
  private open(p: V2, radius = 0): boolean { return this.inside(p) && this.clear(p, radius) && this.nav.path(this.body, this.home, p, PATH_BUDGET_MS) !== null; }

  /** The diel block a bout is in (0 dawn window, 1 midday, 2 dusk window, 3 night) and the key of its place of rest. */
  private blockOf(n: number): { block: number; key: number; window: number } {
    const day = (this.startOf(n) + this.boutS / 2 + this.dayShift) / DAY_S, u = day - Math.floor(day);
    const window = WINDOWS.findIndex(([a, b]) => u >= a && u < b), block = window >= 0 ? 2 * window : u >= WINDOWS[0][1] && u < WINDOWS[1][0] ? 1 : 3;
    return { block, window, key: BLOCKS_A_DAY * Math.floor(day - WINDOWS[0][0]) + block };
  }

  /** Whether bout `n` is one of the day's drinks: each day's window and the moment in it drawn, the bout that holds the moment. */
  private drinkBout(n: number, drinks: number): boolean {
    const day = Math.floor((this.startOf(n) + this.dayShift) / DAY_S);
    for (let d = day - 1; d <= day + 1; d++) {
      const count = Math.floor(drinks) + (unit(d, this.spec.seed[0], 149) < drinks - Math.floor(drinks) ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const [a, b] = WINDOWS[Math.floor(2 * unit(d, this.spec.seed[0], 150 + k)) % 2], moment = (d + a + (b - a) * unit(d, this.spec.seed[1], 160 + k)) * DAY_S - this.dayShift;
        if (Math.floor((moment + this.slotShift) / this.boutS) === n) return true;
      }
    }
    return false;
  }

  /** The bank the group drinks at when the rings of its search start at angle `turn` rad (walk-layout.ts `shoreFrom`): one with open
   * ground inland of it that the group can walk to. */
  bankAt(turn: number): Shore | null {
    return shoreFrom((x, y) => this.nav.depthAt(x, y), this.home, this.reach, this.spec.adultM, turn, p => this.inside(p), s => this.open(s.at) && this.inlandOf(s, this.layouts.about.radius) !== null);
  }

  private shoreOf(n: number): Shore | null { return this.bankAt(TAU * this.draw(n, 140)); }

  /** The point inland of the bank that a group whose members stand up to `radius` m from it grazes on from: the nearest of a few
   * distances back from the water (`INLAND_STEPS`, in body lengths over `radius`) with open ground all about; none where there is none. */
  private inlandOf(shore: Shore, radius: number): V2 | null {
    for (const k of INLAND_STEPS) {
      const far = k * (radius + 2 * this.spec.adultM), p: V2 = [shore.at[0] - Math.cos(shore.heading) * far, shore.at[1] - Math.sin(shore.heading) * far];
      if (this.inside(p) && this.clear(p, radius)) return p;
    }
    return null;
  }

  /** The thickest cover of a few tries about home that is open to the group: where bout block `key` is spent resting. */
  private restOf(key: number): V2 {
    let best = this.home, cover = this.nav.canopyAt(this.home[0], this.home[1]);
    for (let k = 0; k < REST_TRIES; k++) {
      const p = this.around(key, k), c = this.nav.canopyAt(p[0], p[1]);
      if (c > cover && this.open(p, this.layouts.rest.radius)) { best = p; cover = c; }
    }
    return best;
  }

  /** Whether `p` and `q` have no ground the nav closes between them. */
  private straight(a: V2, b: V2): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / LEG_SAMPLE_M));
    for (let i = 0; i <= n; i++) if (this.nav.wall(this.body, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)) return false;
    return true;
  }

  /** The creep of bout `n` from `start` over `legs` legs of `creepM` m. */
  private creep(n: number, start: V2, legs: number, creepM: number): Creep {
    const radius = this.layouts.about.radius;
    const points = [start], headings: number[] = [];
    let heading = TAU * this.draw(n, 100);
    for (let k = 0; k < legs; k++) {
      const p = points[k];
      let next = p;
      for (let tries = 0; tries < LEG_TRIES && creepM > 0 && next === p; tries++) {
        const a = tries === 0 ? heading + (this.draw(n, 200 + k * LEG_TRIES) - 0.5) * 2 * TURN_MOST : TAU * this.draw(n, 200 + k * LEG_TRIES + tries);
        const q: V2 = [p[0] + creepM * Math.cos(a), p[1] + creepM * Math.sin(a)];
        if (this.inside(q) && this.clear(q, radius) && this.straight(p, q)) { next = q; heading = a; }
      }
      points.push(next);
      headings.push(heading);
    }
    return { points, headings, legS: LEG_S, heading };
  }

  /** What bout `n` is: a drink in the day's moments where there is a bank (and the kind drinks), a forage in the active windows by
   * the chance that makes the kind's feeding its share of the day, else a rest; a cold body that cannot move rests. */
  private activityOf(n: number): { activity: Activity; shore: Shore | null } {
    const kind = this.kind(), { window } = this.blockOf(n);
    if (!canMove(kind) || window < 0) return { activity: Activity.Rest, shore: null };
    if (this.drinkBout(n, drinksADay(kind))) {
      const shore = this.shoreOf(n);
      if (shore) return { activity: Activity.Drink, shore };
    }
    return { activity: this.draw(n, 1) < forageShare(kind) / WINDOWS_SHARE ? Activity.Forage : Activity.Rest, shore: null };
  }

  /** Bout `n` apart from the walk to it. A rest of a body that cannot walk stays where the bout before ended (`stay` bouts back at most). */
  private mainOf(n: number, kept: Kept, stay = 0): Main {
    const held = kept.mains.get(n);
    if (held) return held;
    const kind = this.kind(), { activity, shore } = this.activityOf(n), { key } = this.blockOf(n);
    let main: Main;
    if (activity === Activity.Rest) main = this.restMain(n, key, !canMove(kind) && stay < STAY_MOST ? this.exitOf(n - 1, kept, stay + 1).at : this.restOf(key));
    else main = this.trackMain(n, key, activity, shore, (shore ? this.inlandOf(shore, this.layouts.about.radius) : null) ?? this.stopOf(n));
    kept.mains.set(n, main);
    return main;
  }

  /** A rest at `there`: the members lie or stand as they did, in the rest layout. */
  private restMain(n: number, key: number, there: V2): Main {
    const heading = this.draw(n, 99) * TAU, layout = this.layouts.rest;
    return { activity: Activity.Rest, key, enter: there, layout, heading, track: null, trackLocal: this.boutS, exit: { at: there, layout, heading }, drink: null };
  }

  /** A forage from `start` (or, with a `shore`, a drink at the bank first and the walk inland to `start` after it), the creep as long as
   * the bout leaves after the walk, the drink and the regroup. */
  private trackMain(n: number, key: number, activity: Activity, shore: Shore | null, start: V2): Main {
    const sp = this.spec, kind = this.kind(), about = this.layouts.about, speed = sp.walkMs > 0 ? Math.max(kind.walkMs, 0) : 0;
    const creepM = Math.min(foragePace(kind), sp.stepDuty * speed) * LEG_S, bankLayout = shore ? this.bankOf(shore) : about;
    const drinkS = activity === Activity.Drink ? Math.min(DRINK_1KG_S * Math.pow(Math.max(sp.adultKg, 1e-6), BOUT_EXP), DRINK_MOST_SHARE * this.boutS) : 0;
    const regroupS = shore ? (regroupM(bankLayout, about) + Math.hypot(start[0] - shore.at[0], start[1] - shore.at[1])) / (REGROUP_SHARE * Math.max(speed, 1e-3)) : 0;
    const trackLocal = TRAVEL_MOST_SHARE * this.boutS + drinkS + regroupS, legs = Math.max(0, Math.floor((this.boutS - trackLocal) / LEG_S)), track = this.creep(n, start, legs, creepM);
    return {
      activity, key, enter: shore ? shore.at : start, layout: bankLayout, heading: shore ? shore.heading : track.heading, track, trackLocal,
      exit: { at: track.points[track.points.length - 1], layout: about, heading: track.heading },
      drink: shore ? { heading: shore.heading, regroupS, after: about, inland: start } : null,
    };
  }

  /** What bout `n` is for a group that finds no way to its ground (`main`'s): it spends the bout where it stands, `at`: a rest lies
   * there, any other bout is a forage from there. */
  private staying(n: number, at: V2, main: Main): Main {
    return main.activity === Activity.Rest ? this.restMain(n, main.key, at) : this.trackMain(n, main.key, Activity.Forage, null, at);
  }

  /** Where bout `n` ends. */
  private exitOf(n: number, kept: Kept, stay = 0): Place { return this.mainOf(n, kept, stay).exit; }

  /** The place bout `n` forages from: the first of a few about the home that is open and has a way to it from the home. */
  private stopOf(n: number): V2 {
    if (this.reach <= 0) return this.home;
    for (let k = 0; k < STOP_TRIES; k++) {
      const p = this.around(n, k);
      if (this.open(p, this.layouts.about.radius)) return p;
    }
    return this.home;
  }

  /** The way of straight legs from `a` to `b` round the ground the nav closes (else by the home); none where no way is found. */
  private wayOf(a: V2, b: V2): Way | null {
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3) return { points: [a, b], at: [0, 0], length: 0 };
    const direct = this.nav.path(this.body, a, b, PATH_BUDGET_MS), out = this.nav.path(this.body, a, this.home, PATH_BUDGET_MS), back = this.nav.path(this.body, this.home, b, PATH_BUDGET_MS);
    const points = direct ?? (out && back ? [...out, ...back.slice(1)] : null);
    if (!points) return null;
    const at = [0];
    points.forEach((p, i) => { if (i > 0) at.push(at[i - 1] + Math.hypot(points[i - 1][0] - p[0], points[i - 1][1] - p[1])); });
    return { points, at, length: at[at.length - 1] };
  }

  /** Bout `n`, planned: the walk from where bout `n - 1` was planned to end to where this one's ground is. Where there is no way to
   * it, or the walk would take over `TRAVEL_MOST_SHARE` of the bout, the group spends the bout where it stands (a body never goes
   * faster than its gait, roadmap 5.9). The bout before is planned in its turn, `depth` bouts back at most: beyond them it ended where
   * its own ground says. */
  plan(n: number, kept: Kept, depth = 0): Plan {
    const held = kept.plans.get(n);
    if (held) return held;
    for (const key of [...kept.plans.keys()]) if (key < n - PLANS_KEPT) { kept.plans.delete(key); kept.mains.delete(key); }
    const sp = this.spec, ground = this.mainOf(n, kept), from = depth < STAND_DEPTH ? this.plan(n - 1, kept, depth + 1).main.exit : this.exitOf(n - 1, kept);
    const speed = TRAVEL_PACE * (canMove(this.kind()) ? this.kind().walkMs : 0);
    const lagOf = (len: number, to: Main) => (speed > 0 && len > 0 ? (sp.company === Company.Pack ? (sp.size - 1) * FILE_GAP_LENGTHS * sp.adultM : sp.company === Company.Herd ? 2 * Math.max(from.layout.radius, to.layout.radius) : 0) / speed : 0);
    const walkOf = (w: Way, to: Main) => Math.max(speed > 0 ? w.length / speed : 0, regroupM(from.layout, to.layout) / (REGROUP_SHARE * Math.max(speed, this.kind().walkMs, 1e-3)));
    let main = ground, way = sp.walkMs > 0 ? this.wayOf(from.at, main.enter) : null;
    if (!way || walkOf(way, main) + lagOf(way.length, main) > TRAVEL_MOST_SHARE * this.boutS) {
      main = this.staying(n, from.at, ground);
      way = { points: [from.at, from.at], at: [0, 0], length: 0 };
    }
    const walkS = walkOf(way, main), lagS = lagOf(way.length, main);
    const made: Plan = { n, start: this.startOf(n), activity: main.activity, main, from, way, walkS, lagS, travelS: walkS + lagS };
    kept.plans.set(n, made);
    return made;
  }

  /** How long member `i` waits after the first before it walks (the middle, -1, half the group's lag): a pack goes in a tight file, a
   * herd in a loose one, whose members start a draw of its lag apart. */
  delayOf(plan: Plan, i: number): number {
    if (i < 0) return plan.lagS / 2;
    const sp = this.spec;
    return plan.lagS * (sp.company === Company.Pack ? i / Math.max(sp.size - 1, 1) : unit(sp.seed[0], i, 45));
  }

  /** Whether the plan meets a wall of the ground now: its way, its creep or its place. Only the ground kept is read: a tile not
   * read says nothing new of the plan, and asking for the tiles a far way crosses would push out those in sight. */
  meetsWall(plan: Plan): boolean {
    const legs: V2[][] = [plan.way.points, plan.main.track?.points ?? [], [plan.main.enter]];
    return this.nav.onKept(() => legs.some(points => points.some((q, j) => (j > 0 && !this.straight(points[j - 1], q)) || this.nav.wall(this.body, q[0], q[1]))));
  }
}
