// The ground the animals walk over, as the walk asks it (walk-types.ts `Nav`): the grid of herd-ground.ts (`GRID` cells across
// a square, a byte each: whether liquid stands in it, how steep it is), over the whole map. A cell with liquid is a wall; a steep
// cell slows a body. A way round the walls is found on the grid (A*), then pulled straight where the eye sees across.
import { GRID, GROUND_NONE, HerdGrounds, SquareGround } from './herd-ground';
import type { Body, Nav, V2 } from './walk-types';

/** How often the squares' grounds are asked again whether the ground changed (a pond's level, a tile made again), ms. */
const REFRESH_MS = 1000;
/** The share of its speed a body keeps on the steepest cell the grid tells (seven steps of steepness, herd-ground.ts). */
const STEEP_KEEP = 0.5;
const STEEP_STEPS = 7;
/** The depth of liquid a wet cell holds, m: where it hides an animal wholly (herd-ground.ts `HIDDEN_M`). */
const WET_DEPTH_M = 0.12;
/** A straight way is tried every this share of a cell's side. */
const SIGHT_STEP = 0.4;
/** The way is looked for in the box of the two ends and this many cells about it, over this many cells at most. */
const BOX_CELLS = 24, NODES_MOST = 6000;
/** The cost of a step along a cell's side and across its corner, in cells. */
const STEP_COST = [1, Math.SQRT2];

/** The grid navigation over the map's `w` x `h` squares of `cellM` m. */
export class GridNav implements Nav {
  /** Changes when the ground of any square the walk looked at changed. */
  version = 0;
  private squares = new Map<number, SquareGround>();
  private asked = -Infinity;
  /** The map's squares that hold standing liquid (a byte each), which stand for the ground of a square whose tiles are not made yet. */
  private coarse: Uint8Array | null = null;
  private readonly cell: number;

  constructor(private grounds: HerdGrounds, private w: number, private h: number, private cellM: number) { this.cell = cellM / GRID; }

  /** Ask again, at most every `REFRESH_MS`, whether the grounds the walk used changed, at real time `ms`. */
  refresh(ms: number): void {
    if (ms - this.asked < REFRESH_MS) return;
    this.asked = ms;
    for (const [key, held] of this.squares) {
      const now = this.grounds.of(key % this.w, Math.floor(key / this.w));
      if (now !== held) { this.squares.set(key, now); this.version++; }
    }
  }

  /** The wet squares `wet` of the map's frame now: where a square has no tile, a wet square is a wall as a whole. */
  setWet(wet: Uint8Array): void {
    if (wet === this.coarse) return;
    this.coarse = wet;
    this.version++;
  }

  /** The byte of the cell that holds the point (x, y), m from the map's corner (null: off the map). */
  private byteAt(x: number, y: number): number | null {
    const sx = Math.floor(x / this.cellM), sy = Math.floor(y / this.cellM);
    if (sx < 0 || sy < 0 || sx >= this.w || sy >= this.h) return null;
    const key = sy * this.w + sx;
    let g = this.squares.get(key);
    if (!g) { g = this.grounds.of(sx, sy); this.squares.set(key, g); }
    const i = Math.min(GRID - 1, Math.floor((x - sx * this.cellM) / this.cell)), j = Math.min(GRID - 1, Math.floor((y - sy * this.cellM) / this.cell));
    const b = g.cells[j * GRID + i];
    return b === GROUND_NONE && this.coarse?.[key] ? 1 : b;
  }

  depthAt(x: number, y: number): number { return (this.byteAt(x, y) ?? 0) & 1 ? WET_DEPTH_M : 0; }
  canopyAt(_x: number, _y: number): number { return 0; }
  wall(_b: Body, x: number, y: number): boolean { const b = this.byteAt(x, y); return b === null || (b & 1) === 1; }
  speedShare(_b: Body, x: number, y: number): number { return 1 - (1 - STEEP_KEEP) * (((this.byteAt(x, y) ?? 0) >> 1) & 7) / STEEP_STEPS; }

