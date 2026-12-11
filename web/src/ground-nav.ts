// The walk's own tiles: of one depth whatever the view is drawn at (`NAV_DEPTH_STEPS` over a square's), asked for by the
// square, made by the tiles' workers while the view's queue is empty, the least lately read dropped once `NAV_TILES` are kept.
import { unhalf } from './canopy';
import { KEY_ROW, MapOf, NAV_DEPTH_STEPS, NAV_TILES, NavLie, PLANE_A, PLANE_B, TileMeta } from './ground-types';

/** The walk's tiles asked for at once. */
const NAV_ASKED = 8;

export class NavTiles {
  /** The tiles kept, each with when it was last read (`clock`), and the squares asked and not yet come, oldest first. */
  private kept = new Map<number, { lie: NavLie; used: number }>();
  private wanted: { x: number; y: number }[] = [];
  private making = new Set<number>();
  private clock = 0;
  /** How many times the tiles changed (a tile came or was dropped), which the walk's `version` follows. */
  version = 0;
  /** How many times a build changed the ground the tiles hold (`rebuilt`): a tile read in is no change of it. */
  edits = 0;

  /** `poke` asks the workers for what is wanted. */
  constructor(private meta: TileMeta, private map: MapOf, private poke: () => void) {}

  /** The walk's tile of the square at column `x` and row `y`: kept least lately read go first once `NAV_TILES` are kept.
   * Null while it is not made; it is asked for then (from where a `version` change tells it came), unless `ask` is false. */
  tile(x: number, y: number, ask = true): NavLie | null {
    const key = y * KEY_ROW + x, n = this.kept.get(key);
    if (n) { n.used = ++this.clock; return n.lie; }
    if (!ask || x < 0 || y < 0 || x >= this.map.w || y >= this.map.h || this.making.has(key) || this.wanted.some(q => q.x === x && q.y === y)) return null;
    this.wanted.push({ x, y });
    if (this.wanted.length > NAV_ASKED) this.wanted.shift();
    this.poke();
    return null;
  }

  /** The next square to make, taken off the queue (null: none). */
  next(): { x: number; y: number } | null {
    const n = this.wanted.shift();
    if (n) this.making.add(n.y * KEY_ROW + n.x);
    return n ?? null;
  }

  /** The walk's tile of square (`x`, `y`) came: its texels inside the gutter, kept, and the tile read least lately dropped
   * if `NAV_TILES` are kept. */
  took(x: number, y: number, data: Uint16Array): void {
    const key = y * KEY_ROW + x;
    this.making.delete(key);
    this.kept.set(key, { lie: this.lieOf(x, y, data), used: ++this.clock });
    if (this.kept.size > NAV_TILES) {
      let old = -1;
      for (const [k, n] of this.kept) if (k !== key && (old < 0 || n.used < this.kept.get(old)!.used)) old = k;
      this.kept.delete(old);
    }
    this.version++;
  }

  /** The tiles of the squares a build changed (`squares`, a byte a square row by row) are dropped. */
  rebuilt(squares: Uint8Array): void {
    for (const [key, n] of this.kept) {
      if (squares[n.lie.y * this.map.w + n.lie.x] !== 1) continue;
      this.kept.delete(key);
      this.version++;
      this.edits++;
    }
  }

  /** The texels of the tile `data` (tile column `x`, row `y`) the walk reads, the gutter left out (the first plane's height
   * and distance to its channel's line, the second plane's channel and pond). */
  private lieOf(x: number, y: number, data: Uint16Array): NavLie {
    const { size, gutter } = this.meta, side = size + 2 * gutter, n = side * side;
    const lie: NavLie = { x, y, texel: this.map.cell_m / 2 ** NAV_DEPTH_STEPS, h: new Float32Array(size * size), sd: new Float32Array(size * size), code: new Uint16Array(size * size), pond: new Int16Array(size * size) };
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const t = (j + gutter) * side + i + gutter, o = j * size + i;
      lie.h[o] = unhalf(data[PLANE_A * t]) + unhalf(data[PLANE_A * t + 1]);
      lie.sd[o] = unhalf(data[PLANE_A * t + 3]);
      lie.code[o] = Math.round(unhalf(data[PLANE_A * n + PLANE_B * t]));
      lie.pond[o] = Math.floor(unhalf(data[PLANE_A * n + PLANE_B * t + 1]) + 0.5) - 1;
    }
    return lie;
  }
}
