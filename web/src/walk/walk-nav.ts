// The ground the animals walk on (`Nav`, walk-types.ts), read from the page's own ground, for one body at a time. The
// ground comes in tiles of one fixed depth (ground.ts `navTile`: 8 m texels for a 2 km square), whatever the view is drawn
// at, so a body's way never depends on where the page looks. Of each texel the walk knows its height, the pond it lies in,
// and the channel whose line is nearest (its sample and its distance to the line); from the frame's numbers (the ponds'
// levels, each sample's discharge, the flood's depth) it works out the liquid over the texel: a pond's depth, a flood's, or
// a river's by the channel law the map draws it by (land.ts `channelAt`). What a body does with it follows from the body's
// own numbers (`Body`): liquid deeper than it stands is a wall (it floats: laws.md 3b "A flood"); shallower is waded at a
// share of its speed; a current whose push on its legs beats the footing is a wall; a channel narrower than a stride is
// stepped over; ground steeper than a hoof holds is a wall, and a climb costs the work of lifting the body.
import type { Body, Flow, GroundBox, Nav, Spread, V2, Wear } from './walk-types';
import type { NavWorld } from './walk-nav-world';
import { liquidShare, climbRatio, DRY, G, CLIMB_EFFICIENCY, AEROBIC_SCOPE, BRUSH_FACTOR, beatenShare, type Liquid, type River, type Node, type Grid, type Texel } from './walk-nav-law';
import { Arena, GridSearch, type SearchOf } from './walk-search';
import { type NavLie } from '../ground';
import { channelAt, THREAD_DEEP } from '../land';

/** A search over the walk's texels for the trails' spread reads each node as this many texels a side (a wall if any is). */
const SPREAD_TEXELS = 2;
/** The slope (rise over run, read over two texels) past which ground is a cliff and a wall, up or down: 1, 45 degrees. A
 * slope below it is a cost only (`climbRatio`): plant-eaters walk 30 to 40 degrees as a matter of course. One limit for
 * every body (no source read for a limit by size; from memory, goats and ibex go steeper). */
const HOLD_SLOPE = 1;
/** Of the nodes the way's search may open each ms of the budget it is given: the search stops by its count, so a way
 * does not depend on the clock. Measured on the fast profile page (look/nav.mjs). */
const OPENS_PER_MS = 400;
/** The search's box reaches this share of the way's length, and no less than `BOX_LEAST_M`, past the two points. */
const BOX_SHARE = 0.5, BOX_LEAST_M = 150;
/** A search's box is widened to whole blocks of this many m (so the searches of one neighbourhood read the same box, whose nodes are kept), and
 * the nodes kept are of at most this many bodies' kinds and boxes each. */
const BOX_SNAP_M = 128, MEMO_KINDS_MOST = 16, MEMO_BOXES_MOST = 24;
/** The most tiles a search's box may take (the walk keeps `NAV_TILES` in ground.ts, a few more than this). */
const BOX_TILES_MOST = 9;

/** A pond's level that moved by less than this since the levels last read is not a change of the ground, m (ground.ts
 * `STAND_STEP_M`: the shore is drawn where it was). */
const POND_STEP_M = 0.25;

export class WalkNav implements Nav {
  private seen = -1;
  private bump = 0;
  private levels: Float32Array | null = null;
  private rivers = new Map<number, River | null>();
  private means = new WeakMap<NavLie, Float32Array>();
  /** The tile last read, so a run of reads in one tile looks nothing up. */
  private last: NavLie | null = null;
  /** Whether a read since `path` began found a tile not made yet (it is asked for). */
  private missing = false;
  /** Whether a read of a tile not made yet asks for it (`onKept`). */
  private asking = true;
  /** The nodes a search read, by the numbers of the body the ground asks of (`groundKind`) and the box, kept while the ground is the same (`nodesOf`). */
  private memo = new Map<string, { bump: number; boxes: Map<string, (Texel | undefined)[]> }>();
  /** The arrays the ways' searches take their cells' numbers in (a way is found before `path` returns, so one set serves them all). */
  private arena = new Arena();

  constructor(private world: NavWorld) {}

  get squares(): [number, number] { return this.world.squares; }

