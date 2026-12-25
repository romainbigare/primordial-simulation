// The forage of a bout as its members walk it. The group has its creep (walk-places.ts); each member creeps on a way of its own
// about its place in the group, and faces the way of its own last step. A member's place is a function of the metres the creep has
// come alone: the creep's point there, its place in the group, and a smooth wander of its own (walk-idle.ts `driftAt`) that keeps
// it a body clear of the members near it, grows from nothing where the creep begins and returns to nothing where it ends. So a
// member moves only while the group's gait moves it (walk-gait.ts `stepOf`), never sideways to the way it faces, and it is at its
// place in the group at both ends.
import { Pose, V2 } from './walk-types';
import { unit } from '../seed';
import { KEEP_MARGIN, driftAt, memberSalt, shove } from './walk-idle';
import { forageGait, stepOf, ForageGait, Step } from './walk-gait';
import type { Layout } from './walk-layout';
import type { Creep } from './walk-places';
import { vigilShare } from './walk-kinds';
import { GroupSpec, SUB_S, LEG_SUBS } from './walk-spec';
import { stridePhaseOf } from './walk-stance';

/** How far from its place a grazer strays, in its lengths, as it stands about and as it creeps. */
export const GRAZE_WANDER_LENGTHS = 1.5;
/** A wandering body keeps this many of its lengths clear of the other members (its personal distance). */
export const KEEP_LENGTHS = 1;
/** The metres of creep, in body lengths, over which a member's own way turns (a cell of its noise), and over which it leaves its place
 * and returns to it. */
const WAY_CELL_LENGTHS = 3, WAY_RAMP_LENGTHS = 4;

/** A stretch of a member's forage: from `p0` at real time `t0` at velocity `v` until `t1`; `stride` m where it walks. */
export interface ForageLeg { p0: V2; v: V2; t0: number; t1: number; heading: number; pose: Pose; phase0: number; stride?: number }
/** When a forage is: the real time its creep begins and the one its bout ends. */
export interface ForageTimes { start: number; end: number }

/** The way from `a` to `b`, rad. */
export const headingOf = (a: V2, b: V2) => Math.atan2(b[1] - a[1], b[0] - a[0]);

export class Forage {
  /** The metres the creep has come where each leg begins, and at its end. */
  private readonly upTo: number[] = [0];
  private readonly near = new Map<number, number[]>();
  /** Each member's last two places asked, with the metres of the creep they are at: a stretch ends where the next begins. */
  private readonly last = new Map<number, [number, V2, number, V2]>();
  /** The share of its own way a member takes: what its walk has to spare over the creep's pace, at most all of it (a body never goes
   * faster than its walk: a hunter that patrols at it goes straight). */
  private readonly share: number;

