// What the world's worker (worker.ts) shares between its files: the core it runs, the job in progress, how it reads the
// core's memory, and how it answers the page.
import { copied } from './core-memory';
import type { Command, Core } from './worker-types';

/** The numbers before the heights of a preview (wasm/src/shown.rs `preview`): its window, its version and whether it
 * is a part, u32. */
const PREVIEW_HEAD = 6;

export const host = self as unknown as { postMessage(m: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<Command>) => void) | null };

/** A job of the core in progress (wasm `work_step`): what is done once its last stage ran, handed the job's answer
 * (`work_answer`) and the time its stages took, ms; and that time so far. */
export interface Job { ended: (answer: string, ms: number) => void; ms: number }

/** The core now (null: none yet, or it stopped), what a core is started from (`init`: the core compiled, the most memory it
 * may take and the script of its pool's helpers), why it stopped, whether the core holds a world
 * (a new one's job ended, or a saved one opened), whether the world stands on a saved one (`open`: the tiles' workers are
 * handed the parts its ground is made of), and the job in progress (null: none). */
export const run: { core: Core | null; start: { compiled: WebAssembly.Module; room: number; helper: string } | null; stopped: string; world: boolean; fromSaved: boolean; job: Job | null } = { core: null, start: null, stopped: '', world: false, fromSaved: false, job: null };

/** The core began a job (`month`, `new_world`, or a call that answered `{"work":true}`): `ended` runs once its last stage ran. */
export function begin(ended: Job['ended']): void { run.job = { ended, ms: 0 }; }

/** Hand `answer`, the core's answer to a call whose long part may run as a job, to `then`: at once, or once the job it
 * began (`{"work":true}`) ended, its answer then the job's (`work_answer`). */
export function answered(answer: string, then: (answer: string) => void): void {
  if ((JSON.parse(answer) as { work?: boolean }).work === true) begin(then);
  else then(answer);
}

/** A copy of `n` bytes of the core's memory from `at`, which the page can take over. */
export const bytes = (at: number, n: number): Uint8Array<ArrayBuffer> => copied(run.core!.memory, at, n);

/** Hand `data` to the core (`input`) and run `use`, which reads it: nothing back, or why it refused it, as text. */
export function handIn(data: ArrayBuffer, use: () => number): string {
  const c = run.core!, n = data.byteLength;
  const into = c.input(n); // (it may grow the memory: its buffer is read after)
  new Uint8Array(c.memory.buffer, into, n).set(new Uint8Array(data));
  const at = use();
  return new TextDecoder().decode(bytes(at, c.out_len()));
}

/** What edits moved the ground since the ground the page shows (wasm/src/shown.rs `preview`): whole, or of the part
 * the last paint may have moved (`part`): the window of the terrain's samples (west column, north row, width, height),
 * the version of the samples it moved from (`over`: the page draws it over the tiles made of that version alone),
 * whether it is a part, and of its samples row by row how far each moved, m, and the depth of its loose ground once
 * built again, m. */
export function preview(part = false): { window: [number, number, number, number]; over: number; part: boolean; dh: Float32Array; loose: Float32Array } {
  const c = run.core!, raw = bytes(c.preview(part ? 1 : 0), c.out_len());
  const head = new Uint32Array(raw.buffer, 0, PREVIEW_HEAD), n = head[2] * head[3], at = 4 * PREVIEW_HEAD;
  // (Both views of the one copy, which the page takes over: `moved`.)
  return { window: [head[0], head[1], head[2], head[3]], over: head[4], part: head[5] !== 0, dh: new Float32Array(raw.buffer, at, n), loose: new Float32Array(raw.buffer, at + 4 * n, n) };
}

/** The buffers of a preview, for the page to take over. */
export const moved = (p: { dh: Float32Array }): Transferable[] => [p.dh.buffer];

/** The text the core last returned at `at`. */
export function text(at: number): string {
  return new TextDecoder().decode(bytes(at, run.core!.out_len()));
}

/** Tell the page of the error `e`; a trap inside the core stops it (`run.stopped`). */
export function failed(e: unknown): void {
  if (e instanceof WebAssembly.RuntimeError) {
    run.core = null; run.job = null; run.world = false;
    run.stopped = `The world stopped: the core failed inside (${e.message}). Make a new world, or open a saved one.`;
  }
  host.postMessage({ kind: 'error', text: run.stopped || (e instanceof Error ? e.message : String(e)) }, []);
}
