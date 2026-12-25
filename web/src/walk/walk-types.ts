// The shared words of the animals' walk (docs: review/roadmap.md 5.8). Where a body stands is a function of the page's
// real clock only: the world's clock (its monthly frames) says who exists in each square, never where or how fast a body
// goes. A group's day is a timetable of bouts (rest, forage, travel, drink, chase, flee); each bout is cut into motion
// keys, straight legs of constant velocity in real seconds, that the GPU plays forward (members.wgsl). A body never goes
// faster than its gait, and its legs step by the ground it covers.
//
// Units, for every module of the walk: metres from the map's north-west corner (x east, y south); real seconds of the
// page's clock (`Moment.realS`, between.ts); headings in radians, 0 east, π/2 south. No module of the walk reads `Date`,
// `performance` or `Math.random`: its only random source is `lowbias` (seed.ts), so a
// picture taken at a given moment is the same every time.
import type { Genes } from '../animal-form';
import type { ShotTiles } from './walk-nav-shot';

/** A point or a vector, m or m/s. */
export type V2 = [number, number];

/** What a body's pose shows: the poses every library animal is baked in (animals.json), in the atlas's order. */
export const enum Pose { Stand, HeadDown, Walk, Run, Lie, Dead }

/** What a group does in a bout (a walk to the bout's ground comes first in it, walk-bouts.ts `Plan`; a chase is a scene, walk-chases.ts). */
export const enum Activity { Rest, Forage, Drink }

/** One leg of a body's way: from `p0` at real time `t0` it goes at velocity `v` until `t1`, then stands at
 * p0 + v (t1 − t0). `phase0` is its gait's phase at `t0` (strides, its fraction the frame); the phase grows by the ground
 * covered over `stride` m, so the legs always match the ground. `animal` is its library animal (animals.json), `lengthM`
 * its drawn length, `alpha` how much it shows (fading in and out at a census). */
export interface MotionKey {
  p0: V2; v: V2; t0: number; t1: number; heading: number; pose: Pose;
  phase0: number; stride: number; animal: number; lengthM: number; alpha: number;
}
/** What a body's keys are asked of: a group (walk-group.ts), or a kill's scene (walk-chases.ts). */
export interface Keyed { keyOf(rank: number, t: number): MotionKey; changing(rank: number, t: number): boolean }
/** A body: what asks its key, and its rank. */
export interface BodyRef { group: Keyed; rank: number }
/** A slot of takers of a cell as the walk reads it (view/src/herds.rs, herds.ts `readTakers`): the core's own numbers,
 * one source each. `adultKg` is its kind's adult mass, kg (the `MASS` gene: the animal it is drawn as is the kind's, whatever its members' age), `youngKg` the living mass of a
 * young member, kg (0 where it has none). `walkMs`, `forageMs` are its adult's speeds walking and searching while it eats, at
 * the work its body keeps at its ground's temperature; `standM` the height it stands (liquid deeper floats it, laws.md 3b
 * "A flood"); `perMJ` the work of its walk, J a m of an adult; `work` the share of its day it is out eating (`Rate::out`);
 * `restW` its upkeep at rest without its gut, W (`fauna::stride`: Kleiber's law at its pace); `drinksPerDay` its drinks a
 * day, of its own cell's liquid and what it fetches (`fauna::way::drinks`). `sprintMs` is its adult's top sprint at that work, m/s (`fauna::stride`: the fit of
 * mammals' fastest runs over their mass), for chases, and `warmMs` its walking speed at the full pace of its work (`walkMs` over the share of its work its body keeps). `roamM` is the radius of its home range, m. Where the cell ran no month yet `forageMs`, `work` and
 * `drinksPerDay` are 0. */
export interface SlotLife {
  cell: number; slot: number; root: number; adults: number; young: number; adultKg: number; youngKg: number;
  genes: Omit<Genes, 'kg'>; roamM: number; walkMs: number; forageMs: number; standM: number;
  perMJ: number; work: number; drinksPerDay: number; restW: number; sprintMs: number; warmMs: number;
}

/** A body as the ground is asked about it: its living mass, kg, drawn length and standing height, m, the work of a metre of
 * its walk, J, its walking speed, m/s, and its upkeep at rest, W (the most power it can work at is a multiple of it). */
export interface Body { kg: number; lengthM: number; standM: number; perMJ: number; walkMs: number; restW: number }

/** A rectangle of the map, m: west, north, east, south. */
export type GroundBox = [number, number, number, number];

/** How worn the ground is: the passes a year over the point (trampling, taken by the cover's loss: walk-nav.ts `CLEARED_PASSES`). */
export interface Wear { at(x: number, y: number): number }

/** What goes along one step of a spread's ways: from a node's middle to the next toward the goal, and the passes a year over it. */
export interface Flow { from: V2; to: V2; flow: number }

/** A search outward from a goal (`Nav.spread`): `run` opens at most `opens` nodes and says whether the ground ran out (every node it
 * can reach has its way); `flows` gives what `mass` (passes a year that start at a point, per node) comes to along the steps of the
 * cheapest ways to the goal, where every node's way joins those of the nodes beyond it. */
export interface Spread {
  run(opens: number): boolean;
  flows(): Flow[];
}

/** The ground the walk goes over (walk-nav.ts), for one frame of the world: `version` changes when its liquid or its
 * ground does (a pond's level, a river's width, a flood, an edit). `wall` is ground the body cannot cross (liquid deeper
 * than it stands, a current that sweeps it, a cliff); `speedShare` the share of its speed it keeps there (wading, a climb
 * that asks more power than it can spare; `heading`, radians, says which way it goes: none, the way up the slope); `path` a way of straight legs from `from` to `to` around the walls, or null where none is found within
 * `budgetMs` of work (then the body stays where it is). */
export interface Nav {
  version: number;
  /** What is built from the ground (the trails' paths) is built again when this moves: the liquid or the form changed, not a tile read in. */
  changes: number;
  /** The map's squares across and down. */
  squares: [number, number];
  /** Whether the ground at the point is read (its tile is made); asking for it asks for the tile. */
  known(x: number, y: number): boolean;
  /** What `f` reads of the ground kept now, asking for no tile: a tile not made yet reads as level, dry ground. */
  onKept<T>(f: () => T): T;
  /** A texel's side, m. */
  texelM: number;
  /** The liquid's depth, m, as two questions: the texel answers for the way, the point for the body (walk-nav-ground.ts). */
  texelDepth(x: number, y: number): number;
  pointDepth(x: number, y: number): number;
  canopyAt(x: number, y: number): number;
  wall(b: Body, x: number, y: number): boolean;
  speedShare(b: Body, x: number, y: number, heading?: number): number;
  path(b: Body, from: V2, to: V2, budgetMs: number): V2[] | null;
  /** Whether the straight line from `from` to `to` crosses no wall. */
  clear(b: Body, from: V2, to: V2): boolean;
  /** The trails' search (walk-trails.ts): the cheapest ways to `goal` over `box`, the ground worn by `wear`; null where the goal is a wall or the ground is not read. */
  spread(b: Body, goal: V2, box: GroundBox, wear: Wear | null, mass: (x: number, y: number) => number): Spread | null;
  /** The ground around square (`sx`, `sy`) as plain numbers for a worker (walk-nav-shot.ts); null while a tile of it is not read (each is asked for). */
  shot(sx: number, sy: number): ShotTiles | null;
}
