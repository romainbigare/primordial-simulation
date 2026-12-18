// What the world's worker (worker.ts) is told and what the core, as WebAssembly, exports to it.
import type { BlowAsk } from './blow-types';
import type { Pacing } from './gear-law';

/** The core's exports (wasm/src/lib.rs and its modules). */
export interface Core {
  memory: WebAssembly.Memory;
  new_world(seed: number, size: number, south: number, north: number, drawn: number, variety: number, soft: number): number;
  input(len: number): number;
  open_world(): number;
  step_month(): void;
  year(): number;
  day(): number;
  meta(): number;
  frame(): number;
  squares(): number;
  table(whole: number): number;
  ground_parts(): number;
  discharge(): number;
  plumes(): number;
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
  probe(x: number, y: number): number;
  run_up(x: number, y: number, radius: number, height: number, tool: number): number;
  splash_height(crater: number): number;
  course_begin(x: number, y: number, radius: number, amount: number, tool: number): number;
  course_join(x: number, y: number, radius: number, amount: number, tool: number, time: number): number;
  course_rain(): number;
  course_advance(until: number): number;
  course_end(): number;
  kinds(): number;
  brush(tool: number, radius: number, row: number): number;
  /** A blow of Stomp or Flick (wasm/src/edit/blow.rs): the place (squares), the sole's or strip's length and width (m), its turn, its depth (m) and a number; the victims in the input. */
  stomp(x: number, y: number, lengthM: number, widthM: number, turn: number, depthM: number, seed: number): number;
  flick(x: number, y: number, lengthM: number, widthM: number, turn: number, depthM: number, seed: number, toX: number, toY: number): number;
  settle(): number;
  save_world(): number;
  undo(): number;
  ground_shown(version: number): void;
  preview(part: number): number;
  out_len(): number;
}

/** What the page tells the worker. */
export type Command =
  | { cmd: 'init'; wasm: ArrayBuffer }
  | { cmd: 'new'; seed: number; size: number; band: [number, number]; drawn: boolean; variety: number; soft: boolean; held: boolean }
  | { cmd: 'open'; saved: ArrayBuffer; held: boolean }
  | ({ cmd: 'gear' } & Pacing)
  | { cmd: 'hold'; on: boolean }
  | { cmd: 'sight'; on: boolean }
  | { cmd: 'step'; months: number }
  | { cmd: 'things'; at: [number, number, number, number] | null }
  | { cmd: 'probe'; at: [number, number] }
  | { cmd: 'runup'; at: [number, number]; radius: number; height: number; tool: number }
  | { cmd: 'splash'; crater: number }
  | { cmd: 'course'; op: 'begin' | 'join'; at: [number, number]; radius: number; amount: number; tool: number; time: number }
  | { cmd: 'courseRain' }
  | { cmd: 'courseAdvance'; until: number }
  | { cmd: 'courseEnd' }
  | { cmd: 'blow'; ask: BlowAsk }
  | { cmd: 'brush'; tool: number; stamps: Float64Array; radius: number; row: number }
  | { cmd: 'settle' }
  | { cmd: 'undo' }
  | { cmd: 'groundShown'; version: number }
  | { cmd: 'save' }
  | { cmd: 'shown'; frames: number };
