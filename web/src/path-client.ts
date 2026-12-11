// The page's end of the path worker (path-worker.ts): jobs go out one at a time (the worker has one thread), each with the walk's tiles it has not been sent,
// and the answer comes back to the call that sent the job. A tile is sent once and kept in the worker while the client holds it among the `TILES_KEPT` most lately used.
import type { NavLie } from './ground';
import type { ShotTiles } from './walk/walk-nav-shot';
import type { SolveInput, SquareTrails } from './walk/walk-trail-solve';
import type { PathAnswer, PathJob } from './path-worker';

/** The tiles the worker keeps: a few more than the 3 x 3 squares of a job, so the next square's job (which shares six of them) sends three. */
const TILES_KEPT = 15;

export class PathClient {
  private worker: Worker | null = null;
  private next = 1;
  private sent = new Map<NavLie, number>();
  private waiting = new Map<number, (made: SquareTrails | null) => void>();

  /** Whether a job is out. */
  get busy(): boolean { return this.waiting.size > 0; }

  /** Send the job of square (`sx`, `sy`) of `side` m; `done` is called with its trails (null: the ground lacked a tile, or the worker failed). */
  post(sx: number, sy: number, side: number, { shot, tiles }: ShotTiles, input: SolveInput, done: (made: SquareTrails | null) => void): void {
    const w = this.worker ??= this.start(), job = this.next++, fresh: [number, NavLie][] = [], ids: number[] = [];
    for (const lie of tiles) {
      let id = this.sent.get(lie);
      this.sent.delete(lie);
      if (id === undefined) { id = this.next++; fresh.push([id, lie]); }
      this.sent.set(lie, id);
      ids.push(id);
    }
    const drop: number[] = [];
    for (const [lie, id] of this.sent) { if (this.sent.size <= TILES_KEPT) break; if (!ids.includes(id)) { drop.push(id); this.sent.delete(lie); } }
    this.waiting.set(job, done);
    // (The input's counts are handed over, not copied: the page is done with them.)
    w.postMessage({ job, sx, sy, side, shot, ids, fresh, drop, input } satisfies PathJob, input.jobs.map(j => j.mass.buffer));
  }

  private start(): Worker {
    const source = document.getElementById('path-src')?.textContent ?? '', url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = (e: MessageEvent<PathAnswer>) => this.answer(e.data.job, e.data.made);
    w.onerror = () => { for (const job of [...this.waiting.keys()]) this.answer(job, null); };
    return w;
  }

  private answer(job: number, made: SquareTrails | null): void {
    const done = this.waiting.get(job);
    this.waiting.delete(job);
    done?.(made);
  }
}