  get version(): number {
    const stamp = this.world.stamp(), levels = this.world.pondLevels();
    if (stamp !== this.seen || (levels !== this.levels && this.levelsMoved(levels))) {
      this.seen = stamp;
      this.bump++;
      this.rivers.clear();
      this.last = null;
    }
    this.levels = levels;
    return this.bump;
  }

  /** Whether any pond's level moved by `POND_STEP_M` or came or went since the levels last read. */
  private levelsMoved(levels: Float32Array): boolean {
    const was = this.levels;
    return !was || was.length !== levels.length || levels.some((l, p) => Number.isNaN(l) !== Number.isNaN(was[p]) || Math.abs(l - was[p]) > POND_STEP_M);
  }

  canopyAt(x: number, y: number): number { return this.world.canopy(x, y); }

  /** The work of a metre through the texel over a metre on open, level, dry, bare ground, for body `b`, without the climb (which
   * depends on the way's direction, `climbRatio`): the ONE place a way's cost per texel is made. The wading's share of speed
   * kept; the undergrowth it pushes through (`BRUSH_FACTOR` of the share of the ground it closes), less as the passes over
   * the texel wear it away (`CLEARED_PASSES`): a walked line is easier to walk, so ways draw together (the active walker rule:
   * Helbing, Keltsch and Molnar 1997). */
  private texelCost(_b: Body, t: Texel): number {
    return (1 + (BRUSH_FACTOR - 1) * t.under * (1 - beatenShare(t.wear))) / t.share;
  }

  /** The depth of the liquid over the point, m: a pond's, a flood's or a river's (0 on dry ground, and where the walk's
   * tile is not made yet). */
  known(x: number, y: number): boolean { return this.texelOf(x, y) !== null; }

  onKept<T>(f: () => T): T {
    const was = this.asking;
    this.asking = false;
    try { return f(); } finally { this.asking = was; }
  }

  depthAt(x: number, y: number): number { return this.liquidAt(x, y).depth; }

  wall(b: Body, x: number, y: number): boolean { return this.nodeAt(b, x, y).share <= 0; }

  speedShare(b: Body, x: number, y: number, heading?: number): number {
    const n = this.nodeAt(b, x, y);
    return n.share * this.climbShare(b, x, y, heading);
  }

  /** A way of straight legs from `from` to `to` around the walls (`wall`): the straight line where it is clear, else the
   * cheapest way over the texels (by the work of walking it: `climbRatio`, and the wading's share of speed), searched in a
   * box about the two points, within the nodes `budgetMs` allows (`OPENS_PER_MS`), and its texels cut into straight legs.
   * Null where `to` is a wall, no way is found, the budget is out, or a tile of the ground is not made yet (it is asked
   * for: the walk asks again). */
  path(b: Body, from: V2, to: V2, budgetMs: number): V2[] | null {
    void this.version; // (the frame's numbers it reads are the latest's)
    this.missing = false;
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (this.wall(b, to[0], to[1]) || this.missing) return null;
    if (this.clear(b, from, to)) return this.missing ? null : [from, to];
    if (this.missing) return null;
    return this.search(b, from, to, Math.floor(budgetMs * OPENS_PER_MS), dist);
  }

  // ---- the liquid -------------------------------------------------------------------------------------------------

  /** The walk's tile that holds the point (a point outside the map holds none), and the texel in it. */
  private texelOf(x: number, y: number): { lie: NavLie; i: number; j: number } | null {
    const { cellM } = this.world;
    if (!this.inMap(x, y)) return null;
    const cx = Math.floor(x / cellM), cy = Math.floor(y / cellM);
    let lie = this.last;
    if (!lie || lie.x !== cx || lie.y !== cy) lie = this.last = this.world.tile(cx, cy, this.asking);
    if (!lie) { this.missing = true; return null; }
    const side = this.world.tileSide;
    return { lie, i: Math.min(Math.floor((x - cx * cellM) / lie.texel), side - 1), j: Math.min(Math.floor((y - cy * cellM) / lie.texel), side - 1) };
  }

  private inMap(x: number, y: number): boolean {
    const { cellM, squares: [w, h] } = this.world;
    return x >= 0 && y >= 0 && x < w * cellM && y < h * cellM;
  }

