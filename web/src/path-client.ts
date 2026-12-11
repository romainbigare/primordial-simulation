// The page's end of the path workers (path-worker.ts): a pool of `min(WORKERS_MOST, cores - 1)` workers, at least one, each taking one job at a time with the walk's tiles it has
// not been sent. A job goes to the idle worker that holds most of its tiles, and the answer comes back to the call that sent the job. A tile is sent once to each worker and
// kept there while the client holds it among that worker's `TILES_KEPT` most lately used.
import type { NavLie } from './ground';
import type { ShotTiles } from './walk/walk-nav-shot';
import type { SolveInput, SquareTrails } from './walk/walk-trail-solve';
import type { PathAnswer, PathJob } from './path-worker';
import { spend } from './cost';

/** The tiles a worker keeps: a few more than the 3 x 3 squares of a job, so the next square's job (which shares six of them) sends three. */
const TILES_KEPT = 15;
/** The most workers the pool starts: the page's thread and the draw keep a core of their own. */
const WORKERS_MOST = 4;

/** One worker: its thread (made at its first job), the tiles it holds (by number) and the job it is on (0: none). */
interface Member { thread: Worker | null; sent: Map<NavLie, number>; job: number }

export class PathClient {
  private members: Member[] = Array.from({ length: Math.max(Math.min(WORKERS_MOST, (navigator.hardwareConcurrency || 2) - 1), 1) }, () => ({ thread: null, sent: new Map(), job: 0 }));
  private next = 1;
  private waiting = new Map<number, (made: SquareTrails | null) => void>();

  /** The workers of the pool. */
  get size(): number { return this.members.length; }

  /** Whether some worker is idle. */
  get free(): boolean { return this.members.some(m => m.job === 0); }

  /** Send the job of square (`sx`, `sy`) of `side` m to an idle worker (see `free`); `done` is called with its trails (null: the ground lacked a tile, or the worker failed). */
  post(sx: number, sy: number, side: number, { shot, tiles }: ShotTiles, input: SolveInput, done: (made: SquareTrails | null) => void): void {
    const idle = this.members.filter(m => m.job === 0), held = (m: Member): number => tiles.filter(t => m.sent.has(t)).length;
    const member = idle.reduce((best, m) => (held(m) > held(best) ? m : best)), job = this.next++, fresh: [number, NavLie][] = [], ids: number[] = [];
    for (const lie of tiles) {
      let id = member.sent.get(lie);
      member.sent.delete(lie);
      if (id === undefined) { id = this.next++; fresh.push([id, lie]); }
      member.sent.set(lie, id);
      ids.push(id);
    }
    const drop: number[] = [];
    for (const [lie, id] of member.sent) { if (member.sent.size <= TILES_KEPT) break; if (!ids.includes(id)) { drop.push(id); member.sent.delete(lie); } }
    member.job = job;
    const postedAt = performance.now();
    this.waiting.set(job, made => { spend('path settle', performance.now() - postedAt); done(made); });
    // (The input's counts are handed over, not copied: the page is done with them.)
    (member.thread ??= this.start(member)).postMessage({ job, sx, sy, side, shot, ids, fresh, drop, input } satisfies PathJob, input.jobs.map(j => j.mass.buffer));
  }

  private start(member: Member): Worker {
    const source = document.getElementById('path-src')?.textContent ?? '', url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = (e: MessageEvent<PathAnswer>) => this.answer(member, e.data.made);
    w.onerror = () => this.answer(member, null);
    return w;
  }

  private answer(member: Member, made: SquareTrails | null): void {
    const done = this.waiting.get(member.job);
    this.waiting.delete(member.job);
    member.job = 0;
    done?.(made);
  }
}
