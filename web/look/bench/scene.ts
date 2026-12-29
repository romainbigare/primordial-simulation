// The bench's scene file (web/look/bench/*.json): what the camera looks at and what stands in front of it, in metres from the scene's
// origin (x east, y south). Every layer of the bench reads its own part of it (layers.ts).

/** The poses a body can be given by name (walk-types.ts `Pose`). */
export type PoseName = 'stand' | 'head_down' | 'walk' | 'run' | 'lie' | 'dead';

/** The camera: its middle, m; the metres a css pixel takes (a file may list several: one set of pictures each, bench.mjs); the map's side in css px; the screen's pixels to a css px (2 as a phone's). */
export interface CameraScene { center: [number, number]; mpp: number; px?: number; scale?: number }

/** The ground behind the animals: a flat colour (`#rrggbb`), or a picture (`png`, a path from the scene file's folder) of `mpp` metres a
 * pixel whose middle lies at `center` m; `grid`: faint lines every this many metres on it, so a body's moves against the ground show;
 * `lakes`: round lakes on it, each its middle and its radius, m (standing liquid to the treks, `treks`). */
export interface BackgroundScene { color?: string; png?: string; mpp?: number; center?: [number, number]; grid?: number; lakes?: [number, number, number][] }

/** A strip of water on the flat ground: ground past `at` m (east of it, or north, west, south by `side`) is liquid `depth` m deep, `color` as drawn. */
export interface WaterScene { side: 'east' | 'west' | 'north' | 'south'; at: number; depth?: number; color?: string }

/** One body given directly: its animal (a name of the bake or its number), place, heading (degrees, 0 east, 90 south), pose, speed (m/s, along
 * the heading from its place at time 0), gait phase at time 0 (strides), length (m; the bake's by default) and a label drawn beside it. */
export interface BodyScene { animal?: string | number; at: [number, number]; heading?: number; pose?: PoseName; speed?: number; phase?: number; length?: number; label?: string; dead?: DeadScene }

/** A body an edit killed (`source-slain.ts`): how it died, how far its decay has gone (0 whole, 1 gone), the seconds it has lain since it appeared (the embers
 * of a burnt body dim by it), and the rate it turns at (radians a second) while it drifts at its speed. Its heading is the way it lies. */
export interface DeadScene { cause: 'broken' | 'flame' | 'drowned' | 'crushed'; decay?: number; ageS?: number; turn?: number; flight?: FlightScene; tree?: TreeScene }

/** A thrown body's flight (body-types.ts `Flight`): from its place to `to` (m from the scene's origin), starting `t0` s after the scene starts (0 by default) and landing `seconds` later,
 * reaching `apexM` m, making `turns` turns; its heading is the way it lies at the end. */
export interface FlightScene { to: [number, number]; t0?: number; seconds: number; apexM: number; turns: number }

/** A tree body: its sprite (sprites.wgsl, a number under 102) and the colour of its leaves (linear); the body's `length` is its height. */
export interface TreeScene { sprite: number; leaf: [number, number, number] }

/** A sign: the animal of its icon, the members its words say, its place (m, or css px from the camera's middle: `signsUnit`), its style (a
 * badge and a ring come through the page's layout, `herd-layout.ts`, so a scene's herds must lie far enough apart) and
 * the radius of its ring (m or css px). */
export interface SignScene { animal: string; members: number; at: [number, number]; style?: 'badge' | 'ring'; radius?: number }

/** A made-up month plan in metres from the scene origin. */
export interface PeopleScene {
  fast?: boolean;
  example?: 'day';
  crowd?: number;
  people: { id: number; lengthM: number; startMonth?: number; endMonth?: number; acts: { name: import('../../src/source-people').PersonActName; animal: string; startS: number; at: [number, number]; velocity: [number, number]; heading: number; stride: number; phase: number }[] }[];
  parts: { id: number; animal: string; lengthM: number; at: [number, number]; heading: number; month: number; endMonth?: number }[];
}

/** What a herd does for the film: it grazes (the creep), waits on its grazing ground before the creep, rests (some members stand about), travels (the walk to its next ground) or drinks (the stand at the bank). */
export type Does = 'graze' | 'wait' | 'rest' | 'travel' | 'drink';

/** A herd made by the page's walk planner (walk-group.ts) on the flat ground: its animal, members, home, what it does, and the numbers the core
 * would give its kind (m/s, m, kg; the animal's own by default). */
export interface HerdScene { animal: string; members: number; at: [number, number]; does: Does; walkMs?: number; forageMs?: number; standM?: number; kg?: number; seed?: number }

/** How the camera follows a herd. */
export type Follow = 'herd' | 'herd-mid';

/** A film: `seconds` of real time at `fps` pictures a second. */
export interface FilmScene { seconds: number; fps: number }

/** A line of the lines' layer (lines.ts): its points (m from the scene's origin, or css px of the first view with `linesUnit` px), its class (`path`: a path
 * inside a square, a pulse running along it; `trek`: the way of a trek, drawn behind a head that sets out at the scene's start), its seed (0..1, the phase of a path's
 * pulse) and how much it is used (0..1). */