  /** Whether the straight way from `a` to `b` has no wall on it. */
  clear(body: Body, a: V2, b: V2): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SIGHT_STEP * this.cell)));
    for (let i = 0; i <= n; i++) if (this.wall(body, a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false;
    return true;
  }

  path(body: Body, from: V2, to: V2, _budgetMs: number): V2[] | null {
    if (this.wall(body, ...from) || this.wall(body, ...to)) return null;
    if (this.clear(body, from, to)) return [from, to];
    const c = this.cell, at = (p: V2) => [Math.floor(p[0] / c), Math.floor(p[1] / c)];
    const [a, b] = [at(from), at(to)], lo = [Math.min(a[0], b[0]) - BOX_CELLS, Math.min(a[1], b[1]) - BOX_CELLS], span = [Math.abs(a[0] - b[0]) + 2 * BOX_CELLS + 1, Math.abs(a[1] - b[1]) + 2 * BOX_CELLS + 1];
    const id = (x: number, y: number) => (y - lo[1]) * span[0] + x - lo[0], centre = (x: number, y: number): V2 => [(x + 0.5) * c, (y + 0.5) * c];
    const cost = new Map<number, number>([[id(a[0], a[1]), 0]]), came = new Map<number, number>(), open = new Heap();
    open.push({ f: 0, x: a[0], y: a[1] });
    const octile = (x: number, y: number) => { const dx = Math.abs(x - b[0]), dy = Math.abs(y - b[1]); return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy); };
    let nodes = 0, found = false;
    while (open.size && nodes++ < NODES_MOST) {
      const cur = open.pop()!;
      if (cur.x === b[0] && cur.y === b[1]) { found = true; break; }
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cur.x + dx, y = cur.y + dy;
          if ((dx === 0 && dy === 0) || x < lo[0] || y < lo[1] || x >= lo[0] + span[0] || y >= lo[1] + span[1] || this.wall(body, ...centre(x, y))) continue;
          const g = cost.get(id(cur.x, cur.y))! + STEP_COST[dx !== 0 && dy !== 0 ? 1 : 0];
          if (g >= (cost.get(id(x, y)) ?? Infinity)) continue;
          cost.set(id(x, y), g); came.set(id(x, y), id(cur.x, cur.y));
          open.push({ f: g + octile(x, y), x, y });
        }
      }
    }
    if (!found) return null;
    const cells: V2[] = [];
    for (let k = id(b[0], b[1]); k !== id(a[0], a[1]); k = came.get(k)!) cells.push(centre(lo[0] + (k % span[0]), lo[1] + Math.floor(k / span[0])));
    cells.reverse();
    return this.pulled(body, [from, ...cells, to]);
  }

  /** The points of a way pulled straight: from each, the farthest the eye sees across, in turn. */
  private pulled(body: Body, way: V2[]): V2[] {
    const out = [way[0]];
    for (let i = 0; i < way.length - 1;) {
      let j = way.length - 1;
      while (j > i + 1 && !this.clear(body, way[i], way[j])) j--;
      out.push(way[j]);
      i = j;
    }
    return out;
  }
}

/** A node of the search: its cost so far plus the way it is thought to have left, and its cell. */
interface Node { f: number; x: number; y: number }
/** A binary heap of nodes, the least `f` first. */
class Heap {
  private items: Node[] = [];
  get size(): number { return this.items.length; }
  push(n: Node): void {
    const a = this.items;
    a.push(n);
    for (let i = a.length - 1; i > 0;) {
      const up = (i - 1) >> 1;
      if (a[up].f <= a[i].f) break;
      [a[up], a[i]] = [a[i], a[up]];
      i = up;
    }
  }
  pop(): Node | undefined {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length && last) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1, m = r < a.length && a[r].f < a[l].f ? r : l;
        if (l >= a.length || a[i].f <= a[m].f) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/** A map with no ground known: no wall anywhere (a tape's map, a world whose tiles are not made yet). */
export const OPEN_NAV: Nav = {
  version: 0,
  depthAt: () => 0,
  canopyAt: () => 0,
  wall: () => false,
  speedShare: () => 1,
  path: (_b, from, to) => [from, to],
};

/** The navigation over the grounds `grounds` of a map of `w` x `h` squares of `cellM` m, one for each (every layer that walks animals
 * reads the same). */
const navsKept = new WeakMap<HerdGrounds, GridNav>();
export function navOf(grounds: HerdGrounds, w: number, h: number, cellM: number): GridNav {
  return navsKept.get(grounds) ?? navsKept.set(grounds, new GridNav(grounds, w, h, cellM)).get(grounds)!;
}
