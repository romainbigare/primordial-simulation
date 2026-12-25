// The ground a body walks on, read tile by tile: the walk's tile that holds a point, the texel in it, and the liquid (a
// pond's, a flood's or a river's), kept while the frame's numbers are the same. Two questions are asked of the liquid, and
// the texel answers for the way, the point for the body: may a way run through this texel (`texelLiquid`: its footprint
// counts), and is there water at this point (`pointLiquid`).
import type { NavLie } from '../ground';
import type { NavWorld } from './walk-nav-world';
import { DRY, type Liquid, type River } from './walk-nav-law';
import { channelAt, THREAD_DEEP } from '../land-laws';

export class NavGround {
  private rivers = new Map<number, River | null>();
  private means = new WeakMap<NavLie, Float32Array>();
  /** The tile last read, so a run of reads in one tile looks nothing up. */
  private last: NavLie | null = null;
  /** Whether a read since the flag was cleared found a tile not made yet (it is asked for). */
  missing = false;
  /** Whether a read of a tile not made yet asks for it (`onKept`). */
  private asking = true;

  constructor(readonly world: NavWorld) {}

  /** The frame's numbers changed: what was worked out from them is let go. */
  clear(): void {
    this.rivers.clear();
    this.last = null;
  }

  /** Run `f` with reads that ask for no tile not made yet. */
  onKept<T>(f: () => T): T {
    const was = this.asking;
    this.asking = false;
    try { return f(); } finally { this.asking = was; }
  }

  /** The walk's tile that holds the point (a point outside the map holds none), and the texel in it. */
  texelOf(x: number, y: number): { lie: NavLie; i: number; j: number } | null {
    const { cellM } = this.world;
    if (!this.inMap(x, y)) return null;
    const cx = Math.floor(x / cellM), cy = Math.floor(y / cellM);
    let lie = this.last;
    if (!lie || lie.x !== cx || lie.y !== cy) lie = this.last = this.world.tile(cx, cy, this.asking);
    if (!lie) { this.missing = true; return null; }
    const side = this.world.tileSide;
    return { lie, i: Math.min(Math.floor((x - cx * cellM) / lie.texel), side - 1), j: Math.min(Math.floor((y - cy * cellM) / lie.texel), side - 1) };
  }

  inMap(x: number, y: number): boolean {
    const { cellM, squares: [w, h] } = this.world;
    return x >= 0 && y >= 0 && x < w * cellM && y < h * cellM;
  }

  /** What a way through the texel that holds the point meets (`DRY` where there is none). */
  texelLiquid(x: number, y: number): Liquid {
    const t = this.texelOf(x, y);
    return t ? this.liquidOf(t.lie, t.i, t.j, x, y) : DRY;
  }

  /** The liquid at the point itself, where a body or a part of one is: a river's water reaches half its width from its line,
   * as the point lies from it (`riverAt`). A pond's and a flood's are the texel's. */
  pointLiquid(x: number, y: number): Liquid {
    const t = this.texelOf(x, y);
    return t ? this.over(t.lie, t.j * this.world.tileSide + t.i, x, y, this.riverAt(t.lie, t.j * this.world.tileSide + t.i, x, y)) : DRY;
  }

  /** The liquid a way through the texel (`i`, `j`) of `lie` meets: the deepest of its pond's, the flood's over its sample and
   * its river's. The texel's footprint counts: a river is taken as far from its line as the texel's centre less half a texel,
   * so a channel narrower than a texel still shows in the one it runs through. */
  liquidOf(lie: NavLie, i: number, j: number, x: number, y: number): Liquid {
    const o = j * this.world.tileSide + i, k = this.channelOf(lie, o), r = k < 0 ? null : this.riverOf(k);
    return this.over(lie, o, x, y, r && riverWater(r, Math.max(Math.abs(lie.sd[o]) - Math.max(lie.texel / 2 - r.width / 2, 0), 0)));
  }

  /** The liquid over texel `o` of `lie` at (x, y), with the water a river has there (`river`): a pond's, else the deeper of
   * the river's and the flood's. */
  private over(lie: NavLie, o: number, x: number, y: number, river: Liquid | null): Liquid {
    const w = this.world, h = lie.h[o];
    const pond = lie.pond[o], level = pond >= 0 ? w.pondLevels()[pond] : NaN;
    if (level > h) return { depth: level - h, speed: 0, width: Infinity };
    const at = this.sampleOf(x, y), stands = w.floodAt(at);
    const flood = stands > 0 && h <= this.meanOf(lie, at) + stands ? stands : 0;
    if (river && river.depth >= flood) return river;
    return flood > 0 ? { depth: flood, speed: 0, width: Infinity } : DRY;
  }

