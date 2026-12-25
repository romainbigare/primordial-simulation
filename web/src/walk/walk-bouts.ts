// A group's bouts, planned: what each is (a rest, a forage or a drink), where the group goes for it and the walk there (walk-group.ts
// plays it as keys). In an active window a bout is a forage with the chance that makes the feeding the share of a true day the core
// says the kind is out eating (all of it in the light the walk's day shows, walk-day.ts); one bout a day (more where the core says so) is a drink where open liquid is in reach: the group walks to the
// bank, stands head down there and goes on grazing from it. Where one bout ends is a function of that bout alone (so any moment can be
// asked at once): a forage ends where its creep has come to, a rest where it lies, a drink where its creep ends. The clock of the day
// is walk-day.ts, the ground of the bouts walk-places.ts.
import { Activity, Body, Nav, V2 } from './walk-types';
import { Company, KindOf, canMove, drinksADay, foragePace, forageShare } from './walk-kinds';
import { Layout, Shore, layoutsOf, regroupM, withTurns } from './walk-layout';
import { Stance, lengthShareOf, turnOf } from './walk-stance';
import { Forage } from './walk-forage';
import { unit } from '../seed';
import { Day, WINDOWS_SHARE } from './walk-day';
import { Creep, PATH_BUDGET_MS, Places, TAU } from './walk-places';
import { BOUT_EXP, GroupSpec, LEG_S } from './walk-spec';

/** The walk to a bout's ground takes no more than this share of the bout. */
const TRAVEL_MOST_SHARE = 0.4;
/** The share of its walking speed a group walks to its ground at (the rest is room for the members' offsets to change on the way), and
 * at which its members change their places where they stand. */
const TRAVEL_PACE = 0.85, REGROUP_SHARE = 0.4;
/** A drink takes `DRINK_1KG_S` s of a mammal of 1 kg (as its mass to the quarter), no more than `DRINK_MOST_SHARE` of a bout. */
const DRINK_1KG_S = 100, DRINK_MOST_SHARE = 0.15;
/** The lengths from one member to the next as a pack walks in file. */
const FILE_GAP_LENGTHS = 1.3;
/** Plans kept at once, and how many bouts a rest that cannot walk stays where the bout before left it, at most. */
const PLANS_KEPT = 6, STAY_MOST = 4;
/** How many bouts back a plan looks to know where its group stands when the bout starts. */
const STAND_DEPTH = 2;

/** A way of straight legs: its points and the length at each. */
export interface Way { points: V2[]; at: number[]; length: number }
/** Where members stand at a bout's end, the group's way there and, by the layout, how far each is turned from it. */
export interface Place { at: V2; layout: Layout; heading: number }
/** What a bout is apart from the walk to it: its activity, the key of the place it rests at (its block of the day), where the walk ends
 * and how the members stand there, the group's way, the creep (a forage, and a drink after its stand) and how its members walk it, when the creep begins, s into
 * the bout, and where and how the bout ends. A drink: how long the stand takes, the regroup after it, the layout after. */
interface Main {
  activity: Activity; key: number; enter: V2; layout: Layout; heading: number; track: Creep | null; forage: Forage | null; trackLocal: number; exit: Place;
  drink: { regroupS: number; after: Layout; inland: V2 } | null;
}
/** A bout planned: its number, when it starts, its main, the place the bout before ended at, the walk between them, how long that takes
 * the first member and the last. */
export interface Plan { n: number; start: number; activity: Activity; main: Main; from: Place; way: Way; walkS: number; lagS: number; travelS: number }
/** What the plans of an era are kept in. */
export interface Kept { plans: Map<number, Plan>; mains: Map<number, Main> }

/** How far from its middle a group's bodies stand, m: its widest layout, and for a pack a file as long as the group. */
const layoutReachM = ({ about, rest }: { about: Layout; rest: Layout }, company: Company, size: number, adultM: number): number =>
  Math.max(about.radius, rest.radius, company === Company.Pack ? size * FILE_GAP_LENGTHS * adultM : 0);
/** The most `layoutReachM` any group of `size` members of length `adultM` m of company `company` has, whatever its draws. */
export const reachMostM = (company: Company, size: number, adultM: number): number => layoutReachM(layoutsOf(company, size, adultM, [0, 0], 1), company, size, adultM);

export class Bouts {
  readonly boutS: number;
  readonly reachM: number;
  private readonly day: Day;
  private readonly places: Places;

  constructor(private spec: GroupSpec, private nav: Nav, private home: V2, private body: Body, private kind: () => KindOf) {
    this.day = new Day(spec);
    this.boutS = this.day.boutS;
    this.places = new Places(spec, nav, home, body, kind().warmMs, (n, k) => this.day.draw(n, k));
    this.reachM = layoutReachM(this.places.layouts, spec.company, spec.size, spec.adultM);
  }

  /** The bout that holds real time `t`. */
  slotAt(t: number): number { return this.day.slotAt(t); }

  /** The bank the group drinks at when the rings of its search start at angle `turn` rad (walk-places.ts `bankAt`). */
  bankAt(turn: number): Shore | null { return this.places.bankAt(turn); }

  private shoreOf(n: number): Shore | null { return this.places.bankAt(TAU * this.day.draw(n, 140)); }

