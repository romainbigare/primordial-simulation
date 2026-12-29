// Month plans use ordinary live sprite rows, anchored to uninterrupted real time.
import type { AnimalView } from './animal-view';
import { CHANGE_HZ, addItem } from './live-source';
import type { LiveBox, LiveItem, LiveSource } from './live-source';
import type { Lod } from './live-lod';
import { packMotion } from './sprite-keys';
import { Pose } from './walk/walk-types';
/** A display month, seconds. */
export const PEOPLE_MONTH_S = 20;
/** Appearance and departure take a second. */
const FADE_S = 1;
/** A key's maximum duration, seconds. */
const HOLD_S = 1000;
/** A gesture's cycles per second. */
const GESTURE_HZ = 0.7;
type Point = [number, number];
export type PersonActName = 'stand' | 'walk' | 'carry' | 'sit' | 'talk' | 'lift' | 'strike' | 'ride' | 'lie';
export interface PersonAct { name: PersonActName; animal: number; startS: number; at: Point; velocity: Point; heading: number; stride: number; phase: number }
export interface PersonPlan { id: number; lengthM: number; acts: PersonAct[]; startMonth?: number; endMonth?: number }
export interface PartPlan { id: number; animal: number; lengthM: number; at: Point; heading: number; month: number; endMonth?: number }
export interface PeoplePlan { people: PersonPlan[]; parts: PartPlan[] }
/** A source of people and parts, keyed by stable ids. */
export class PeopleSource implements LiveSource {
  readonly version = 1;
  private readonly byId = new Map<number, PersonPlan | PartPlan>();
  constructor(plan: PeoplePlan, private readonly origin: Point, private readonly cellM: number, private readonly clockS: number, private readonly view?: AnimalView) {
    for (const item of [...plan.people, ...plan.parts]) {
      if (!Number.isSafeInteger(item.id) || this.byId.has(item.id)) throw new Error('invalid or duplicate people id');
      if ('acts' in item) {
        if (!item.acts.length || item.acts[0].startS !== 0) throw new Error('invalid first act');
        for (let i = 1; i < item.acts.length; i++) {
          const a = item.acts[i - 1], b = item.acts[i], dt = b.startS - a.startS;
          if (dt <= 0 || Math.hypot(b.at[0] - a.at[0] - a.velocity[0] * dt, b.at[1] - a.at[1] - a.velocity[1] * dt) > 1e-6) throw new Error('discontinuous act');
        }
      }
      this.byId.set(item.id, item);
    }
  }
  list(_box: LiveBox, lod: Lod, _nowS: number, out: LiveItem[]): void {
    for (const item of this.byId.values()) if (lod.bodies && item.lengthM >= lod.bodyLeastM) addItem(out, item.id, item.lengthM / lod.mpp);
  }
  keyOf(id: number, nowS: number, out: Float32Array): number {
    const item = this.byId.get(id);
    if (!item) throw new Error('unknown people id');
    const person = 'acts' in item, start = this.clockS + (person ? item.startMonth ?? 0 : item.month) * PEOPLE_MONTH_S;
    const end = item.endMonth === undefined ? Infinity : this.clockS + item.endMonth * PEOPLE_MONTH_S;
    const alpha = Math.min(1, Math.max(0, (nowS - start) / FADE_S), Math.max(0, (end + FADE_S - nowS) / FADE_S)) * (person ? this.view?.at(nowS).bodies ?? 1 : 1);
    const changing = (nowS >= start && nowS < start + FADE_S) || (nowS >= end && nowS < end + FADE_S);
    let act: PersonAct | null = null, nextAct = Infinity;
    if (person) {
      let i = 0;
      while (i + 1 < item.acts.length && this.clockS + item.acts[i + 1].startS <= nowS) i++;
      act = item.acts[i]; nextAct = this.clockS + (item.acts[i + 1]?.startS ?? Infinity);
    }
    const gesture = act && ['talk', 'lift', 'strike'].includes(act.name);
    const t0 = gesture ? nowS : this.clockS + (act?.startS ?? 0);
    const due = nowS < start ? start : nowS < end ? end : Infinity;
    const at = act?.at ?? (item as PartPlan).at;
    const next = packMotion(out, { p0: [this.origin[0] + at[0], this.origin[1] + at[1]], v: act?.velocity ?? [0, 0], t0, t1: Math.min(nowS + HOLD_S, due, nextAct),
      heading: act?.heading ?? (item as PartPlan).heading, pose: act && ['walk', 'carry', 'talk', 'lift', 'strike'].includes(act.name) ? Pose.Walk : Pose.Stand,
      phase0: (act?.phase ?? 0) + (gesture ? (nowS - this.clockS) * GESTURE_HZ : 0), stride: act?.stride ?? 1,
      animal: act?.animal ?? (item as PartPlan).animal, lengthM: item.lengthM, alpha }, this.cellM, nowS);
    return changing || gesture || (person && this.view?.moving(nowS)) ? Math.min(next, nowS + 1 / CHANGE_HZ) : next;
  }
}