  /** The liquid over the point (`DRY` where there is none). */
  private liquidAt(x: number, y: number): Liquid {
    const t = this.texelOf(x, y);
    return t ? this.liquidOf(t.lie, t.i, t.j, x, y) : DRY;
  }

  /** The liquid over the texel (`i`, `j`) of `lie`: the deepest of its pond's, the flood's over its sample and its river's. */
  private liquidOf(lie: NavLie, i: number, j: number, x: number, y: number): Liquid {
    const w = this.world, o = j * w.tileSide + i, h = lie.h[o];
    const pond = lie.pond[o], level = pond >= 0 ? w.pondLevels()[pond] : NaN;
    if (level > h) return { depth: level - h, speed: 0, width: Infinity };
    const at = this.sampleOf(x, y), stands = w.floodAt(at), river = this.riverAt(lie, o, i, j);
    const flood = stands > 0 && h <= this.meanOf(lie, at) + stands ? stands : 0;
    if (river && river.depth >= flood) return { depth: river.depth, speed: river.speed, width: river.width };
    return flood > 0 ? { depth: flood, speed: 0, width: Infinity } : DRY;
  }

  /** The terrain's sample that holds the point (x, y). */
  private sampleOf(x: number, y: number): number {
    const { sampleM, across } = this.world;
    return Math.floor(y / sampleM) * across + Math.floor(x / sampleM);
  }

  /** The mean height of the texels of terrain sample `k` (of the tile `lie`: its sample lies in one square), m: the ground a
   * flood's depth is stood over. */
  private meanOf(lie: NavLie, k: number): number {
    const w = this.world, per = w.cellM / w.sampleM;
    let means = this.means.get(lie);
    if (!means) {
      const texels = w.sampleM / lie.texel, side = w.tileSide;
      means = new Float32Array(per * per);
      for (let sy = 0; sy < per; sy++) for (let sx = 0; sx < per; sx++) {
        let sum = 0, n = 0;
        for (let j = Math.floor(sy * texels); j < Math.floor((sy + 1) * texels); j++) for (let i = Math.floor(sx * texels); i < Math.floor((sx + 1) * texels); i++) { sum += lie.h[j * side + i]; n++; }
        means[sy * per + sx] = n ? sum / n : 0;
      }
      this.means.set(lie, means);
    }
    const sx = (k % w.across) - lie.x * per, sy = Math.floor(k / w.across) - lie.y * per;
    return means[sy * per + sx];
  }

  /** The river whose line is nearest the texel and whose water reaches it, with its depth over the texel (a parabola across
   * the water, `THREAD_DEEP` times the mean depth in its thread) and its current: null where no channel's water does. The
   * texel's footprint counts: the water is taken as far from the line as the texel's centre less half a texel, so a channel
   * narrower than a texel still shows in the one it runs through. */
  private riverAt(lie: NavLie, o: number, i: number, j: number): River | null {
    const w = this.world, code = lie.code[o];
    if (code === 0) return null;
    const most = w.stepMost, wide = 2 * most + 1, side = w.tileSide, per = lie.texel / w.sampleM;
    const own = (t: number) => Math.floor((t + 0.5) * per);
    const k = own(lie.x * side + i) + ((code - 1) % wide) - most + (own(lie.y * side + j) + Math.floor((code - 1) / wide) - most) * w.across;
    let r = this.rivers.get(k);
    if (r === undefined) {
      const q = w.flowAt(k), c = channelAt(w.laws, q);
      r = q > 0 ? { width: c.width, depth: c.depth, speed: q / (c.width * c.depth) } : null;
      this.rivers.set(k, r);
    }
    if (!r) return null;
    const half = r.width / 2, away = Math.max(Math.abs(lie.sd[o]) - Math.max(lie.texel / 2 - half, 0), 0);
    if (away >= half) return null;
    return { width: r.width, depth: THREAD_DEEP * r.depth * (1 - (away / half) ** 2), speed: r.speed };
  }

  // ---- what the liquid does to a body -----------------------------------------------------------------------------