  /** The river water at the point, the deepest of the channels named by its texel (`o` of `lie`) and by the four texels about
   * it (where two meet, a texel names only the nearer line): for each, the point's signed distance from its line is read
   * between the centres of those of the four that name it, else its own texel's. Signed, so it passes through nothing on the
   * line, between a texel on either side. */
  private riverAt(lie: NavLie, o: number, x: number, y: number): Liquid | null {
    const e = this.world.texelM, side = this.world.tileSide, u = x / e - 0.5, v = y / e - 0.5, i = Math.floor(u), j = Math.floor(v);
    const about: { k: number; sd: number; share: number }[] = [];
    for (let q = 0; q < 4; q++) {
      const di = q & 1, dj = q >> 1, n = this.texelOf((i + di + 0.5) * e, (j + dj + 0.5) * e);
      if (!n) continue;
      const at = n.j * side + n.i, k = this.channelOf(n.lie, at);
      if (k >= 0) about.push({ k, sd: n.lie.sd[at], share: (di ? u - i : 1 - u + i) * (dj ? v - j : 1 - v + j) });
    }
    const water = (k: number, own: number): Liquid | null => {
      const r = this.riverOf(k);
      if (!r) return null;
      let sum = 0, weight = 0;
      for (const a of about) if (this.sameChannel(k, a.k)) { sum += a.share * a.sd; weight += a.share; }
      return riverWater(r, Math.abs(weight > 0 ? sum / weight : own));
    };
    const mine = this.channelOf(lie, o);
    let best = mine < 0 ? null : water(mine, lie.sd[o]);
    for (const a of about) {
      const other = water(a.k, a.sd);
      if (other && other.depth > (best?.depth ?? 0)) best = other;
    }
    return best;
  }

  /** The terrain's sample of the channel whose line is nearest texel `o` of `lie` (-1: none reaches it). A channel is named by
   * a sample a reach. */
  private channelOf(lie: NavLie, o: number): number {
    const w = this.world, code = lie.code[o];
    if (code === 0) return -1;
    const most = w.stepMost, wide = 2 * most + 1, side = w.tileSide, per = lie.texel / w.sampleM;
    const own = (t: number) => Math.floor((t + 0.5) * per);
    return own(lie.x * side + (o % side)) + ((code - 1) % wide) - most + (own(lie.y * side + Math.floor(o / side)) + Math.floor((code - 1) / wide) - most) * w.across;
  }

  /** Whether terrain samples `a` and `b` name the same channel: one sample, or two beside each other (a reach and the next). */
  private sameChannel(a: number, b: number): boolean {
    const { across: w } = this.world;
    return Math.abs((a % w) - (b % w)) <= 1 && Math.abs(Math.floor(a / w) - Math.floor(b / w)) <= 1;
  }

  /** The river of the channel at sample `k`, as the frame's flow makes it (null where it carries nothing). */
  private riverOf(k: number): River | null {
    let r = this.rivers.get(k);
    if (r === undefined) {
      const w = this.world, q = w.flowAt(k), c = channelAt(w.laws, q);
      r = q > 0 ? { width: c.width, depth: c.depth, speed: q / (c.width * c.depth) } : null;
      this.rivers.set(k, r);
    }
    return r;
  }

  /** The terrain's sample that holds the point (x, y). */
  private sampleOf(x: number, y: number): number {
    const { sampleM, across } = this.world;
    return Math.floor(y / sampleM) * across + Math.floor(x / sampleM);
  }

  /** The mean height of the texels of terrain sample `k` (of the tile `lie`: its sample lies in one square), m: the ground a
   * flood's depth is stood over. */
  meanOf(lie: NavLie, k: number): number {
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
}

/** The water of river `r` as far as `away` m from its line, or null where it does not reach: a parabola across the water,
 * `THREAD_DEEP` times the mean depth in its thread. */
function riverWater(r: River, away: number): Liquid | null {
  const half = r.width / 2;
  return away < half ? { depth: THREAD_DEEP * r.depth * (1 - (away / half) ** 2), speed: r.speed, width: r.width } : null;
}
