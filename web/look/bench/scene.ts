// The bench's scene file (web/look/bench/*.json): what the camera looks at and what stands in front of it, in metres from the scene's
// origin (x east, y south). Every layer of the bench reads its own part of it (layers.ts).

/** The poses a body can be given by name (walk-types.ts `Pose`). */
export type PoseName = 'stand' | 'head_down' | 'walk' | 'run' | 'lie' | 'dead';

/** The camera: its middle, m; the metres a css pixel takes (a file may list several: one set of pictures each, bench.mjs); the map's side in css px; the screen's pixels to a css px (2 as a phone's). */
export interface CameraScene { center: [number, number]; mpp: number; px?: number; scale?: number }

/** The ground behind the animals: a flat colour (`#rrggbb`), or a picture (`png`, a path from the scene file's folder) of `mpp` metres a
 * pixel whose middle lies at `center` m; `grid`: faint lines every this many metres on it, so a body's moves against the ground show. */
export interface BackgroundScene { color?: string; png?: string; mpp?: number; center?: [number, number]; grid?: number }

/** A strip of water on the flat ground: ground past `at` m (east of it, or north, west, south by `side`) is liquid `depth` m deep, `color` as drawn. */
export interface WaterScene { side: 'east' | 'west' | 'north' | 'south'; at: number; depth?: number; color?: string }

/** One body given directly: its animal (a name of the bake or its number), place, heading (degrees, 0 east, 90 south), pose, speed (m/s, along
 * the heading from its place at time 0), gait phase at time 0 (strides), length (m; the bake's by default) and a label drawn beside it. */
export interface BodyScene { animal: string | number; at: [number, number]; heading?: number; pose?: PoseName; speed?: number; phase?: number; length?: number; label?: string }

/** A sign: the animal of its icon, the members its words say, its place (m, or css px from the camera's middle: `signsUnit`), its style (a
 * badge and a ring come through the page's layout, `herd-layout.ts`, so a scene's herds must lie far enough apart; a rider is put as it is) and
 * the radius of its ring (m or css px). */
export interface SignScene { animal: string; members: number; at: [number, number]; style?: 'badge' | 'rider' | 'ring'; radius?: number }

/** What a herd does for the film: it grazes (the creep), waits on its grazing ground before the creep, rests (some members stand about), travels (the walk to its next ground) or drinks (the stand at the bank). */
export type Does = 'graze' | 'wait' | 'rest' | 'travel' | 'drink';

/** A herd made by the page's walk planner (walk-group.ts) on the flat ground: its animal, members, home, what it does, and the numbers the core
 * would give its kind (m/s, m, kg; the animal's own by default). */
export interface HerdScene { animal: string; members: number; at: [number, number]; does: Does; walkMs?: number; forageMs?: number; standM?: number; kg?: number; seed?: number }

/** How the camera follows a herd. */
export type Follow = 'herd' | 'herd-mid';

/** A film: `seconds` of real time at `fps` pictures a second. */
export interface FilmScene { seconds: number; fps: number }

/** A line of the lines' layer (lines.ts): its points (m from the scene's origin, or css px of the first view with `linesUnit` px), its class (`way`: a long way; `path`: a path
 * inside a square), its seed (0..1, the phase of its pulse) and how much it is used (0..1). */
export interface LineScene { points: [number, number][]; kind?: 'way' | 'path'; seed?: number; used?: number }

/** Ways of the takers (ways.ts), made up or dumped from a world, over a map of `across` x `across` squares (cells of one square each, or `cells`: `[cell, west, north, east, south]` in squares), a square `cellM` m, its north-west corner at `at` (m from the scene's origin): each
 * edge `[from, to, root, members a year]` (a cell is its row times `across` plus its column), and the animal each root's herds are drawn as. The page's own joining, rounding and riders make the lines. */
export interface WaysScene { across: number; cellM: number; at: [number, number]; animals: string[]; edges: [number, number, number, number][]; cells?: [number, number, number, number, number][] }

export interface Scene {
  name: string;
  camera: CameraScene;
  background: BackgroundScene;
  water?: WaterScene;
  /** The lines of the lines' layer, and the squares the animal view has in view (the look of a way where many, of a path where few). */
  lines?: LineScene[];
  linesUnit?: 'px' | 'm';
  /** The squares (west, north) whose paths are built: the long ways inside them show as ways alone (lines.ts `cover`); none: no square is built. */
  built?: [number, number][];
  /** Ways of made-up herds, made into lines and riders by the page's own code (the `ways` layer). */
  ways?: WaysScene;
  /** The look of the lines' pulse: a long tail or a short one (lines.ts `PULSE_LONG`, `PULSE_SHORT`). */
  pulse?: 'long' | 'short';
  squares?: number;
  bodies?: BodyScene[];
  herds?: HerdScene[];
  /** The signs (the page's `signs.ts` layer), and whether their places and radii are metres (`m`) or css px (`px`: the same picture at every `mpp`). */
  signs?: SignScene[];
  signsUnit?: 'm' | 'px';
  /** The animal chosen in the Animals panel: its signs take its colour and pulse. */
  chosen?: string;
  /** The real times (s from the scene's start) of the pictures (0 by default). */
  times?: number[];
  film?: FilmScene;
  /** The camera follows the first herd's middle through the film (`herd`), or stands where it is in the middle of the film (`herd-mid`);
   * its `center` is then a shift from that place. An object names it for each view of `camera.mpp` (`{ "0.1": "herd-mid", "0.02": "herd" }`). */
  follow?: Follow | Record<string, Follow>;
}

/** The map's side in css px by default. */
export const DEFAULT_PX = 400;
