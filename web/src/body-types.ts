// What a body is (bodies.ts) and how a floating one drifts: kept apart so the layer and the making of bodies (body-slain.ts) share them.
import type { Slain } from './god-types';

/** How a body died, as the shader reads it (lib/body_marks.wgsl `BROKEN`, `FLAME`, `DROWNED`). */
export type Cause = Slain['cause'];
export const BODY_KIND: Record<Cause, number> = { broken: 0, flame: 1, drowned: 2 };

/** A body: where it lay, m from the map's north-west corner (`drift`: where it started), the animal it is (the library's index)
 * and its length, m, the way it lies (radians clockwise from north), how it died, when it appeared (performance.now, ms: the
 * moment a fire's front reached it, else the one it was made at) and the world's time then (s), the stroke it belongs to, and a draw
 * of its own (0..1). A drowned body drifts to where the flood laid the dead (`Drift`) until the world steps (`frozen`: the share
 * of its drift it had made). */
export interface Body { x: number; y: number; ent: number; len: number; angle: number; cause: Cause; born: number; worldS: number; stroke: number; seed: number; drift: Drift | null; frozen: number | null }
/** Where a floating body goes: its place at the end, m, the seconds the drift takes, the rate it turns at while it drifts (radians a
 * second, either way) and how far to one side its path bends, as a share of its length. */
export interface Drift { x: number; y: number; seconds: number; turn: number; bend: number }

/** A floating body drifts at this speed at most, m/s (a flood's slack water, under a body's own draught), over at least `DRIFT_LEAST_S`
 * and at most `DRIFT_MOST_S` s; it turns this fast, radians a second, and its path bends this share of its length. */
export const DRIFT_M_S = 0.35, DRIFT_LEAST_S = 25, DRIFT_MOST_S = 1200, DRIFT_TURN = 0.05, DRIFT_BEND = 0.06;
