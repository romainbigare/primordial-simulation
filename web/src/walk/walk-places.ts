// The ground of a group's bouts: where it may go (inside its square and its range, open to its members, with a way from home), where it
// rests, forages, drinks, and the straight legs of its creep. Every place is a function of the group's seed, the bout's number and the
// ground read through the nav (walk-types.ts `Nav`).
import { Body, Nav, V2 } from './walk-types';
import { Layout, Shore, bank, layoutsOf, shoreFrom } from './walk-layout';
import { unit } from '../seed';
import { GroupSpec, LEG_S, rangeReachM } from './walk-spec';
import { Stance, laneGapOf, turnOf } from './walk-stance';

/** The work a search for a way round the ground may take, ms (nav.path counts its nodes by it, so a way is the same each time). */
export const PATH_BUDGET_MS = 5;
/** A forage leg goes one way, turning at most `TURN_MOST` rad either way of the last, trying other ways `LEG_TRIES` times when its way is
 * closed, looked at for liquid every `LEG_SAMPLE_M` m. A group picks its ground among `STOP_TRIES` tries. */
const TURN_MOST = 1.8, LEG_TRIES = 6, LEG_SAMPLE_M = 10, STOP_TRIES = 6;
/** A group rests where the cover is thickest of `REST_TRIES` tries about its home. */
const REST_TRIES = 6;
/** The points about a group's middle looked at for liquid or cliff, so its members do not stand in it: a ring of this many at each
 * of these shares of its radius; and the distances back from a bank a group grazes at, in body lengths over its radius. */
const CLEAR_POINTS = 8, CLEAR_RINGS = [1, 0.7, 0.4], INLAND_STEPS = [1, 1.5, 2.5, 4];
export const TAU = 2 * Math.PI;

/** The forage of a bout: the points of its legs (one more than the legs), the heading of each leg, how long a leg takes, the heading it
 * ends facing and the walking speed of the kind when it was planned, m/s (the speed its steps keep, walk-gait.ts). The legs are whole: what
 * is left of the bout after them is spent standing where the last ends. */
export interface Creep { points: V2[]; headings: number[]; legS: number; heading: number; walkMs: number }

export class Places {
  readonly layouts: { about: Layout; rest: Layout };
  /** How far from its home the group ranges, m. */
  readonly reach: number;

  /** The places of a group of `spec` about `home`; `draw(n, k)` the group's draw `k` of bout `n`. */
  constructor(private spec: GroupSpec, private nav: Nav, private home: V2, private body: Body, warmMs: number, private draw: (n: number, k: number) => number) {
    this.reach = rangeReachM(spec, warmMs);
    this.layouts = layoutsOf(spec.company, spec.size, spec.adultM, spec.seed, unit(spec.seed[0], spec.seed[1], 5));
  }

  private inside(p: V2): boolean {
    const s = this.spec, x = p[0] - s.sx * s.side, y = p[1] - s.sy * s.side;
    return x >= 0 && y >= 0 && x <= s.side && y <= s.side && Math.hypot(p[0] - this.home[0], p[1] - this.home[1]) <= this.reach;
  }

  private around(n: number, k: number): V2 {
    const a = TAU * this.draw(n, 110 + 2 * k), r = this.reach * Math.sqrt(this.draw(n, 111 + 2 * k));
    return [this.home[0] + r * Math.cos(a), this.home[1] + r * Math.sin(a)];
  }

  /** Whether the ground kept now at a point is open to a member (no tile is asked for). */
  readonly openAt = (x: number, y: number): boolean => !this.nav.onKept(() => this.nav.wall(this.body, x, y));

  /** The members of the group along the bank `shore` in bout `n`. */
  bankOf(shore: Shore, n: number): Layout {
    const { seed, ranks } = this.spec;
    return bank(this.spec.size, this.spec.adultM, shore.heading, shore.at, (x, y) => this.nav.pointDepth(x, y) > 0, this.nav.texelM,
      { turn: i => turnOf(seed[0], ranks[0] + i, n, Stance.Drink), gap: i => laneGapOf(seed[0], ranks[0] + i, n) });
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

  /** The bank the group drinks at when the rings of its search start at angle `turn` rad (walk-layout.ts `shoreFrom`): one with open
   * ground inland of it that the group can walk to. */
  bankAt(turn: number): Shore | null {
    return shoreFrom((x, y) => this.nav.texelDepth(x, y), this.home, this.reach, this.spec.adultM, turn, p => this.inside(p), s => this.open(s.at) && this.inlandOf(s, this.layouts.about.radius) !== null);
  }

  /** The point inland of the bank that a group whose members stand up to `radius` m from it grazes on from: the nearest of a few
   * distances back from the water (`INLAND_STEPS`, in body lengths over `radius`) with open ground all about; none where there is none. */
  inlandOf(shore: Shore, radius: number): V2 | null {
    for (const k of INLAND_STEPS) {
      const far = k * (radius + 2 * this.spec.adultM), p: V2 = [shore.at[0] - Math.cos(shore.heading) * far, shore.at[1] - Math.sin(shore.heading) * far];
      if (this.inside(p) && this.clear(p, radius)) return p;
    }
    return null;
  }

  /** The thickest cover of a few tries about home that is open to the group: where bout block `key` is spent resting. */
  restOf(key: number): V2 {
    let best = this.home, cover = this.nav.canopyAt(this.home[0], this.home[1]);
    for (let k = 0; k < REST_TRIES; k++) {
      const p = this.around(key, k), c = this.nav.canopyAt(p[0], p[1]);
      if (c > cover && this.open(p, this.layouts.rest.radius)) { best = p; cover = c; }
    }
    return best;
  }

  /** Whether `p` and `q` have no ground the nav closes between them. */
  straight(a: V2, b: V2): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / LEG_SAMPLE_M));
    for (let i = 0; i <= n; i++) if (this.nav.wall(this.body, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)) return false;
    return true;
  }

  /** The creep of bout `n` from `start` over `legs` legs of `creepM` m, the kind walking at `walkMs` m/s. */
  creep(n: number, start: V2, legs: number, creepM: number, walkMs: number): Creep {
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
    return { points, headings, legS: LEG_S, heading, walkMs };
  }

  /** The place bout `n` forages from: the first of a few about the home that is open and has a way to it from the home. */
  stopOf(n: number): V2 {
    if (this.reach <= 0) return this.home;
    for (let k = 0; k < STOP_TRIES; k++) {
      const p = this.around(n, k);
      if (this.open(p, this.layouts.about.radius)) return p;
    }
    return this.home;
  }
}
