// The census of a group: who is drawn, and how a change of the world's count shows (roadmap 5.9). Out of view the count follows every
// frame of the world. In view the bodies change only at a census, every `CENSUS_S` s of real time or the gap between frames if that
// is longer, and at once where the world stands still (a hold): members that came walk in from the side they came by, births stand up beside the members they
// follow, members that left walk off the side they went by, deaths lie down and fade, and past `LEDGER_MOST` changes the rest fade
// in or out together. A change of the count is booked here (ranks below `shown` are drawn); where a body stands is the group's
// (walk-group.ts `keyOf`). Ranks and counts here are the group's own: member 0 is its first. A member a tool names dead (`name`) is gone at
// that moment, whichever rank it is: the count follows the world's frames, so a named rank is a hole in the ranks below `shown`, which
// the world's count closes by counting it in (walk-holes.ts), and no birth or death is booked for it.
import type { V2 } from './walk-types';

/** The least real time between two censuses, s, and the most changes of one that are acted out (the rest fade over `FADE_S`). */
export const CENSUS_S = 5, LEDGER_MOST = 24;
/** How long a change fades in or out, s. */
export const FADE_S = 1;
/** How long a newborn lies before it stands, a dead body lies down before it is dead, and a dead body stays, s. */
export const BORN_LIE_S = 4, DYING_S = 2, DEAD_S = 12;
/** How long a member that came takes to walk in, and the most a member that left walks, s, both at `WALK_IN_SHARE` of its walk. */
export const ARRIVE_S = 60, GHOST_MOST_S = 60;
/** The share of its walking speed a member walks in or off at: calmly. */
export const WALK_IN_SHARE = 0.7;
/** A group not asked for in this long (s) is out of view: its count follows the world's frames. */
const OUT_OF_VIEW_S = 2 * CENSUS_S;
/** How long a change of the young's share takes to show in the members' lengths, s. */
const YOUNG_GROWS_S = 30;
/** How long a census's changes show, s: the longest of them, and a fade after it. */
const OVERLAY_S = Math.max(ARRIVE_S, GHOST_MOST_S, DEAD_S) + FADE_S;

/** What the count of a group should be after a frame: members, the share of them young, and of the members that went and came the
 * share that went to or came from another cell (not died or born), with the way of each. */
export interface Frame { n: number; young: number; leaving: number; leavingWay: V2; arriving: number; arrivingWay: V2 }

/** One census: the count before and after, how many of the members that left walked off (the lowest ranks of those that left, the
 * rest died) and how many of those added walked in (the lowest, the rest were born), and the ways. */
interface Step { t: number; from: number; to: number; left: number; came: number; leftWay: V2; cameWay: V2 }

/** What a member is at a moment: whole (no change), or the change it is in, `age` s after the census `at`. */
export const enum Change { Whole, Arrive, Born, Leave, Die, FadeIn, FadeOut, Gone }
export interface State { change: Change; age: number; at: number; way: V2 }

const WHOLE: State = { change: Change.Whole, age: Infinity, at: -Infinity, way: [0, 0] };
const GONE: State = { change: Change.Gone, age: Infinity, at: -Infinity, way: [0, 0] };

const NO_NAMES: ReadonlyMap<number, number> = new Map();

export class Census {
  /** The members of the group drawn now (the group's members below it, counted from its first), the share of them young, and the frame of the world to come to. */
  shown: number;
  private young: [number, number, number];
  private want: Frame;
  private steps: Step[] = [];
  /** The count before the oldest step kept. */
  private base: number;
  private last = -Infinity;
  private seen = -Infinity;
  /** The members named dead, by rank, and the real time each was named. */
  private named: ReadonlyMap<number, number> = NO_NAMES;
  /** The members born again whose birth is under way, by rank, and the real time each was. */
  private risen = new Map<number, number>();
  /** Counts the censuses: what the draw's rows are told by. */
  revision = 0;

  constructor(frame: Frame) { this.shown = this.base = frame.n; this.young = [frame.young, frame.young, -Infinity]; this.want = frame; }

  /** The world sent a frame at real time `t`. A group out of view takes it at once. */
  set(frame: Frame, t: number): void {
    this.want = frame;
    if (t - this.seen > OUT_OF_VIEW_S && (frame.n !== this.shown || frame.young !== this.young[1])) {
      this.shown = this.base = frame.n; this.young = [frame.young, frame.young, -Infinity]; this.steps = []; this.revision++;
    }
  }

