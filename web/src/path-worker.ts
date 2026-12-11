// The trails' and paths' solve (walk-trail-solve.ts) on a thread of its own, so the page's draw never waits for it: a Web Worker built into the page as text
// (build.mjs) and started from a Blob by path-client.ts. It takes one square's job (its input and the ground around it), keeps the walk's tiles it is sent
// (a tile is posted once, `fresh`, and let go when told, `drop`), and answers with the square's trails (`null` where the ground lacked a tile).
import type { NavLie } from './ground';
import type { GroundShot } from './walk/walk-nav-shot';
import type { SolveInput, SquareTrails } from './walk/walk-trail-solve';
import { solveSquare } from './path-solver';

/** A job handed in: its number, the square and its side, the ground around it with the numbers of its tiles, the tiles not posted before (by number) and those to let go, and the input. */
export interface PathJob { job: number; sx: number; sy: number; side: number; shot: GroundShot; ids: number[]; fresh: [number, NavLie][]; drop: number[]; input: SolveInput }
/** The answer to a job: its number and the square's trails (null: the ground lacked a tile). */
export interface PathAnswer { job: number; made: SquareTrails | null }
const host = self as unknown as { postMessage(m: PathAnswer): void; onmessage: ((e: MessageEvent<PathJob>) => void) | null };

const kept = new Map<number, NavLie>();
host.onmessage = e => {
  const m = e.data, tiles = new Map<string, NavLie>();
  for (const [id, lie] of m.fresh) kept.set(id, lie);
  m.shot.squares.forEach(([x, y], i) => { const lie = kept.get(m.ids[i]); if (lie) tiles.set(`${x}:${y}`, lie); });
  host.postMessage({ job: m.job, made: solveSquare(m.sx, m.sy, m.side, m.shot, tiles, m.input) });
  for (const id of m.drop) kept.delete(id);
};
