// Who a small tool reaches (walk-source.ts `reach`): the members drawn inside a shape. A tool's blow is smaller than the core's cell, so
// the page, which alone knows where each animal stands (a function of the real clock, walk-group.ts `keyOf`, or the scene's that holds
// it, walk-chases.ts), says which members it hits; the core is told them by name (`Victim`) and takes exactly those counts.
import type { MotionKey, V2 } from './walk-types';
import type { WalkGroup } from './walk-group';
import { Change } from './walk-census';
import type { SlotTable } from '../herds';
import { HERD_SLOTS, SHADOW_REACH } from '../layout';

/** An oriented rectangle with rounded ends, m from the map's corner: its middle, the way of its long axis (`turn`, radians, 0 = east,
 * clockwise toward south), its whole length with the ends, and its width (the ends are half circles of that width). A boot's sole and a
 * fingertip's swept strip both fit it. */
export interface Shape { x: number; y: number; turn: number; lengthM: number; widthM: number }

/** A member a shape reaches: where it stands (square, slot, rank in the slot), the core's name of its group (`Slain.group`: the slot's adults from 0,
 * its young from `HERD_SLOTS`) and starting kind, where it stands (m from the map's corner), the way it faces (radians), the animal it is drawn as
 * (the library's index) and its length, m. */
export interface Victim { cell: number; group: number; root: number; sx: number; sy: number; rank: number; x: number; y: number; heading: number; ent: number; len: number }

/** Whether the point (`x`, `y`), m, is in `shape`: within half its width of the segment along its axis whose ends are half a width in from its ends. */
export function inShape(shape: Shape, x: number, y: number): boolean {
  const [dx, dy] = [x - shape.x, y - shape.y], [c, s] = [Math.cos(shape.turn), Math.sin(shape.turn)];
  const along = Math.max(Math.abs(dx * c + dy * s) - Math.max(shape.lengthM - shape.widthM, 0) / 2, 0), across = -dx * s + dy * c, r = shape.widthM / 2;
  return along * along + across * across <= r * r;
}

/** The place key `k` puts its body at, at real time `t`, m. */
const standsAt = (k: MotionKey, t: number): V2 => { const s = Math.min(Math.max(t, k.t0), k.t1) - k.t0; return [k.p0[0] + k.v[0] * s, k.p0[1] + k.v[1] * s]; };

/** A member that is drawn at real time `t`: its group, rank, its key and where it stands, m. */
export interface Standing { g: WalkGroup; rank: number; key: MotionKey; x: number; y: number }
/** Who holds a body's key: a scene (walk-chases.ts), else the group's timetable does. */
export interface Held { keyOf(g: WalkGroup, rank: number, t: number): MotionKey | null }

/** The members of `groups` that stand within `radiusM` m of the place `at` at real time `t` (those of a group whose bodies can reach it): the ones
 * drawn that are in their group's count (not walking off, fading out, dying or named dead), each as a scene holds it, else as its group's timetable has it. */
export function* standing(groups: readonly WalkGroup[], at: V2, radiusM: number, held: Held, t: number): Generator<Standing> {
  for (const g of groups) {
    const [mx, my] = g.middleAt(t);
    if (Math.hypot(mx - at[0], my - at[1]) > radiusM + g.reachM + SHADOW_REACH * g.spec.adultM) continue;
    for (let i = 0; i < g.census.shown; i++) {
      const change = g.census.stateOf(i, t).change;
      if (change === Change.Gone || change === Change.Die || change === Change.Leave || change === Change.FadeOut) continue;
      const rank = g.ranks[0] + i, key = held.keyOf(g, rank, t) ?? g.keyOf(rank, t), [x, y] = standsAt(key, t);
      if (Math.hypot(x - at[0], y - at[1]) <= radiusM) yield { g, rank, key, x, y };
    }
  }
}

/** The members of `groups` (of the slots of `table`) that stand in `shape` at real time `t`, named as the core names them. `cellOf` gives the core's
 * cell of a square. */
export function victimsIn(shape: Shape, groups: readonly WalkGroup[], table: SlotTable, cellOf: (sx: number, sy: number) => number | undefined, held: Held, t: number): Victim[] {
  const out: Victim[] = [];
  for (const { g, rank, key, x, y } of standing(groups, [shape.x, shape.y], shape.lengthM / 2, held, t)) {
    const slot = table.bySquare.get(g.square)?.find(s => s.row === g.slot), cell = cellOf(g.spec.sx, g.spec.sy);
    if (!slot || cell === undefined || !inShape(shape, x, y)) continue;
    const young = key.lengthM < (g.spec.adultM + g.spec.youngM) / 2;
    out.push({ cell, group: slot.slot + (young ? HERD_SLOTS : 0), root: slot.root, sx: g.spec.sx, sy: g.spec.sy, rank, x, y, heading: key.heading, ent: key.animal, len: key.lengthM });
  }
  return out;
}
