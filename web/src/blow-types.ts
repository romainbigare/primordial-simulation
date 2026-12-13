// What the two small tools of god mode, Stomp and Flick (blow.ts), say to the rest of the page and to the core: the shape a
// blow reaches, the members drawn inside it (the walk's census, `BlowPorts.reach`), the bodies it makes (the sprite layer's
// source of the slain, `BlowPorts.lay`) and the one question it asks the core (`BlowAsk`, answered as a brush is, by
// `Brushed.slain`). Places are m from the map's north-west corner unless a name says squares.
import type { Point } from './stroke';

/** An oriented rectangle with rounded ends: its middle (m), the way its long axis lies (radians clockwise from east, toward
 * south), its length and its width (m). The sole of a boot, the strip a fingertip sweeps. */
export interface BlowShape { at: [number, number]; turn: number; lengthM: number; widthM: number }

/** A member the shape reaches, as the walk's census draws it at the time asked (walk package: `WalkSource.reach`): its cell, the
 * group of its slot (adults from 0, young from 8), the starting kind (`root`), the place of its group's square (`sx`, `sy`), its
 * rank in the group, where it stands (m), its heading (radians clockwise from north), the library's animal and its length (m). */
export interface Victim { cell: number; group: number; root: number; sx: number; sy: number; rank: number; x: number; y: number; heading: number; ent: number; len: number }

/** A tree the shape reaches: where it stands (m), its height and its crown's width (m), a draw of its own. */
export interface TreeStand { x: number; y: number; heightM: number; crownM: number; seed: number }

/** How a body flies to where it lies (sprite package: `Body.flight`): from (`x0`, `y0`) to (`x1`, `y1`) m, leaving at `t0` (real
 * s) and landing `seconds` later, `apexM` m up at its highest, turning `turns` times about itself on the way. */
export interface Flight { x0: number; y0: number; x1: number; y1: number; t0: number; seconds: number; apexM: number; turns: number }

/** A body a blow makes (sprite package: `SlainSource.lay`): where it lies, the animal and its length, the way it lies (radians
 * clockwise from north), how it died, the stroke, a draw of its own, its flight (null: it lies where it stood) and what it is. */
export interface BlowBody {
  x: number; y: number; ent: number; len: number; angle: number; cause: 'crushed' | 'broken'; stroke: number; seed: number;
  flight: Flight | null; look: 'animal' | 'tree';
}

/** What a blow asks of the walk and the bodies of the page. */
export interface BlowPorts {
  /** The members drawn inside `shape` at real time `tS` (s). */
  reach(shape: BlowShape, tS: number): Victim[];
  /** The trees that stand inside `shape` (none where the page cannot say). */
  trees(shape: BlowShape): TreeStand[];
  /** The members within `radiusM` of `at` (m) run away from it for a few seconds, then go back to their day. */
  flee(at: [number, number], radiusM: number, tS: number): void;
  /** The census takes `victims` as dead, at once, at real time `tS`. */
  slay(victims: Victim[], tS: number): void;
  /** The bodies the blow made are laid, at once. */
  lay(bodies: BlowBody[]): void;
}

/** What a blow asks of the core (wasm `stomp` and `flick`): the shape (its middle in squares), how deep it presses, the stroke's
 * seed, who stood in it (the members of a group of a cell, and of a flick where each lies, squares) and, of a flick, where the
 * tall plants it tore up are carried to (squares). The answer is the brush's (`Brushed`): the takers that died, `slain`. */
export interface BlowAsk {
  kind: 'stomp' | 'flick';
  at: Point; turn: number; lengthM: number; widthM: number; depthM: number; seed: number;
  victims: { cell: number; group: number; members: number; lies: Point | null }[];
  to: Point | null;
}