  /** What bout `n` is: a drink in the day's moments where there is a bank (and the kind drinks), a forage in the active windows by
   * the chance that makes the kind's feeding its share of a true day, else a rest; a cold body that cannot move rests. */
  private activityOf(n: number): { activity: Activity; shore: Shore | null } {
    const kind = this.kind(), { window } = this.day.blockOf(n);
    if (!canMove(kind) || window < 0) return { activity: Activity.Rest, shore: null };
    if (this.day.drinkBout(n, drinksADay(kind))) {
      const shore = this.shoreOf(n);
      if (shore) return { activity: Activity.Drink, shore };
    }
    return { activity: this.day.draw(n, 1) < forageShare(kind) / WINDOWS_SHARE ? Activity.Forage : Activity.Rest, shore: null };
  }

  /** Bout `n` apart from the walk to it. A rest of a body that cannot walk stays where the bout before ended (`stay` bouts back at most). */
  private mainOf(n: number, kept: Kept, stay = 0): Main {
    const held = kept.mains.get(n);
    if (held) return held;
    const kind = this.kind(), { activity, shore } = this.activityOf(n), { key } = this.day.blockOf(n);
    let main: Main;
    if (activity === Activity.Rest) main = this.restMain(n, key, !canMove(kind) && stay < STAY_MOST ? this.exitOf(n - 1, kept, stay + 1).at : this.places.restOf(key));
    else main = this.trackMain(n, key, activity, shore, (shore ? this.places.inlandOf(shore, this.places.layouts.about.radius) : null) ?? this.places.stopOf(n));
    kept.mains.set(n, main);
    return main;
  }

  /** `layout` with each member turned as it stands in bout `n`. */
  private stances(layout: Layout, n: number, stand: Stance): Layout {
    const { seed, ranks } = this.spec;
    return withTurns(layout, i => turnOf(seed[0], ranks[0] + i, n, stand));
  }

  /** A rest at `there`: the members lie or stand each its own way, in the rest layout. */
  private restMain(n: number, key: number, there: V2): Main {
    const heading = this.day.draw(n, 99) * TAU, layout = this.stances(this.places.layouts.rest, n, Stance.Rest);
    return { activity: Activity.Rest, key, enter: there, layout, heading, track: null, forage: null, trackLocal: this.boutS, exit: { at: there, layout, heading }, drink: null };
  }

  /** A forage from `start` (or, with a `shore`, a drink at the bank first and the walk inland to `start` after it), the creep as long as
   * the bout leaves after the walk, the drink and the regroup. */
  private trackMain(n: number, key: number, activity: Activity, shore: Shore | null, start: V2): Main {
    const sp = this.spec, kind = this.kind(), about = this.places.layouts.about, speed = sp.walkMs > 0 ? Math.max(kind.walkMs, 0) : 0;
    const creepM = Math.min(foragePace(kind), sp.stepDuty * speed) * LEG_S, bankLayout = shore ? this.places.bankOf(shore, n) : this.stances(about, n, Stance.Graze);
    const drinkS = activity === Activity.Drink ? Math.min(DRINK_1KG_S * Math.pow(Math.max(sp.adultKg, 1e-6), BOUT_EXP), DRINK_MOST_SHARE * this.boutS) : 0;
    const regroupS = shore ? (regroupM(bankLayout, about) + Math.hypot(start[0] - shore.at[0], start[1] - shore.at[1])) / (REGROUP_SHARE * Math.max(speed, 1e-3)) : 0;
    const trackLocal = TRAVEL_MOST_SHARE * this.boutS + drinkS + regroupS, legs = Math.max(0, Math.floor((this.boutS - trackLocal) / LEG_S)), track = this.places.creep(n, start, legs, creepM, speed);
    const forage = new Forage(sp, track, about, n, this.places.openAt);
    // (Each member faces at the bout's end the way of its own last step, else as it stood before the first.)
    const left = withTurns(about, i => {
      const rank = sp.ranks[0] + i, before = track.heading + turnOf(sp.seed[0], rank, n, Stance.Graze);
      return forage.lastWay(i, sp.standM * lengthShareOf(sp.seed[0], rank), before) - track.heading;
    });
    return {
      activity, key, enter: shore ? shore.at : start, layout: bankLayout, heading: shore ? shore.heading : track.heading, track, forage, trackLocal,
      exit: { at: track.points[track.points.length - 1], layout: left, heading: track.heading },
      drink: shore ? { regroupS, after: about, inland: start } : null,
    };
  }

  /** What bout `n` is for a group that finds no way to its ground (`main`'s): it spends the bout where it stands, `at`: a rest lies
   * there, any other bout is a forage from there. */
  private staying(n: number, at: V2, main: Main): Main {
    return main.activity === Activity.Rest ? this.restMain(n, main.key, at) : this.trackMain(n, main.key, Activity.Forage, null, at);
  }

  /** Where bout `n` ends. */
  private exitOf(n: number, kept: Kept, stay = 0): Place { return this.mainOf(n, kept, stay).exit; }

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
    const made: Plan = { n, start: this.day.startOf(n), activity: main.activity, main, from, way, walkS, lagS, travelS: walkS + lagS };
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
    return this.nav.onKept(() => legs.some(points => points.some((q, j) => (j > 0 && !this.places.straight(points[j - 1], q)) || this.nav.wall(this.body, q[0], q[1]))));
  }
}
