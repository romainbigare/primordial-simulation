// The ground a body walks on, read tile by tile: the walk's tile that holds a point, the texel in it, and the liquid over
// the texel (a pond's, a flood's or a river's), kept while the frame's numbers are the same.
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

  /** The liquid over the point (`DRY` where there is none). */
  liquidAt(x: number, y: number): Liquid {
    const t = this.texelOf(x, y);
    return t ? this.liquidOf(t.lie, t.i, t.j, x, y) : DRY;
  }

  /** The liquid over the texel (`i`, `j`) of `lie`: the deepest of its pond's, the flood's over its sample and its river's. */
  liquidOf(lie: NavLie, i: number, j: number, x: number, y: number): Liquid {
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
}
