// A way over the land: from one place of the map to another, kilometres apart, the way of least work a walking body takes over the
// ground the page holds of the whole map (ground.ts `coarseAt`: the coarsest tiles, kept always). The map is read as nodes of
// `ROUTE_NODES` to a square's side; a node under standing liquid is a wall, a step between two nodes costs its length by the work of its
// slope (walk-nav-law.ts `climbRatio`) and by how rough each node is (a seeded field of patches some nodes wide, so a way over even ground
// winds between them and is not ruled). The search is the walk's own (walk-search.ts `BestFirst`) with the straight distance as its guide,
// over a box about the two places; of the nodes of the way one in `ROUTE_THIN` is kept (and every node beside a wall), and these are
// rounded by corner cutting (`round`), so no way follows the lattice. A node is read once and kept until the ground
// changes (`reset`); a search makes no object but its answer. Pure: the same ground and places give the same way.
import { climbRatio } from './walk/walk-nav-law';
import { BestFirst, SEARCH_STEPS, SearchBuffers } from './walk/walk-search';
import { unit } from './walk/walk-seed';
import type { V2 } from './walk/walk-types';

/** The nodes to a square's side. */
export const ROUTE_NODES = 8;
/** A search's box reaches this share of the straight distance past the two places, and no less than `ROUTE_BOX_LEAST` nodes. */
const ROUTE_BOX_SHARE = 1, ROUTE_BOX_LEAST = 16;
/** The most nodes a search opens (a way that needs more is not found: its places lie on lands the sea parts). */
const ROUTE_OPENS_MOST = 40000;
/** A node's work is its length by 1 to 1 + `ROUTE_ROUGH` (the ground is never even: stones, wet patches, thickets): a field of patches
 * `ROUTE_PATCH_NODES` nodes wide, eased between them. */
const ROUTE_ROUGH = 3, ROUTE_PATCH_NODES = 5;
/** Of the nodes of a way one in this many is a point of its line (and every node beside a wall, so the line keeps off the liquid). */
const ROUTE_THIN = 3;
/** The stream of a node's roughness (walk-seed.ts `unit`). */
const ROUTE_ROUGH_STREAM = 83;
/** Standing liquid deeper than this is a wall, m (a body of any kind wades less: walk-nav.ts reads each body's own height near). */
const ROUTE_WADE_M = 0.3;
/** A place under liquid is moved to the nearest dry node within this many nodes (a herd's point at a shore). */
const ROUTE_DRY_REACH = 3;
/** The rounds of corner cutting a way gets, and the share of each segment a cut takes from each end (Chaikin 1974). */
export const WAY_ROUNDS = 2, WAY_CUT = 0.25;
/** What a node is, once read: dry ground, or a wall. */
const NODE_UNREAD = 0, NODE_DRY = 1, NODE_WALL = 2;

/** What the ways read of the map: its squares across and down, a square's side, m, and the ground at a point (m from the map's corner):
 * its height and the liquid standing over it, m; null where it is not read yet. */
export interface RouteGround { w: number; h: number; cellM: number; at(x: number, y: number): { h: number; liquid: number } | null }

