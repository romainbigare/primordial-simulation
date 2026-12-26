// Which sounds the god tools' events make, and how loud and from where the player hears them (sound.ts). Read from the
// one list of events (tool-events.ts) as the shake and the buzz are (jolt.ts): a tool adds events, never its own sound.
import { strikeAgeS } from './jolt';
import { nearWay } from './plate-choice';
import type { ToolEvent, ToolEvents } from './tool-events';
import type { Point } from './stroke';

export type CueKind = 'boot' | 'flick' | 'wave' | 'impact' | 'thunder';
/** A strike to sound: its kind, its place (squares) and its strength, 0 to 1, from the size of what struck. */
export interface Cue { kind: CueKind; at: Point; strength: number }

/** A crater, a boot's sole or a wave's brush of this size, m, sounds in full; a smaller one more quietly, by the square root,
 * and none more quietly than `WEAKEST`. */
const FULL_M: Partial<Record<ToolEvent['kind'], number>> = { impact: 300, boot: 30, front: 1000 };
const WEAKEST = 0.35;
const CUE_OF: Partial<Record<ToolEvent['kind'], CueKind>> = { boot: 'boot', swish: 'flick', front: 'wave', impact: 'impact', bolt: 'thunder' };

/** The strikes of the events whose moment came after `sinceS` and by `nowS` (s). */
export function cuesOf(events: ToolEvents, nowS: number, sinceS: number): Cue[] {
  const cues: Cue[] = [];
  events.each(nowS, e => {
    const kind = CUE_OF[e.kind], at = strikeAgeS(e);
    if (!kind || at === null || !(events.ageS(e, sinceS) < at && events.ageS(e, nowS) >= at)) return;
    const full = FULL_M[e.kind];
    cues.push({ kind, at: e.at, strength: full ? Math.min(Math.max(Math.sqrt(e.size / full), WEAKEST), 1) : 1 });
  });
  return cues;
}

/** A view this wide or narrower, m, is heard in full; a wider one more quietly, by the square root, down to `FAR_LEAST`. */
const NEAR_VIEW_M = 2000, FAR_LEAST = 0.2;
/** A strike at the view's side sounds this far to that side (of 1). */
const PAN_MOST = 0.8;

/** How loud (0..1) and from which side (-1..1) a place `at` (squares) is heard on the view `v` (its corner and size,
 * squares) of squares `squareM` m a side: in full in the view and close by, falling by the square of the distance out of
 * it, and soft from far above. `wrapW`: the width of a map that repeats east and west, squares (0: it does not). */
export function heardAt(at: Point, v: { x: number; y: number; w: number; h: number }, squareM: number, wrapW = 0): { level: number; pan: number } {
  const east = at[0] - (v.x + v.w / 2), dx = wrapW ? nearWay(east, wrapW) : east, dy = at[1] - (v.y + v.h / 2), away = Math.hypot(dx, dy) / Math.max(Math.hypot(v.w, v.h) / 2, 1e-9);
  const zoom = Math.min(Math.max(Math.sqrt(NEAR_VIEW_M / Math.max(v.w * squareM, 1)), FAR_LEAST), 1);
  return { level: zoom * (away <= 1 ? 1 : 1 / (away * away)), pan: PAN_MOST * Math.min(Math.max(dx / Math.max(v.w / 2, 1e-9), -1), 1) };
}
