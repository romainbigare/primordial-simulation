// Event observations of the walk. These read the same motion key and planned drink as the drawn animal;
// a foraging head-down pose or a walk toward the bank is not a drink.
import { Activity, Pose, type Body, type MotionKey, type V2 } from './walk-types';
import { liquidShare } from './walk-nav-law';
import type { WalkObservation } from './walk-nav';
import type { WalkGroup } from './walk-group';
import type { Plan } from './walk-bouts';

/** The planned stationary drink's interval, s on the real clock, and elapsed time in it. */
export interface Drinking { start: number; end: number; elapsed: number }

/** The real time a drink's stand at the bank ends: the group regroups then. */
export const standEndOf = (plan: Plan): number => plan.start + plan.main.trackLocal - plan.main.drink!.regroupS;

/** The visible point of a key at time `now`, m. */
export function motionPoint(key: MotionKey, now: number): V2 {
  const elapsed = Math.max(0, Math.min(now, key.t1) - key.t0);
  return [key.p0[0] + key.v[0] * elapsed, key.p0[1] + key.v[1] * elapsed];
}

/** A head's point, in the direction the actual key faces. Water at this point must be observed separately. */
export function mouthPoint(key: MotionKey, now: number): V2 {
  const p = motionPoint(key, now), reach = 0.5 * key.lengthM;
  return [p[0] + reach * Math.cos(key.heading), p[1] + reach * Math.sin(key.heading)];
}

/** Whether the visible key is in the drink itself, rather than the walk, regroup or following forage. */
export function drinkingIn(plan: Plan, key: MotionKey, now: number): Drinking | null {
  const drink = plan.main.drink;
  if (plan.activity !== Activity.Drink || !drink || key.pose !== Pose.HeadDown || key.alpha <= 0 || Math.hypot(...key.v) > 0) return null;
  const start = Math.max(plan.start, key.t0), end = Math.min(key.t1, standEndOf(plan));
  return now >= start && now < end ? { start, end, elapsed: now - start } : null;
}

/** The group's plan at the key's time, already settled when the visible key was made. */
export function drinkingAt(group: WalkGroup, key: MotionKey, now: number): Drinking | null {
  if (key.pose !== Pose.HeadDown || key.alpha <= 0 || Math.hypot(...key.v) > 0) return null;
  return drinkingIn(group.planAt(now), key, now);
}

/** True only when the walk's own body law regards the observed liquid as wadeable and the key moves. */
export function wadingAt(key: MotionKey, body: Body, ground: WalkObservation | null): boolean {
  if (!ground || ground.depth <= 0 || key.alpha <= 0 || Math.hypot(...key.v) <= 0 || (key.pose !== Pose.Walk && key.pose !== Pose.Run)) return false;
  const share = liquidShare(body, ground);
  return share > 0 && share < 1;
}