export interface LineScene { points: [number, number][]; kind?: 'trek' | 'path'; seed?: number; used?: number }

/** Made-up takers at a faster gear (treks.ts), on a map of `across` x `across` squares of the bench's square (4096 m; the scene's origin is the middle of the first):
 * each herd `[cell, adult kg, takes prey (1) or not (0), members]` (a cell is its row times `across` plus its column; the page draws the kind as the animal its mass
 * asks for), and each lot `[real time s, the herd it leaves, the herd it joins, members]` (herds by their place in `herds`), in the order of their times. */
export interface TreksScene { across: number; herds: [number, number, number, number][]; lots: [number, number, number, number][] }

/** A camera of the plates' script (plates.ts): its name, the middle it looks at (squares of the made-up map, 64 across) and the css px a square takes; `control`: the
 * check is made again over plates with no gutter, to show that it sees a seam. */
export interface CameraOfPlates { name: string; centre: [number, number]; s: number; control?: boolean }

/** The plates' script (the `plates` layer): the cameras it lists, one picture each (the picture's time is the camera's number), then the `frames` of a zoom about `centre`
 * from `from` to `to` css px a square. */
export interface PlatesScene { cameras: CameraOfPlates[]; zoom?: { centre: [number, number]; from: number; to: number; frames: number } }

/** A thing of the small tools' layer: its place (m from the scene's origin), when it starts (s, 0 by default) and how long it shows, s; and what its kind says: a boot's `sizeM` (the sole's length) and `turn`
 * (radians clockwise from east), a gust's `angle`, `sweepM`, `widthM` and `throwM`, a rain of soil's `halfWidthM`, `halfM`, `angle` and `throwM` (negative: water), and the `seed` its random details are drawn from. */
export interface BlowItemScene {
  at: [number, number]; t0?: number; lifeS?: number; seed?: number; sizeM?: number; turn?: number; angle?: number; sweepM?: number; widthM?: number; throwM?: number; runS?: number; share?: number; halfWidthM?: number; halfM?: number;
}

/** The small god tools (the `blow` layer, `blow.ts`): boots, gusts and rains of soil, each as the page's events make them (`tool-events.ts`). */
export interface BlowScene {
  boots?: BlowItemScene[]; gusts?: BlowItemScene[]; clods?: BlowItemScene[];
  /** Where a blow not yet struck would strike (`BlowAim`): only its shadow. */
  aim?: { finger?: boolean; at: [number, number]; sizeM?: number; turn?: number };
}

/** The Meteor shower (the `meteor` layer, `shower.ts`): landings (`age` s at time 0) and bodies falling, places in m from the scene's origin; the wind, m/s. */
export interface ShowerScene {
  landed?: { at: [number, number]; craterM: number; age: number; wet?: boolean; strong?: number; seed?: number }[];
  falling?: { head: [number, number]; headM: number; done: number; top: [number, number]; fallS?: number; seed?: number; under: [number, number]; underTop: [number, number] }[];
  wind?: [number, number];
}

/** The fire (the `fire` layer, `fire.ts`): a map of `w` x `h` squares of `cellM` m; the squares alight this month; burns of god mode,
 * each over `squares` from `seeds` (m from the map's corner), its ground hot within `hotM`; the flames' length, m (a forest's are long). */
export interface FireScene {
  w: number; h: number; cellM: number; wind?: [number, number]; flameM?: number;
  flames?: [number, number][];
  burns?: { squares: [number, number][]; seeds: [number, number][]; hotM?: number }[];
}

/** The map the live layer draws on: squares across and down and a square's side, m (one square of 4096 m where a scene gives none). The scene's origin is its middle. */
export interface MapScene { w: number; h: number; cellM: number }

export interface Scene {
  /** Play in real time with the map's frame budget, instead of waiting for every key for a still. */
  realtime?: boolean;
  name: string;
  map?: MapScene;
  shower?: ShowerScene;
  fire?: FireScene;
  camera: CameraScene;
  background: BackgroundScene;
  water?: WaterScene;
  /** The lines of the lines' layer, and the squares the animal view has in view (the look of a way where many, of a path where few). */
  lines?: LineScene[];
  linesUnit?: 'px' | 'm';
  /** Made-up herds and the lots that move between them, shown as fast play shows them by the page's own code (the `treks` layer). */
  treks?: TreksScene;
  squares?: number;
  bodies?: BodyScene[];
  herds?: HerdScene[];
  /** Made-up people and their month plans as one more source of the sprite layer (the `people` layer). */
  people?: PeopleScene;
  /** The signs (the page's `signs.ts` layer), and whether their places and radii are metres (`m`) or css px (`px`: the same picture at every `mpp`). */
  signs?: SignScene[];
  signsUnit?: 'm' | 'px';
  /** The plates' script: the screen composed from made-up plates (the `plates` layer, `plates.ts`). */
  plates?: PlatesScene;
  /** The small god tools: boots, gusts and rains of soil (the `blow` layer, `blow.ts`). */
  blow?: BlowScene;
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