  private nodeAt(b: Body, x: number, y: number): Node {
    const t = this.texelOf(x, y);
    // (Off the map is a wall; ground whose tile is not made yet is level and dry, and `missing` says so.)
    if (!t) return { h: 0, share: this.inMap(x, y) ? 1 : 0 };
    const share = liquidShare(b, this.liquidOf(t.lie, t.i, t.j, x, y));
    return { h: t.lie.h[t.j * this.world.tileSide + t.i], share: share > 0 && this.slopeAt(x, y) > HOLD_SLOPE ? 0 : share };
  }

  /** The height of the ground at the point, m (0 where no tile is made). */
  private heightAt(x: number, y: number): number {
    const t = this.texelOf(x, y);
    return t ? t.lie.h[t.j * this.world.tileSide + t.i] : 0;
  }

  /** The ground's gradient at the point (rise over run, east and south), from the heights a texel away on each side. */
  private gradientAt(x: number, y: number): V2 {
    const e = this.world.texelM;
    return [(this.heightAt(x + e, y) - this.heightAt(x - e, y)) / (2 * e), (this.heightAt(x, y + e) - this.heightAt(x, y - e)) / (2 * e)];
  }

  /** The ground's slope at the point (rise over run, whichever way). */
  private slopeAt(x: number, y: number): number { return Math.hypot(...this.gradientAt(x, y)); }

  /** The share of its walking speed the body keeps going up this slope (along `heading`, radians; none: straight up): it
   * keeps it while lifting its weight at that speed takes no more power than it can spare, then the speed at which
   * it does: η × spare / (m g slope). Its spare power is `AEROBIC_SCOPE` times its rest less the power of its walk on the
   * level (`perMJ` × `walkMs`). Downhill it keeps its speed (down to the cliff, which is a wall). */
  private climbShare(b: Body, x: number, y: number, heading?: number): number {
    const g = this.gradientAt(x, y), up = heading === undefined ? Math.hypot(g[0], g[1]) : Math.max(g[0] * Math.cos(heading) + g[1] * Math.sin(heading), 0);
    if (up <= 0) return 1;
    const spare = Math.max(AEROBIC_SCOPE * b.restW - b.perMJ * b.walkMs, 0);
    return Math.min((CLIMB_EFFICIENCY * spare) / (b.kg * G * up * b.walkMs), 1);
  }

  // ---- ways -------------------------------------------------------------------------------------------------------

  /** Whether the straight line from `a` to `c` crosses no wall: every texel it passes through is looked at (a walk over
   * the texels' grid, Amanatides and Woo 1987), since a wall is a whole texel's. */
  private clear(b: Body, a: V2, c: V2): boolean {
    const e = this.world.texelM, dx = c[0] - a[0], dy = c[1] - a[1];
    let gx = Math.floor(a[0] / e), gy = Math.floor(a[1] / e);
    const ex = Math.floor(c[0] / e), ey = Math.floor(c[1] / e), sx = Math.sign(dx), sy = Math.sign(dy);
    const stepX = dx === 0 ? Infinity : e / Math.abs(dx), stepY = dy === 0 ? Infinity : e / Math.abs(dy);
    let nextX = dx === 0 ? Infinity : ((sx > 0 ? gx + 1 : gx) * e - a[0]) / dx, nextY = dy === 0 ? Infinity : ((sy > 0 ? gy + 1 : gy) * e - a[1]) / dy;
    while (gx !== ex || gy !== ey) {
      if (nextX < nextY) { gx += sx; nextX += stepX; } else { gy += sy; nextY += stepY; }
      if (this.wall(b, (gx + 0.5) * e, (gy + 0.5) * e)) return false;
    }
    return true;
  }

