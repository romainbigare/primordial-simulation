// The ground the page's walk planner (walk-group.ts) goes over in the bench: flat, open, every point read, with an optional strip of liquid.
// It is a `Nav` (walk-types.ts) of plain numbers: a body stands wherever the liquid is not deeper than it, and a way is the straight line
// between two points where no point along it is a wall.
import type { Body, GroundBox, Nav, Spread, V2, Wear } from '../../src/walk/walk-types';
import type { WaterScene } from './scene';

/** The liquid of a strip is this deep at its edge, rising to its depth over this many metres (a bank, not a cliff). */
const BANK_M = 4;
/** A way is looked at for walls every this many metres. */
const LOOK_EVERY_M = 2;
/** A body is stopped by liquid deeper than this share of its standing height (it floats: laws.md 3b "A flood"). */
const WALL_SHARE = 0.5;
/** The strip's depth, m, where the scene gives none. */
const DEFAULT_DEPTH_M = 1.5;

export class FlatNav implements Nav {
  readonly version = 0;
  readonly changes = 0;
  readonly texelM = LOOK_EVERY_M;
  readonly squares: [number, number] = [1, 1];
  /** `origin`: the scene's origin on the map, m; `water`: the strip of liquid of the scene (none: dry). */
  constructor(private origin: V2, private water: WaterScene | undefined) {}

  known(): boolean { return true; }
  onKept<T>(f: () => T): T { return f(); }

  depthAt(x: number, y: number): number {
    const w = this.water;
    if (!w) return 0;
    const along = w.side === 'east' ? x - this.origin[0] - w.at : w.side === 'west' ? this.origin[0] - x - w.at : w.side === 'south' ? y - this.origin[1] - w.at : this.origin[1] - y - w.at;
    return Math.min(Math.max(along / BANK_M, 0), 1) * (w.depth ?? DEFAULT_DEPTH_M);
  }

  texelDepth(x: number, y: number): number { return this.depthAt(x, y); }
  pointDepth(x: number, y: number): number { return this.depthAt(x, y); }
  canopyAt(): number { return 0; }
  shot(): null { return null; }
  wall(b: Body, x: number, y: number): boolean { return this.depthAt(x, y) > WALL_SHARE * b.standM; }
  speedShare(): number { return 1; }

  path(b: Body, from: V2, to: V2): V2[] | null { return this.clear(b, from, to) ? [from, to] : null; }

  clear(b: Body, from: V2, to: V2): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / LOOK_EVERY_M));
    for (let i = 0; i <= n; i++) if (this.wall(b, from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n)) return false;
    return true;
  }

  spread(_b: Body, _goal: V2, _box: GroundBox, _wear: Wear | null, _mass: (x: number, y: number) => number): Spread | null { return null; }
}
