// What the two small tools of god mode, Stomp and Flick (blow.ts), say to the rest of the page and to the core: the shape a
// blow reaches, the members drawn inside it (the walk's census, `BlowPorts.reach`), the bodies it makes (the sprite layer's
// source of the slain, `BlowPorts.lay`) and the one question it asks the core (`BlowAsk`, answered as a brush is, by
// `Brushed.slain`). Places are m from the map's north-west corner unless a name says squares.
import type { Point } from './stroke';
import type { Shape, Victim } from './walk/walk-reach';

/** The shape a blow reaches (a path, m from the map's corner, and a width) and the member it reaches: the walk's `Shape` and `Victim`. */
export type { Shape, Victim };


/** A tree the shape reaches (`trees-query.ts`): where its foot stands (m), its sprite in the plants' atlas, its height and its crown's width as the map draws it (m), its leaves'
 * colour as drawn (linear rgb) and a draw of its own. */
export interface TreeStand { x: number; y: number; sprite: number; heightM: number; crownM: number; leaf: [number, number, number]; lean: [number, number]; design: number; wood: number; seed: number }

/** How a body flies to where it lies (sprite package: `Body.flight`): from (`x0`, `y0`) to (`x1`, `y1`) m, leaving at `t0` (real
 * s) and landing `seconds` later, `apexM` m up at its highest, turning `turns` times about itself on the way. */
export interface Flight { x0: number; y0: number; x1: number; y1: number; t0: number; seconds: number; apexM: number; turns: number }

/** A body a blow makes (sprite package: `SlainSource.lay`): where it lies, the animal and its length, the way it lies (radians
 * clockwise from north), how it died, the stroke, a draw of its own, its flight (null: it lies where it stood) and what it is. Of an
 * animal, the group of the member it stands for (`Slain`'s cell, group and starting kind), which the core's record bears out. */
export interface BlowBody {
  cell: number; group: number; root: number;
  x: number; y: number; ent: number; len: number; angle: number; cause: 'crushed' | 'broken'; sinks: boolean; leaf: [number, number, number]; stroke: number; seed: number;
  flight: Flight | null; look: 'animal' | 'tree';
}

/** A blow's mark: what the core is asked for it. */
export type MarkAsk = Pick<BlowAsk, 'kind' | 'path' | 'widthM' | 'depthM' | 'seed'>;

/** What a blow asks of the walk and the bodies of the page. */
export interface BlowPorts {
  /** The members drawn inside `shape` at real time `tS` (s). */
  reach(shape: Shape, tS: number): Victim[];
  /** The trees that stand inside `shape` on the map as it shows now (none where the page cannot say), answered once the card has drawn the question. */
  trees(shape: Shape): Promise<TreeStand[]>;
  /** Name the mark of the blow of stroke `stroke` (blow-book.ts), and name it again as its path grows: the map shows it from its contact, `contactS` (s), the core confirms it. */
  name(stroke: number, mark: MarkAsk, contactS: number): void;
  /** The members within `radiusM` of `at` (m) run away from it for a few seconds, then go back to their day, but the `spared` (those named dead). */
  flee(at: [number, number], radiusM: number, tS: number, spared: Victim[]): void;
  /** The census takes `victims` as dead, at once, at real time `tS`. */
  slay(victims: Victim[], tS: number, stroke: number): void;
  /** The bodies the blow made are laid, at once. */
  lay(bodies: BlowBody[]): void;
}

/** What a blow asks of the core (wasm `stomp` and `flick`): the path of its middle (squares) and its width, how deep it presses, the stroke's
 * seed, who stood in it (where each stood, squares, so the core finds the cell that holds it then; its group, and of a flick where it lies) and, of a flick, where the
 * tall plants it tore up are carried to (squares). The answer is the brush's (`Brushed`): the takers that died, `slain`. */
export interface BlowAsk {
  kind: 'stomp' | 'flick';
  path: Point[]; widthM: number; depthM: number; seed: number;
  victims: { at: Point; group: number; members: number; lies: Point | null }[];
  to: Point | null;
}

/** What a blow asks of god mode: the squares' side (m), the page's census and bodies, the core's blow, and whether a square is
 * land. */
export interface BlowHooks {
  squareM(): number;
  ports(): BlowPorts;
  strike(stroke: number, ask: BlowAsk): void;
  landAt(at: Point): boolean;
}