  /** The forage along `creep` of a group of `spec` whose members keep the places of `layout`, in bout `bout`; `open` says whether the
   * ground at a point is open to a member. */
  constructor(private spec: GroupSpec, private creep: Creep, private layout: Layout, private bout: number, private open: (x: number, y: number) => boolean) {
    const p = creep.points;
    let most = 0;
    for (let k = 1; k < p.length; k++) { const m = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); this.upTo.push(this.upTo[k - 1] + m); most = Math.max(most, m); }
    this.share = most > 0 ? Math.min(Math.max(creep.walkMs * creep.legS / most - 1, 0), 1) : 0;
  }

  /** Where member `i` (-1: the group's middle) is when the creep has come `d` m. */
  private at(i: number, d: number): V2 {
    const kept = this.last.get(i);
    if (kept && kept[0] === d) return kept[1];
    if (kept && kept[2] === d) return kept[3];
    const p = this.placeAt(i, d);
    this.last.set(i, kept ? [d, p, kept[0], kept[1]] : [d, p, d, p]);
    return p;
  }

  private placeAt(i: number, d: number): V2 {
    const u = this.upTo, p = this.creep.points;
    let k = 0;
    while (k < u.length - 2 && u[k + 1] < d) k++;
    const long = u.length > 1 ? u[k + 1] - u[k] : 0, x = long > 0 ? (d - u[k]) / long : 0, a = p[k], b = p[Math.min(k + 1, p.length - 1)];
    const o: V2 = i < 0 ? [0, 0] : this.layout.at(i), group: V2 = [a[0] + (b[0] - a[0]) * x, a[1] + (b[1] - a[1]) * x], placed: V2 = [group[0] + o[0], group[1] + o[1]];
    const L = this.spec.adultM, ramp = Math.min(1, d / (WAY_RAMP_LENGTHS * L), (u[u.length - 1] - d) / (WAY_RAMP_LENGTHS * L)) * this.share;
    if (i < 0 || ramp <= 0) return placed;
    const own = this.strayed(i, d);
    let [px, py] = own;
    // (A neighbour whose place is farther than its own way and the distance kept reach cannot be near: its way is not worked out.)
    const keep = KEEP_MARGIN * KEEP_LENGTHS * L, may = keep + GRAZE_WANDER_LENGTHS * L;
    for (const j of this.neighbours(i)) {
      const q = this.layout.at(j), x = px - q[0], y = py - q[1];
      if (x * x + y * y >= may * may) continue;
      const [ax, ay] = shove([px, py], this.strayed(j, d), keep, false);
      px += ax; py += ay;
    }
    const q: V2 = [placed[0] + ramp * (px - o[0]), placed[1] + ramp * (py - o[1])];
    return this.open(q[0], q[1]) ? q : placed;
  }

  /** Where member `i`'s own wander puts it about the group's middle when the creep has come `d` m, before it keeps clear of anyone. */
  private strayed(i: number, d: number): V2 {
    const L = this.spec.adultM, o = this.layout.at(i), [x, y] = driftAt(this.spec.seed[0], memberSalt(this.spec.ranks[0] + i, this.bout), d / (WAY_CELL_LENGTHS * L));
    return [o[0] + GRAZE_WANDER_LENGTHS * L * x, o[1] + GRAZE_WANDER_LENGTHS * L * y];
  }

  /** The members whose own ways may come near member `i`'s. */
  private neighbours(i: number): number[] {
    let out = this.near.get(i);
    if (!out) {
      const [x, y] = this.layout.at(i), reach = (KEEP_MARGIN * KEEP_LENGTHS + 2 * GRAZE_WANDER_LENGTHS) * this.spec.adultM;
      this.near.set(i, (out = this.layout.near(x, y, reach).filter(j => j !== i && Math.hypot(this.layout.at(j)[0] - x, this.layout.at(j)[1] - y) <= reach)));
    }
    return out;
  }

  /** The gait of leg `k` and what a member whose hip stands `hipM` m high does in its sub-stretch `s`; none where the leg goes nowhere. */
  private stepIn(k: number, s: number, hipM: number): { gait: ForageGait; step: Step } | null {
    const legM = this.upTo[k + 1] - this.upTo[k];
    if (legM < 1e-6) return null;
    const gait = forageGait(legM, this.creep.legS, hipM, this.creep.walkMs);
    return { gait, step: stepOf(gait, legM, this.creep.legS, s, LEG_SUBS, SUB_S) };
  }

  /** The way member `i` faces where it stands with the creep at `d` m, `n` sub-stretches into it: the way of its last step, else `before`. */
  private stood(i: number, n: number, d: number, at: V2, hipM: number, before: number): number {
    for (let j = n - 1; j >= 0; j--) {
      const k = Math.floor(j / LEG_SUBS), was = this.upTo[k] + (this.stepIn(k, j % LEG_SUBS, hipM)?.step.fromM ?? 0);
      if (was < d - 1e-9) return headingOf(this.at(i, was), at);
    }
    return before;
  }

  /** The way member `i` faces when the creep has ended, its hip `hipM` m high (`before` where it never stepped). */
  lastWay(i: number, hipM: number, before: number): number {
    const d = this.upTo[this.upTo.length - 1];
    return this.stood(i, this.creep.headings.length * LEG_SUBS, d, this.at(i, d), hipM, before);
  }

  /** The stretch of member `i`'s forage (-1: the middle's) that holds `local` s into the creep, its hip `hipM` m high: in each `SUB_S` it
   * stands (head down, or head up for the moments it keeps watch) and takes the strides of the group's leg that fall in it along its
   * own way, at the gait's speed, as long as its way takes. Before its first step it faces `before`. A step from a stand starts at the
   * walk's first frame; a walk that goes on keeps the member's own place in the stride. */
  stretch(i: number, local: number, hipM: number, before: number, times: ForageTimes): ForageLeg {
    const sp = this.spec, f = this.creep, legs = f.headings.length, down = sp.grazes ? Pose.HeadDown : Pose.Stand;
    const still = (p0: V2, t0: number, t1: number, heading: number, pose: Pose = down): ForageLeg => ({ p0, v: [0, 0], t0, t1, heading, pose, phase0: 0 });
    if (local >= legs * f.legS) {
      const d = this.upTo[legs], at = this.at(i, d);
      return still(at, times.start + legs * f.legS, times.end, this.stood(i, legs * LEG_SUBS, d, at, hipM, before));
    }
    // (The creep's first moment comes out a rounding before it.)
    const k = Math.max(Math.floor(local / f.legS), 0), s = Math.min(Math.max(Math.floor((local - k * f.legS) / SUB_S), 0), LEG_SUBS - 1), n = k * LEG_SUBS + s, sub0 = times.start + k * f.legS + s * SUB_S;
    const going = this.stepIn(k, s, hipM), from = this.upTo[k] + (going?.step.fromM ?? 0), p0 = this.at(i, from), stood = () => this.stood(i, n, from, p0, hipM, before);
    const watch = unit(sp.seed[0], n, 50 + i) < vigilShare(sp.size) ? Pose.Stand : down;
    if (!going || going.step.toM <= going.step.fromM) return still(p0, sub0, sub0 + SUB_S, stood(), watch);
    const { gait, step } = going, p1 = this.at(i, this.upTo[k] + step.toM), ownM = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    if (ownM < 1e-6) return still(p0, sub0, sub0 + SUB_S, stood(), watch);
    const walkS = Math.min(SUB_S, ownM / gait.speed), pause = (SUB_S - walkS) * unit(sp.seed[0], i, 40), into = local - k * f.legS - s * SUB_S, heading = headingOf(p0, p1);
    if (into < pause) return still(p0, sub0, sub0 + pause, stood(), watch);
    if (into >= pause + walkS) return still(p1, sub0 + pause + walkS, sub0 + SUB_S, heading);
    return { p0, v: [(p1[0] - p0[0]) / walkS, (p1[1] - p0[1]) / walkS], t0: sub0 + pause, t1: sub0 + pause + walkS, heading, pose: Pose.Walk, phase0: walkS < SUB_S * (1 - 1e-9) ? 0 : step.phase0 + stridePhaseOf(sp.seed[0], sp.ranks[0] + i), stride: ownM * gait.stride / (step.toM - step.fromM) };
  }
}