/** The points `p` cut at their corners `rounds` times: each segment gives the points a `WAY_CUT` of the way in from each end, the ends of the whole line stay. */
export function round(p: V2[], rounds = WAY_ROUNDS): V2[] {
  let pts = p;
  for (let r = 0; r < rounds && pts.length > 2; r++) {
    const out: V2[] = [pts[0]], last = pts.length - 2;
    for (let i = 0; i <= last; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      if (i > 0) out.push([a[0] + WAY_CUT * (b[0] - a[0]), a[1] + WAY_CUT * (b[1] - a[1])]);
      if (i < last) out.push([b[0] - WAY_CUT * (b[0] - a[0]), b[1] - WAY_CUT * (b[1] - a[1])]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

/** The roughness field at (x, y) patches, 0 to 1: a seeded draw at each whole place, eased between the four about a point. */
function patches(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number): number => unit(ix + i, iy + j, ROUTE_ROUGH_STREAM);
  return (at(0, 0) * (1 - ux) + at(1, 0) * ux) * (1 - uy) + (at(0, 1) * (1 - ux) + at(1, 1) * ux) * uy;
}

/** The search of one way: over the box of nodes (`x0`, `y0`, `bw` x `bh`) of the router's lattice, from node `start` to node `goal` of the box. */
class RouteSearch extends BestFirst {
  constructor(buf: SearchBuffers, private r: WayRouter, private x0: number, private y0: number, private bw: number, bh: number, start: number, private goal: number) {
    super(buf, bw * bh);
    this.bh = bh;
    this.open(start);
  }
  private readonly bh: number;

  protected guide(n: number): number {
    return Math.hypot((n % this.bw) - (this.goal % this.bw), Math.floor(n / this.bw) - Math.floor(this.goal / this.bw)) * this.r.node;
  }

  protected reached(n: number): boolean { return n === this.goal; }

  /** The edges out of node `n` (eight neighbours, no corner cut through a wall): to each, the work of the way between the nodes' middles. */
  protected expand(n: number): void {
    const r = this.r, nx = n % this.bw, ny = Math.floor(n / this.bw), here = r.nodeAt(this.x0 + nx, this.y0 + ny);
    for (const [dx, dy] of SEARCH_STEPS) {
      const mx = nx + dx, my = ny + dy;
      if (mx < 0 || my < 0 || mx >= this.bw || my >= this.bh) continue;
      const there = r.nodeAt(this.x0 + mx, this.y0 + my);
      if (r.kind[there] !== NODE_DRY || (dx !== 0 && dy !== 0 && (r.kind[r.nodeAt(this.x0 + mx, this.y0 + ny)] !== NODE_DRY || r.kind[r.nodeAt(this.x0 + nx, this.y0 + my)] !== NODE_DRY))) continue;
      const run = Math.hypot(dx, dy) * r.node;
      this.relax(n, my * this.bw + mx, run * climbRatio((r.height[there] - r.height[here]) / run) * 0.5 * (r.rough[here] + r.rough[there]));
    }
  }
}

/** The ways over one map's ground. */
export class WayRouter {
  /** A node's side, m, and the nodes across and down. */
  readonly node: number;
  readonly across: number;
  readonly down: number;
  /** Of each node, once read (`nodeAt`): what it is, its height, m, and how rough it is (1 to 1 + `ROUTE_ROUGH`). */
  readonly kind: Uint8Array;
  readonly height: Float32Array;
  readonly rough: Float32Array;
  private readonly buf = new SearchBuffers();

  constructor(private ground: RouteGround) {
    this.node = ground.cellM / ROUTE_NODES; this.across = ground.w * ROUTE_NODES; this.down = ground.h * ROUTE_NODES;
    this.kind = new Uint8Array(this.across * this.down); this.height = new Float32Array(this.across * this.down); this.rough = new Float32Array(this.across * this.down);
  }

  /** The ground changed: every node is read again when a way next reads it. */
  reset(): void { this.kind.fill(NODE_UNREAD); }

  /** The node (x, y) of the lattice, read from the ground where it is not yet (a node whose ground is not read stays unread, and is no way's). */
  nodeAt(x: number, y: number): number {
    const n = y * this.across + x;
    if (this.kind[n] !== NODE_UNREAD) return n;
    const g = this.ground.at((x + 0.5) * this.node, (y + 0.5) * this.node);
    if (!g) return n;
    this.kind[n] = g.liquid > ROUTE_WADE_M ? NODE_WALL : NODE_DRY;
    this.height[n] = g.h;
    this.rough[n] = 1 + ROUTE_ROUGH * patches(x / ROUTE_PATCH_NODES, y / ROUTE_PATCH_NODES);
    return n;
  }

  /** Whether node (x, y) lies beside a wall (or the lattice's edge). */
  private byWall(x: number, y: number): boolean {
    for (const [dx, dy] of SEARCH_STEPS) {
      const mx = x + dx, my = y + dy;
      if (mx < 0 || my < 0 || mx >= this.across || my >= this.down || this.kind[this.nodeAt(mx, my)] !== NODE_DRY) return true;
    }
    return false;
  }

  /** The dry node nearest (x, y) (lattice) within `ROUTE_DRY_REACH` nodes, as [x, y]; none: null. */
  private dryNear(x: number, y: number): [number, number] | null {
    let best: [number, number] | null = null, near = Infinity;
    for (let j = Math.max(y - ROUTE_DRY_REACH, 0); j <= Math.min(y + ROUTE_DRY_REACH, this.down - 1); j++) {
      for (let i = Math.max(x - ROUTE_DRY_REACH, 0); i <= Math.min(x + ROUTE_DRY_REACH, this.across - 1); i++) {
        const d = Math.hypot(i - x, j - y);
        if (d < near && this.kind[this.nodeAt(i, j)] === NODE_DRY) { near = d; best = [i, j]; }
      }
    }
    return best;
  }

  /** The way from `a` to `b` (m from the map's corner): the two places and the rounded middles of the nodes between them; null where the
   * ground is not read, a place has no dry ground near it, or no way joins them over dry ground. */
  route(a: V2, b: V2): V2[] | null {
    const lattice = (v: number, most: number): number => Math.min(Math.max(Math.floor(v / this.node), 0), most - 1);
    const from = this.dryNear(lattice(a[0], this.across), lattice(a[1], this.down)), to = this.dryNear(lattice(b[0], this.across), lattice(b[1], this.down));
    if (!from || !to) return null;
    const reach = Math.max(Math.ceil(ROUTE_BOX_SHARE * Math.hypot(to[0] - from[0], to[1] - from[1])), ROUTE_BOX_LEAST);
    const x0 = Math.max(Math.min(from[0], to[0]) - reach, 0), y0 = Math.max(Math.min(from[1], to[1]) - reach, 0);
    const bw = Math.min(Math.max(from[0], to[0]) + reach, this.across - 1) - x0 + 1, bh = Math.min(Math.max(from[1], to[1]) + reach, this.down - 1) - y0 + 1;
    const goal = (to[1] - y0) * bw + (to[0] - x0), search = new RouteSearch(this.buf, this, x0, y0, bw, bh, (from[1] - y0) * bw + (from[0] - x0), goal);
    if (search.search(ROUTE_OPENS_MOST) !== goal) return null;
    const way: V2[] = [b];
    for (let n = search.backOf(goal), k = 1; n >= 0 && search.backOf(n) >= 0; n = search.backOf(n), k++) {
      const x = x0 + (n % bw), y = y0 + Math.floor(n / bw);
      if (k % ROUTE_THIN === 0 || this.byWall(x, y)) way.push([(x + 0.5) * this.node, (y + 0.5) * this.node]);
    }
    way.push(a);
    return round(way.reverse());
  }
}