  /** The texels of a box about the two points, as the search reads them: whole tiles the walk has made, or null (a tile not made
   * yet is asked for, `missing`; a box that holds more than `BOX_TILES_MOST` is too wide to search). Its nodes are `k` texels a
   * side, from texel (`x0`, `y0`), `bw` across and `bh` down. */
  private gridOf(b: Body, box: GroundBox, k: number, wear: Wear | null, arena: Arena): Grid | null {
    const w = this.world, texel = w.texelM, node = k * texel, per = w.cellM / texel;
    const lastTexel = (m: number) => Math.floor(m / texel) - 1;
    const x0 = Math.min(Math.max(Math.floor(box[0] / node), 0), Math.floor(lastTexel(w.squares[0] * w.cellM) / k)), x1 = Math.min(Math.max(Math.floor(box[2] / node), 0), Math.floor(lastTexel(w.squares[0] * w.cellM) / k));
    const y0 = Math.min(Math.max(Math.floor(box[1] / node), 0), Math.floor(lastTexel(w.squares[1] * w.cellM) / k)), y1 = Math.min(Math.max(Math.floor(box[3] / node), 0), Math.floor(lastTexel(w.squares[1] * w.cellM) / k));
    const tx0 = Math.floor((x0 * k) / per), tx1 = Math.floor(((x1 + 1) * k - 1) / per), ty0 = Math.floor((y0 * k) / per), ty1 = Math.floor(((y1 + 1) * k - 1) / per);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > BOX_TILES_MOST) return null;
    for (let cy = ty0; cy <= ty1; cy++) for (let cx = tx0; cx <= tx1; cx++) if (!w.tile(cx, cy)) this.missing = true;
    if (this.missing) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, size = bw * bh, base = this.nodesOf(b, `${x0},${y0},${bw},${bh},${k}`, size);
    arena.begin(size);
    const { weight, weighed, gen } = arena;
    const centre = (n: number): V2 => [(x0 + (n % bw) + 0.5) * node, (y0 + Math.floor(n / bw) + 0.5) * node];
    const read = (n: number): Texel => {
      let t = base[n];
      if (!t) {
        const p = centre(n), at = (dx: number, dy: number) => this.nodeAt(b, p[0] + dx * texel, p[1] + dy * texel);
        let share = 1, h = 0;
        for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const m = at(i + 0.5 - k / 2, j + 0.5 - k / 2); share = Math.min(share, m.share); h += m.h / (k * k); }
        t = base[n] = { h, share, canopy: w.canopy(p[0], p[1]), under: w.undergrowth(p[0], p[1]), wear: 0 };
      }
      return t;
    };
    const at = (p: V2) => (Math.min(Math.max(Math.floor(p[1] / node), y0), y1) - y0) * bw + Math.min(Math.max(Math.floor(p[0] / node), x0), x1) - x0;
    const nodeCost = (n: number): number => {
      if (weighed[n] !== gen) { const t = read(n), p = centre(n); weight[n] = this.texelCost(b, { ...t, wear: wear ? wear.at(p[0], p[1]) : 0 }); weighed[n] = gen; }
      return weight[n];
    };
    return { x0, y0, bw, bh, size, node, centre, read, at, nodeCost };
  }

  /** The nodes read of `b` over the box `key` (kept for the bodies of its kind while the ground is as it was: its nodes never change with the
   * wear, which is read apart). The oldest are let go past `MEMO_KINDS_MOST` kinds and `MEMO_BOXES_MOST` boxes. */
  private nodesOf(b: Body, key: string, size: number): (Texel | undefined)[] {
    const kind = `${b.kg},${b.lengthM},${b.standM}`;
    let kept = this.memo.get(kind);
    if (!kept || kept.bump !== this.bump) {
      if (!kept && this.memo.size >= MEMO_KINDS_MOST) this.memo.delete(this.memo.keys().next().value!);
      this.memo.set(kind, (kept = { bump: this.bump, boxes: new Map() }));
    }
    let nodes = kept.boxes.get(key);
    if (!nodes) {
      if (kept.boxes.size >= MEMO_BOXES_MOST) kept.boxes.delete(kept.boxes.keys().next().value!);
      kept.boxes.set(key, (nodes = new Array(size)));
    }
    return nodes;
  }

  /** The edges out of node `n` of grid `g` (eight neighbours, no corner cut through a wall): to each, the work of the way
   * between the nodes' middles (`climbRatio` and `texelCost`), and the walls left out. */
  private edgesOf(g: Grid, guide: (n: number) => number): SearchOf {
    return {
      size: g.size, guide,
      expand: (n, relax) => {
        const nx = n % g.bw, ny = Math.floor(n / g.bw), here = g.read(n);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const mx = nx + dx, my = ny + dy, m = my * g.bw + mx;
          if ((dx === 0 && dy === 0) || mx < 0 || my < 0 || mx >= g.bw || my >= g.bh) continue;
          const there = g.read(m);
          if (there.share <= 0 || (dx !== 0 && dy !== 0 && (g.read(ny * g.bw + mx).share <= 0 || g.read(my * g.bw + nx).share <= 0))) continue;
          const run = Math.hypot(dx, dy) * g.node, slope = (there.h - here.h) / run;
          relax(m, run * climbRatio(slope) * 0.5 * (g.nodeCost(n) + g.nodeCost(m)));
        }
      },
    };
  }

  /** The cheapest way over the texels of a box about the two points (A*), as legs. */
  private search(b: Body, from: V2, to: V2, opens: number, dist: number): V2[] | null {
    const margin = Math.max(BOX_SHARE * dist, BOX_LEAST_M), down = (v: number) => Math.floor(v / BOX_SNAP_M) * BOX_SNAP_M, up = (v: number) => Math.ceil(v / BOX_SNAP_M) * BOX_SNAP_M;
    const g = this.gridOf(b, [down(Math.min(from[0], to[0]) - margin), down(Math.min(from[1], to[1]) - margin), up(Math.max(from[0], to[0]) + margin), up(Math.max(from[1], to[1]) + margin)], 1, null, this.arena);
    if (!g) return null;
    const target = g.centre(g.at(to)), start = g.at(from), goal = g.at(to);
    const found = new GridSearch(this.edgesOf(g, n => { const p = g.centre(n); return Math.hypot(p[0] - target[0], p[1] - target[1]); }), start, this.arena);
    if (found.run(opens, n => n === goal) !== goal || this.missing) return null;
    return this.legs(b, from, to, found, goal, g.centre);
  }

  /** A search outward from `goal` over the ground of `box` for the trails (walk-trails.ts): the cheapest way from every node to the
   * goal, with `wear` (passes a year) lowering the cost of the ground it lies on (`texelCost`). Null where the goal is a wall or a
   * tile of the ground is not made yet (it is asked for). */
  spread(b: Body, goal: V2, box: GroundBox, wear: Wear | null): Spread | null {
    void this.version;
    this.missing = false;
    if (this.wall(b, goal[0], goal[1]) || this.missing) return null;
    const arena = new Arena(), g = this.gridOf(b, box, SPREAD_TEXELS, wear, arena);
    if (!g) return null;
    const found = new GridSearch(this.edgesOf(g, () => 0), g.at(goal), arena);
    return {
      run: opens => found.run(opens, () => false) !== -2,
      flows: mass => {
        // The nodes from the farthest in: each passes on what it holds, and what came to it, to the node before it on its way.
        const held = new Float64Array(g.size), out: Flow[] = [], reached: number[] = [];
        for (let n = 0; n < g.size; n++) if (found.opened(n)) { const p = g.centre(n); held[n] = mass(p[0], p[1]); reached.push(n); }
        reached.sort((m, n) => found.costOf(n) - found.costOf(m) || n - m);
        for (const n of reached) {
          const next = found.backOf(n);
          if (next < 0 || held[n] <= 0) continue;
          held[next] += held[n];
          out.push({ from: g.centre(n), to: g.centre(next), flow: held[n] });
        }
        return out;
      },
    };
  }

  /** The way found, from the goal back through `back`, cut into the fewest straight legs that cross no wall: from a point
   * the farthest later point it can walk straight to (so a leg is never longer than one the body can walk). */
  private legs(b: Body, from: V2, to: V2, found: GridSearch, goal: number, centre: (n: number) => V2): V2[] {
    const way: V2[] = [to];
    for (let n = found.backOf(goal); n >= 0; n = found.backOf(n)) way.push(centre(n));
    way.push(from);
    way.reverse();
    const out: V2[] = [from];
    for (let a = 0; a < way.length - 1;) {
      let far = a + 1;
      for (let c = way.length - 1; c > a + 1; c--) if (this.clear(b, way[a], way[c])) { far = c; break; }
      out.push(way[far]);
      a = far;
    }
    return out;
  }
}
