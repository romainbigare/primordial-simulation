// Month plans use ordinary live sprite rows, anchored to uninterrupted real time.
import { type AnimalView, VIEW_FADE_S } from './animal-view';
import { CHANGE_HZ, addItem } from './live-source';
import type { LiveBox, LiveItem, LiveSource } from './live-source';
import type { Lod } from './live-lod';
import { packMotion } from './sprite-keys';
import { Pose } from './walk/walk-types';
/** A display month, seconds. */
export const PEOPLE_MONTH_S = 20;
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
    // Draw the ground and parts before the people standing on or beside them.
    for (const item of [...plan.parts, ...plan.people]) {
      if (item.id < 0 || !Number.isSafeInteger(item.id) || this.byId.has(item.id)) throw new Error('invalid or duplicate people id');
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
    const entering = start > this.clockS;
    const alpha = Math.min(1, entering ? Math.max(0, (nowS - start) / VIEW_FADE_S) : 1, Math.max(0, (end + VIEW_FADE_S - nowS) / VIEW_FADE_S)) * (person ? this.view?.at(nowS).bodies ?? 1 : 1);
    const changing = (entering && nowS >= start && nowS < start + VIEW_FADE_S) || (nowS >= end && nowS < end + VIEW_FADE_S);
    let look: PersonAct | PartPlan, nextAct = Infinity;
    if (person) {
      let i = 0;
      while (i + 1 < item.acts.length && start + item.acts[i + 1].startS <= nowS) i++;
      look = item.acts[i]; nextAct = start + (item.acts[i + 1]?.startS ?? Infinity);
    } else look = item;
    const act = 'name' in look ? look : null;
    const gesture = act && ['talk', 'lift', 'strike'].includes(act.name);
    // A part has just one frame. Hold it at zero speed without a standing animal’s sway.
    const cycle = !person || gesture || act?.name === 'walk' || act?.name === 'carry';
    const began = start + (act?.startS ?? 0);
    const due = nowS < start ? start : nowS < end ? end : Infinity;
    const next = packMotion(out, {
      p0: [this.origin[0] + look.at[0], this.origin[1] + look.at[1]],
      v: act?.velocity ?? [0, 0], t0: gesture ? nowS : began, t1: Math.min(due, nextAct),
      heading: look.heading, pose: cycle ? Pose.Walk : Pose.Stand,
      phase0: (act?.phase ?? 0) + (gesture ? (nowS - began) * GESTURE_HZ : 0),
      stride: act?.stride ?? 1, animal: look.animal, lengthM: item.lengthM, alpha,
    }, this.cellM, nowS);
    return changing || gesture || (person && this.view?.moving(nowS)) ? Math.min(next, nowS + 1 / CHANGE_HZ) : next;
  }
}
