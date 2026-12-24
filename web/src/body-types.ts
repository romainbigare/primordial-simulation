// What a body is (source-slain.ts) and how a floating one drifts: kept apart so the source and the making of bodies (body-slain.ts) share them.
import type { Slain } from './god-types';
import { CAUSE_BROKEN, CAUSE_CRUSHED, CAUSE_DROWNED, CAUSE_FLAME, CAUSE_HUNTED } from './layout';

/** How a body died, and the cause its key holds (the shader reads it: lib/body_marks.wgsl). */
export type Cause = Slain['cause'] | 'hunted';
export const CAUSE: Record<Cause, number> = { broken: CAUSE_BROKEN, flame: CAUSE_FLAME, drowned: CAUSE_DROWNED, crushed: CAUSE_CRUSHED, hunted: CAUSE_HUNTED };
/** The stroke of a body no tool made (a hunter's): no undo names it, and it is the first let go where too many are held. */
export const NO_STROKE = -1;
/** The stream of the draws that make a body's members and its look, by the cause of an edit's dead. */
export const KILL_STREAM: Record<Slain['cause'], number> = { broken: 0, flame: 1, drowned: 2, crushed: 3 };

/** A body: its id (the layer's, source-slain.ts), where it lay, m from the map's north-west corner (`drift`: where it started), what it is (`look`: the animal it is, the
 * library's index, or a tree, `ent` then the tree's sprite, sprites.wgsl) and its length, m (a tree's height), the way it lies (radians clockwise from north: a tree's
 * crown lies that way), how it died, when it appeared (scene clock, ms: the moment a fire's front reached it, else the one it was made at) and the world's
 * time then (s), the stroke it belongs to, and a draw of its own (0..1). A tree's leaves are the colour `leaf` (linear). A body a hunter eats at (`eatenUntilS`, real s) is whole till then: its death's clock (`worldS`) starts when it is left. A thrown body that lands in water (`sinks`) sinks: from its landing it decays to gone over `SINK_S` s (source-slain.ts `bodyKey`), so it never lies on the water. A drowned body drifts to where the flood
 * laid the dead (`Drift`) until the world steps (`frozen`: the share of its drift it had made); a thrown one flies to where it lies (`Flight`). */
export interface Body { id: number; x: number; y: number; ent: number; len: number; angle: number; cause: Cause; born: number; worldS: number; stroke: number; seed: number; drift: Drift | null; frozen: number | null; flight: Flight | null; look: 'animal' | 'tree'; leaf: [number, number, number]; sinks: boolean; eatenUntilS?: number }
/** How a thrown body flies: from (`x0`, `y0`) to (`x1`, `y1`), m from the map's corner, starting at `t0` (scene clock, ms) and landing `seconds` (scene s) later, the
 * height it reaches, m (the arc is a parabola: `apexM` is 4 u (1 - u) of it at u of the way), and the turns it makes about its middle (a whole number of them roll its
 * picture, the rest turn it about the vertical: it lands lying the way `Body.angle` says). The body stands at (`x0`, `y0`) before `t0`, lies at (`x1`, `y1`) from the landing. */
export interface Flight { x0: number; y0: number; x1: number; y1: number; t0: number; seconds: number; apexM: number; turns: number }
/** Where a floating body goes: its place at the end, m, the seconds the drift takes, the rate it turns at while it drifts (radians a
 * second, either way) and how far to one side its path bends, as a share of its length. */
export interface Drift { x: number; y: number; seconds: number; turn: number; bend: number }

/** A floating body drifts at this speed at most, m/s (a flood's slack water, under a body's own draught), over at least `DRIFT_LEAST_S`
 * and at most `DRIFT_MOST_S` s; it turns this fast, radians a second, and its path bends this share of its length. */
export const DRIFT_M_S = 0.35, DRIFT_LEAST_S = 25, DRIFT_MOST_S = 1200, DRIFT_TURN = 0.05, DRIFT_BEND = 0.06;

/** A body a tool laid at its own moment (source-slain.ts `lay`), with the group of the member it stands for, as a record of the core names it (`Slain`). */
export interface Laid { body: Body; cell: number; group: number; root: number }
const sameGroup = (a: { cell: number; group: number; root: number }, b: { cell: number; group: number; root: number }): boolean => a.cell === b.cell && a.group === b.group && a.root === b.root;

/** The bodies of stroke `stroke` among `laid` that `records` (the core's say of who died: a group may be named by several, one for each edit that killed of
 * it) do not bear out: of each group the bodies past all the members that died of it, and all those of a group no record names. */
export function letGo(laid: Laid[], stroke: number, records: Slain[]): Body[] {
  const mine = laid.filter(l => l.body.stroke === stroke);
  return mine.filter(l => {
    const died = records.filter(r => sameGroup(r, l)).reduce((sum, r) => sum + r.members, 0);
    return mine.filter(o => sameGroup(o, l)).indexOf(l) >= Math.round(died);
  }).map(l => l.body);
}
/** Whether a record names a group a tool laid bodies for. */
export const isLaid = (laid: Laid[], rec: Slain): boolean => laid.some(l => sameGroup(l, rec));
