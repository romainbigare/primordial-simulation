// A square's trails and paths settled over the ground around it, in one go (the work of `TrailSolve`, walk-trail-solve.ts): what the path worker runs for each
// job, and what a test runs to see the worker's answer is the page's. It reads the ground as the numbers of a `GroundShot` and holds no page object.
import type { NavLie } from './ground';
import { WalkNav } from './walk/walk-nav';
import { shotWorld, type GroundShot } from './walk/walk-nav-shot';
import { TrailSolve, type SolveInput, type SquareTrails } from './walk/walk-trail-solve';

/** The ms of work a call to `TrailSolve.step` is given (a step ends at a slice of work, so it goes a little over). */
const SOLVE_CALL_MS = 50;

/** The trails of square (`sx`, `sy`) of `side` m settled from `input` over `shot`'s ground with its `tiles` (by square: `x:y`); null where the ground lacks a tile its ways read. */
export function solveSquare(sx: number, sy: number, side: number, shot: GroundShot, tiles: Map<string, NavLie>, input: SolveInput): SquareTrails | null {
  const solve = new TrailSolve(sx, sy, side, new WalkNav(shotWorld(shot, tiles)), input);
  while (!solve.step(SOLVE_CALL_MS)) if (solve.stalled) return null;
  return solve.result;
}
