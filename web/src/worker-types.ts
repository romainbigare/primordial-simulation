// What the world's worker (worker.ts) is told and what the core, as WebAssembly, exports to it.
import type { IslandShape } from './shape';
import type { Weather } from './weather';
import type { BlowAsk } from './blow-types';
import type { Pacing } from './gear-law';

/** The core's exports (wasm/src/lib.rs and its modules). */
export interface Core {
  memory: WebAssembly.Memory;
  /** Begins the job that makes a new world (0; 1: refused, nothing begun): the world exists once the job ends. */
  new_world(seed: number, size: number, south: number, north: number, shape: number, variety: number, weather: number, coldRoster: number, adaptive: number, coarseGround: number): number;
  input(len: number): number;
  open_world(): number;
  /** Begins the job of a month (0). */
  month(): number;
  /** Runs the next stage of the job in progress: 1 when no job remains (it just ended, or there was none), else 0. */
  work_step(): number;
  /** The next stage of the job in progress, as JSON text (`Stage`; `{}` when none). */
  work_stage(): number;
  /** The answer of the job that ended last, taken once, as text (empty when none). */
  work_answer(): number;
  year(): number;
  day(): number;
  meta(): number;
  frame(): number;
  squares(): number;
  grid_version(): number;
  table(whole: number): number;
  ground_parts(): number;
  ground_links(): number;
  river_fork(): number;
  discharge(): number;
  plumes(): number;
  /** The squares edits changed since the last frame (wasm/src/edit/touched.rs), after `discharge`. */
  touched(): number;
  flood(): number;
  takers(): number;
  takers_version(): number;
  marks(): number;
  ways(): number;
  ways_version(): number;
  ground_version(): number;
  settled_relief(): number;
  relief(): number;
  things(x: number, y: number, w: number, h: number): number;
  cells(): number;
  /** The threads that share the world's loops now (wasm/src/pool.rs). */
  pool_threads(): number;
  probe(x: number, y: number): number;
  run_up(x: number, y: number, radius: number, height: number, tool: number): number;
  aim_wave(x: number, y: number, radius: number, height: number, tool: number): number;
  splash_height(crater: number): number;
  /** A flood's course begins, joins the one under way, or runs the stroke's rain; its answer, `{"began": bool}`, is
   * `{"work":true}` where the ground is read anew first as a job, and then comes from `work_answer` once the job ends. */
  course_begin(x: number, y: number, radius: number, amount: number, tool: number): number;
  course_join(x: number, y: number, radius: number, amount: number, tool: number, time: number): number;
  course_rain(): number;
  course_advance(until: number): number;
  /** The course laid; its answer, as `brush`'s, is `{"work":true}` and then comes from `work_answer` (`{"changed":
   * false}` at once where no course is under way). */
  course_end(): number;
  kinds(): number;
  brush(tool: number, radius: number, row: number): number;
  /** A blow of Stomp or Flick (wasm/src/edit/blow.rs): how many places its path has, its width and depth (m) and a number; the path and the victims in the input. */
  stomp(places: number, widthM: number, depthM: number, seed: number): number;
  flick(places: number, widthM: number, depthM: number, seed: number, toX: number, toY: number): number;
  /** The stroke settles; its answer, as `brush`'s, `stomp`'s and `flick`'s, is `{"work":true}` where the
   * settling runs as a job, and then comes from `work_answer` once the job ends. */
  settle(): number;
  /** The stroke's edits settled, the stroke going on; its answer as `brush`'s. */
  settle_within(): number;
  save_world(): number;
  /** The last stroke undone; its answer, `{"done": bool}`, is `{"work":true}` while the cells' table follows as a job,
   * and then comes from `work_answer`. */
  undo(): number;
  ground_shown(version: number): void;
  preview(part: number): number;
  out_len(): number;
}

/** The next stage of the job in progress (wasm `work_stage`): its job, its name, the stages done and how many there are
 * (`of` may grow as the job runs). */
export interface Stage { job: 'world' | 'month' | 'settle' | 'edit'; stage: string; at: number; of: number }

/** What the page tells the worker. */
export type Command =
  | { cmd: 'init'; wasm: ArrayBuffer; room: number; helper: string }
  | { cmd: 'new'; seed: number; size: number; band: [number, number]; shape: IslandShape; variety: number; weather: Weather; coldRoster: boolean; adaptive: boolean; coarseGround: boolean; held: boolean; referenceYear: number | null; referenceId: number }
  | { cmd: 'open'; saved: ArrayBuffer; held: boolean }
  | ({ cmd: 'gear' } & Pacing)
  | { cmd: 'hold'; on: boolean }
  | { cmd: 'sight'; on: boolean }
  | { cmd: 'step'; months: number }
  | { cmd: 'stopReference'; id: number }
  | { cmd: 'things'; at: [number, number, number, number] | null }
  | { cmd: 'probe'; at: [number, number] }
  | { cmd: 'runup'; at: [number, number]; radius: number; height: number; tool: number }
  | { cmd: 'waveAim'; at: [number, number]; radius: number; height: number; tool: number }
  | { cmd: 'splash'; crater: number }
  | { cmd: 'course'; op: 'begin' | 'join'; at: [number, number]; radius: number; amount: number; tool: number; time: number }
  | { cmd: 'courseRain' }
  | { cmd: 'courseAdvance'; until: number }
  | { cmd: 'courseEnd' }
  | { cmd: 'blow'; ask: BlowAsk }
  | { cmd: 'brush'; tool: number; stamps: Float64Array; radius: number; row: number }
  | { cmd: 'settle' }
  | { cmd: 'settleWithin' }
  | { cmd: 'undo' }
  | { cmd: 'groundShown'; version: number }
  | { cmd: 'save' }
  | { cmd: 'shown'; frames: number };

/** What the page tells the worker of how it runs, which acts at once, even while a job is in progress. */
export type Control = Extract<Command, { cmd: 'init' | 'gear' | 'hold' | 'sight' | 'shown' }>;
/** What reads or changes the world: it waits in the queue while a job is in progress. */
export type WorldCommand = Exclude<Command, Control>;