  /** The members named dead are these, by rank and the real time each was named (a tool's victims): each is gone from then, and its place in the ranks
   * stays. Those named before and not among them are forgotten. */
  setNamed(entries: [number, number][]): void {
    if (!entries.length && !this.named.size) return;
    const next = new Map(entries);
    if (next.size === this.named.size && entries.every(([rank, at]) => this.named.get(rank) === at)) return;
    this.named = next;
    this.revision++;
  }

  /** Member `rank` is born again at real time `t`, as one of a count that held it while another took its place (a kill's prey,
   * walk-chases.ts). */
  born(rank: number, t: number): void { this.risen.set(rank, t); this.revision++; }

  /** Make a census at real time `t` if one is due: the group is in view; the gap between frames is `gapS`; `paused` where the world is held
   * (then at once). */
  settle(t: number, gapS: number, paused: boolean): void {
    this.seen = t;
    for (const [rank, at] of this.risen) if (t - at >= BORN_LIE_S) this.risen.delete(rank);
    while (this.steps.length > 0 && t > this.steps[0].t + OVERLAY_S) { this.base = this.steps[0].to; this.steps.shift(); }
    const f = this.want;
    if (f.n === this.shown && f.young === this.young[1]) return;
    if (!paused && t - this.last < Math.max(gapS, CENSUS_S)) return;
    const rise = Math.max(f.n - this.shown, 0), drop = Math.max(this.shown - f.n, 0);
    const came = Math.min(rise, Math.round(rise * Math.min(f.arriving / Math.max(rise, 1), 1))), left = Math.min(drop, Math.round(drop * Math.min(f.leaving / Math.max(drop, 1), 1)));
    if (f.n !== this.shown) this.steps.push({ t, from: this.shown, to: f.n, left, came, leftWay: f.leavingWay, cameWay: f.arrivingWay });
    this.young = [this.youngAt(t), f.young, t];
    this.shown = f.n; this.last = t; this.revision++;
  }

  /** The change member `rank` is in at real time `t`. */
  stateOf(rank: number, t: number): State {
    const at = this.named.get(rank);
    if (at !== undefined && t >= at) return GONE;
    const born = this.risen.get(rank);
    if (born !== undefined && t >= born && t - born < BORN_LIE_S && rank < this.shown) return { change: Change.Born, age: t - born, at: born, way: WHOLE.way };
    for (let k = this.steps.length - 1; k >= 0; k--) {
      const s = this.steps[k];
      if (s.t > t) continue;
      const age = t - s.t;
      if (rank >= s.from && rank < s.to) {
        const i = rank - s.from, done = age > (i < s.came ? ARRIVE_S : BORN_LIE_S);
        if (i >= LEDGER_MOST) return age > FADE_S ? WHOLE : { change: Change.FadeIn, age, at: s.t, way: s.cameWay };
        return done ? WHOLE : { change: i < s.came ? Change.Arrive : Change.Born, age, at: s.t, way: s.cameWay };
      }
      if (rank >= s.to && rank < s.from) {
        const i = rank - s.to, leaves = i < s.left, until = i >= LEDGER_MOST ? FADE_S : leaves ? GHOST_MOST_S : DEAD_S;
        if (age > until) return GONE;
        return { change: i >= LEDGER_MOST ? Change.FadeOut : leaves ? Change.Leave : Change.Die, age, at: s.t, way: s.leftWay };
      }
    }
    return rank < this.base ? WHOLE : GONE;
  }

  /** Whether some member's look changes by the clock at `t` (a fade is under way). */
  fading(t: number): boolean {
    return this.steps.some(s => t >= s.t && t - s.t < OVERLAY_S) || this.growing(t) || [...this.risen.values()].some(at => t - at < BORN_LIE_S) || (this.named.size > 0 && [...this.named.values()].some(at => t - at < FADE_S));
  }

  /** Whether the members' lengths move at `t` (the young's share is changing over `YOUNG_GROWS_S`). */
  growing(t: number): boolean { return this.young[0] !== this.young[1] && t - this.young[2] < YOUNG_GROWS_S; }

  /** The share of its members young as shown at `t`: moving over `YOUNG_GROWS_S` from the share before the last census to the one it found. */
  youngAt(t: number): number {
    const [from, to, at] = this.young, x = Math.min(Math.max((t - at) / YOUNG_GROWS_S, 0), 1);
    return from + (to - from) * x;
  }

  /** The members that might be drawn: the ranks below this (those that fade out count). */
  get most(): number { return this.steps.reduce((m, s) => Math.max(m, s.from, s.to), this.shown); }
}
