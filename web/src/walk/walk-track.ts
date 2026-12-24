// A body of a scene (walk-chases.ts): what of the timetable's members it takes over, and its track, the legs it goes by on the
// page's real clock. A track is laid as far as it is known: a flight or a meal ends with the body watching, and its way home
// (walk-return.ts) is laid on later; until then the track has no end and the body holds its last leg.
import type { MotionKey, Pose, V2 } from './walk-types';
import type { WalkGroup } from './walk-group';
import { slowWalkMs, strideM } from './walk-gait';
import { FADE_S } from './walk-census';
import { Leg, Piece, Route, legPlace, legsOf } from './walk-route';

/** A body of a scene: its group, its rank in it, and the top sprint of its slot, m/s (`SlotLife.sprintMs`). */
export interface Party { group: WalkGroup; rank: number; sprintMs: number }

/** A leg of a track: a straight stretch with how much of the body shows, its gait's phase at its start and the metres of a stride. */
interface TrackLeg extends Leg { alpha: number; phase0: number; stride: number }
/** What a scene makes of one body: its place in the key texture's rows (`placeOf`), its group and rank, its animal and length, the
 * real time its track begins and ends (Infinity: its way home is not laid yet), and its legs (they follow each other); `early`: until
 * its first leg the body is drawn as its group's timetable has it, in full (the prey, that its frame's census would fade out). */
export interface Track { place: string; group: WalkGroup; rank: number; animal: number; lengthM: number; from: number; end: number; legs: TrackLeg[]; early: boolean }
/** A body of a scene as its track is laid: the track, and the builder that lays more of it. */
export interface Actor { b: Builder; tr: Track }

/** A fade goes in this many steps. */
const FADE_STEPS = 8;
/** A body that waits for its way home is given its last leg this much further, real s. */
const HOLD_KEY_S = 1;

/** A body of a scene is named in the key texture's rows by its square, slot and rank. */
export const placeOf = (g: WalkGroup, rank: number): string => `${g.square}:${g.slot}:${rank}`;
/** Where key `k` puts its body at real time `t`. */
export const keyPlace = (k: MotionKey, t: number): V2 => { const s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; };
/** Where the timetable of `p`'s group has its body at real time `t`. */
export const whereIs = (p: Party, t: number): V2 => keyPlace(p.group.keyOf(p.rank, t), t);

/** The key of track `tr` at real time `t`: none outside it. */
export function trackKey(tr: Track, t: number): MotionKey | null {
  if (t < tr.from || t >= tr.end) return null;
  if (t < tr.legs[0].t0) return tr.early ? { ...tr.group.keyOf(tr.rank, t), alpha: 1 } : null;
  const last = tr.legs[tr.legs.length - 1], l = t >= last.t1 ? last : tr.legs.find(q => t >= q.t0 && t < q.t1);
  return l ? { p0: l.p0, v: l.v, t0: l.t0, t1: t >= l.t1 ? t + HOLD_KEY_S : l.t1, heading: l.heading, pose: l.pose, phase0: l.phase0, stride: l.stride, animal: tr.animal, lengthM: tr.lengthM, alpha: l.alpha } : null;
}

/** The legs of one body, laid one after the other from where it stands. */
export class Builder {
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

/** The track of body `p` that starts at real time `t` where its timetable has it (its look: its animal and length), drawn by the
 * track from `from`: not ended until `ended`. */
export function begin(p: Party, from: number, t: number): Actor {
  const k = p.group.keyOf(p.rank, t), b = new Builder(keyPlace(k, t), t, k.heading, p.group.spec.standM * k.lengthM / p.group.spec.adultM, p.group.spec.walkMs);
  return { b, tr: { place: placeOf(p.group, p.rank), group: p.group, rank: p.rank, animal: k.animal, lengthM: k.lengthM, from, end: Infinity, legs: b.legs, early: false } };
}

/** The track of `a`, ended where its legs end. */
export function ended(a: Actor): Track {
  a.tr.end = a.b.t;
  return a.tr;
}
