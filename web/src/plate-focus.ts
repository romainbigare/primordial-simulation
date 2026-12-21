// The screen's sharpness, one continuous field in space and in time (docs/handover.md 8.5, idea 2). A level is a depth of the plates' quadtree, a real
// number: 13.4 is 60 % of depth 13 under 40 % of depth 14. The field is a shown level `s` for each field cell (`FIELD_SUB` x `FIELD_SUB` of them across a
// plate's place), that moves toward the level of the plates the cell holds, at one level in `FOCUS_MS` for small gaps (larger gaps close faster). The field's corners (the least of the
// field cells that share one) are read bilinearly, so the level is continuous over every border; a pixel's level is that, or the level the zoom asks if less
// (`levelsAt`). A pixel shows the plates at the level's floor and ceiling, each its nearest resident ancestor, mixed by its fraction. Pure: no GPU, no DOM.
import { across, keyOf } from './ground-types';
import { FIELD_SUB, PLATE_CHAIN } from './layout';
import { type Cell, type Screen, type Source, sourceOf } from './plate-choice';
import { type Grid, type PlateAt, ancestorAt, levelsAt } from './plate-grid';

/** Ms a cell takes to move one level for small gaps (up or down). */
export const FOCUS_MS = 80;
/** The most time one step of the field counts, ms: a frame that stalls moves the field one frame's step, not the stall's. */
export const STEP_CAP_MS = 50;
/** Gap, levels, at which the rate begins increasing. */
const ACCEL_GAP = 1.5;
/** Limit acceleration to twice normal and always show a blend after a stalled frame. */
const MAX_RATE = 2;
const MAX_LEVEL_STEP = 0.5;
/** Octaves a field cell is below a plate's place (`FIELD_SUB` is a power of two: a change of depth is a shift of a cell's place). */
const SUB_OCTAVES = Math.log2(FIELD_SUB);
/** The key of a field cell: its row times this, plus its column. */
const ROW = 2 ** 22;
/** A cell has come to its target where it is this near, levels. */
const AT_TARGET = 1e-6;

/** A cell of the field's view: a cell of the screen with where its plate's corners lie in the lattice (`lx`, `ly`), the lowest blend endpoint (`bottom`), the level its chain starts at (`top`: a whole depth, the ceiling of the highest level a
 * pixel of it shows), the zoom's level (`zoom`), and the deepest depth its pixels can read now or when it has come to focus (`high`; its plates are all those from the first depth to it). */
export interface FieldCell extends Cell { lx: number; ly: number; bottom: number; top: number; zoom: number; high: number }
/** The levels at the corners of the field cells over the view, row by row (`cols` x `rows` points); the depth shown `n`; a number that changes with the levels (`stamp`). */
export interface Lattice { cols: number; rows: number; n: number; levels: Float32Array; stamp: number }
/** What the screen is shown as: its cells and the lattice their levels are read from. */
export interface Field { n: number; lattice: Lattice; cells: FieldCell[] }
/** A plate a pixel may read: its layer, how many levels coarser than the depth shown it is, and its place (layer -1, place null: none). */
export interface Link { slot: number; k: number; at: PlateAt | null }
/** A cell with the plates of its chain, entry `i` the nearest resident ancestor at depth `top - i` (`PLATE_CHAIN` of them). */
export interface DrawCell extends FieldCell { chain: Link[] }

const NO_LINK: Link = { slot: -1, k: 0, at: null };

/** The level of a pixel at the place (`tx`, `ty`), 0 to 1 across the cell `c`: the lattice read bilinearly, or the zoom's level if that is less. The definition the shader's read of the lattice repeats. */
export function levelAt(f: Field, c: FieldCell, tx: number, ty: number): number {
  const { cols, levels } = f.lattice, x = c.lx + tx * FIELD_SUB, y = c.ly + ty * FIELD_SUB;
  const i = Math.min(Math.floor(x), cols - 2), j = Math.floor(y), u = x - i, v = y - j, at = (a: number, b: number) => levels[b * cols + a];
  const level = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  return Math.min(level, c.zoom);
}

/** The source and the slots on its path, read once from the store. */
function residentPath(g: Grid, at: PlateAt, slotOf: (p: PlateAt) => number | null): { cap: Source; slots: (number | null)[] } {
  const slots: (number | null)[] = [];
  const cap = sourceOf(g, at, p => (slots[p.depth] = slotOf(p)));
  return { cap, slots };
}

/** The nearest plate held at depth `depth` or above it, never deeper than the source. */
function heldAtOrAbove(g: Grid, at: PlateAt, depth: number, cap: Source, slots: (number | null)[]): Source {
  if (cap.at === null) return cap;
  for (let d = Math.min(Math.max(depth, g.meta.depths[0]), cap.at.depth); d >= g.meta.depths[0]; d--) {
    const slot = slots[d];
    if (slot !== null) return { slot, soft: at.depth - d, at: ancestorAt(at, d) };
  }
  return cap;
}

/** The chain of a cell: its plates at depths `top` down by `PLATE_CHAIN`, each the nearest `slotOf` holds. */
export function chainOf(g: Grid, c: FieldCell, slotOf: (p: PlateAt) => number | null): Link[] {
  const out: Link[] = [], { cap, slots } = residentPath(g, c.at, slotOf);
  let held: Link = NO_LINK;
  for (let i = 0; i < PLATE_CHAIN; i++) {
    const depth = c.top - i;
    if (held.at === null || held.at.depth > depth) {
      const s = heldAtOrAbove(g, c.at, depth, cap, slots);
      held = s.at ? { slot: s.slot, k: c.at.depth - s.at.depth, at: s.at } : NO_LINK;
    }
    out.push(held);
  }
  return out;
}

/** The cells with their chains as `slotOf` holds the plates. */
export function drawCells(g: Grid, f: Field, slotOf: (p: PlateAt) => number | null): DrawCell[] { return f.cells.map(c => ({ ...c, chain: chainOf(g, c, slotOf) })); }

/** The plates the cell's pixels can read, now or when it has come to focus: at each whole depth from `high` down to the first depth, the one `slotOf` holds (each once). */
export function readsOf(g: Grid, c: { at: PlateAt; high: number }, slotOf: (p: PlateAt) => number | null): Source[] {
  const out: Source[] = [], seen = new Set<number>(), { cap, slots } = residentPath(g, c.at, slotOf);
  let held: Source | null = null;
  for (let depth = c.high; depth >= g.meta.depths[0]; depth--) {
    if (!held || (held.at && held.at.depth > depth)) held = heldAtOrAbove(g, c.at, depth, cap, slots);
    if (held.at && !seen.has(held.slot)) { seen.add(held.slot); out.push(held); }
    if (!held.at || held.at.depth > depth) break;
  }
  return out;
}

/** The plates the field reads: for each place of the box of its cells (the corner levels and the 2:1 rule read only what is drawn: the field cells beyond the box's rim hold no level and pull none), the plates `slotOf` holds
 * from the depth shown down to the first depth (each once). A plate off this list changes no level and no pixel when it is let go. */
export function fieldReads(g: Grid, f: Field, slotOf: (p: PlateAt) => number | null): Source[] {
  const [nx] = across(g.meta, g.map, f.n), cols = f.cells.map(c => c.at.x + c.copy * nx), rows = f.cells.map(c => c.at.y);
  const out: Source[] = [], seen = new Set<number>();
  for (let y = Math.min(...rows); y <= Math.max(...rows); y++) {
    for (let u = Math.min(...cols); u <= Math.max(...cols); u++) {
      for (const s of readsOf(g, { at: { depth: f.n, x: ((u % nx) + nx) % nx, y }, high: f.n }, slotOf)) if (!seen.has(keyOf(s.at!.depth, s.at!.x, s.at!.y))) { seen.add(keyOf(s.at!.depth, s.at!.x, s.at!.y)); out.push(s); }
    }
  }
  return out;
}

/** The scratch of a step: the level of the plates (`held`), the target the 2:1 rule makes of it and the shown level, a value for each field cell of the view's box. */
interface Scratch { held: Float32Array; target: Float32Array; shown: Float32Array }

/** The neighbours a chamfer sweep reads, forward (raster order) and backward: the four of the eight that are done before the cell. */
const FORWARD: [number, number][] = [[-1, -1], [0, -1], [1, -1], [-1, 0]];
const BACKWARD: [number, number][] = [[1, 1], [0, 1], [-1, 1], [1, 0]];

/** The focus field's state: the shown level of each field cell, the depth it is of and the time it was last moved. */
export class Focus {
  private depth = -1;
  private shown = new Map<number, number>();
  private last = -Infinity;
  private moves = false;
  /** Different focus fields can feed the same compositor. Their upload stamps must be distinct. */
  private static stamps = 0;
  private scratch: Scratch = { held: new Float32Array(0), target: new Float32Array(0), shown: new Float32Array(0) };
  /** The field of the last step (null: none yet). */
  field: Field | null = null;

  /** Whether any cell has not come to its target level: the screen is still coming into focus. */
  moving(): boolean { return this.moves; }

  /** The state is let go (a new world, a lost context): the next field starts from the levels of the plates. */
  clear(): void { this.shown = new Map(); this.depth = -1; this.last = -Infinity; this.moves = false; this.field = null; }

  /** The shown level, last step, of the field cell (`x`, `y`) of depth `m`: a finer cell has its ancestor's level, a coarser one the least of its descendants' (undefined: none). */
  private before(m: number): (x: number, y: number) => number | undefined {
    const k = m - this.depth;
    if (this.depth < 0 || k === 0) return (x, y) => this.shown.get(y * ROW + x);
    if (k > 0) return (x, y) => this.shown.get((y >> k) * ROW + (x >> k));
    const folded = new Map<number, number>();
    for (const [key, v] of this.shown) {
      const x = key % ROW, to = ((key - x) / ROW >> -k) * ROW + (x >> -k), was = folded.get(to);
      folded.set(to, was === undefined ? v : Math.min(was, v));
    }
    return (x, y) => folded.get(y * ROW + x);
  }

  /** Move the field one step, to time `now` ms, over the cells `cells` of the screen `sc` (`choose`), the plates held being those `slotOf` names. Whether the lattice's levels changed (or are new). */
  step(g: Grid, sc: Screen, cells: Cell[], slotOf: (p: PlateAt) => number | null, now: number): boolean {
    const resident = cells.filter(c => c.resident.at !== null);
    if (!resident.length) { const had = this.field !== null; this.clear(); return had; }
    const lv = levelsAt(g, sc.cam.s * sc.dpr), n = lv.fine, m = n + SUB_OCTAVES, [nx, ny] = across(g.meta, g.map, n), wide = nx * FIELD_SUB, d0 = g.meta.depths[0];
    const col = (c: Cell) => c.at.x + c.copy * nx;
    const px0 = Math.min(...resident.map(col)), px1 = Math.max(...resident.map(col)), py0 = Math.min(...resident.map(c => c.at.y)), py1 = Math.max(...resident.map(c => c.at.y));
    const x0 = px0 * FIELD_SUB - 1, y0 = py0 * FIELD_SUB - 1, cols = (px1 - px0 + 1) * FIELD_SUB + 2, rows = (py1 - py0 + 1) * FIELD_SUB + 2;
    const wrapAt = (u: number, size: number) => (sc.wrap ? ((u % size) + size) % size : u), wrapped = (u: number) => wrapAt(u, nx);
    const known = new Map<number, number>(), depthOf = (u: number, y: number): number => {
      const x = wrapped(u);
      if (x < 0 || x >= nx || y < 0 || y >= ny) return NaN;
      const key = y * nx + x, was = known.get(key);
      if (was !== undefined) return was;
      const at = sourceOf(g, { depth: n, x, y }, slotOf).at, depth = at ? at.depth : NaN;
      known.set(key, depth);
      return depth;
    };
    const size = cols * rows;
    if (this.scratch.held.length < size) this.scratch = { held: new Float32Array(2 * size), target: new Float32Array(2 * size), shown: new Float32Array(2 * size) };
    const { held, target, shown } = this.scratch;
    // The ring of field cells round the box lies off the screen: it holds no level and pulls none (the 2:1 rule and the corners read only what is drawn); its corners take the level of the cell beside it.
    const rim = (ix: number, iy: number) => ix === 0 || iy === 0 || ix === cols - 1 || iy === rows - 1;
    for (let iy = 0; iy < rows; iy++) for (let ix = 0; ix < cols; ix++) {
      const r = rim(ix, iy) ? NaN : depthOf(Math.floor((x0 + ix) / FIELD_SUB), Math.floor((y0 + iy) / FIELD_SUB)), i = iy * cols + ix;
      held[i] = r; target[i] = Number.isNaN(r) ? Infinity : r;
    }
    // The 2:1 rule: a cell is at most one level above its neighbours' target (a distance transform: a forward and a backward sweep).
    const lower = (ix: number, iy: number, near: [number, number][]) => {
      const i = iy * cols + ix;
      if (Number.isNaN(held[i])) return;
      for (const [dx, dy] of near) {
        const jx = ix + dx, jy = iy + dy;
        if (jx >= 0 && jx < cols && jy >= 0 && jy < rows) target[i] = Math.min(target[i], target[jy * cols + jx] + 1);
      }
    };
    for (let iy = 0; iy < rows; iy++) for (let ix = 0; ix < cols; ix++) lower(ix, iy, FORWARD);
    for (let iy = rows - 1; iy >= 0; iy--) for (let ix = cols - 1; ix >= 0; ix--) lower(ix, iy, BACKWARD);
    // The rate: a cell moves toward its target by the time counted over `FOCUS_MS` levels, faster for larger gaps, never above the level of its plates.
    const rate = Math.min(Math.max(now - this.last, 0), STEP_CAP_MS) / FOCUS_MS, before = this.before(m), next = new Map<number, number>();
    let changed = false;
    this.moves = false;
    for (let iy = 0; iy < rows; iy++) for (let ix = 0; ix < cols; ix++) {
      const i = iy * cols + ix;
      if (rim(ix, iy)) continue;
      if (Number.isNaN(held[i])) { shown[i] = NaN; continue; }
      const x = wrapAt(x0 + ix, wide), y = y0 + iy, was = before(x, y), goal = target[i];
      const delta = was === undefined ? 0 : goal - was, limit = Math.min(MAX_LEVEL_STEP, rate * Math.min(MAX_RATE, Math.max(1, Math.abs(delta) / ACCEL_GAP)));
      const v = Math.min(was === undefined ? goal : was + Math.min(Math.max(delta, -limit), limit), held[i]);
      shown[i] = v;
      next.set(y * ROW + x, v);
      if (was === undefined || v !== was) changed = true;
      if (Math.abs(v - goal) > AT_TARGET) this.moves = true;
    }
    for (let iy = 0; iy < rows; iy++) for (let ix = 0; ix < cols; ix++) if (rim(ix, iy)) shown[iy * cols + ix] = shown[Math.min(Math.max(iy, 1), rows - 2) * cols + Math.min(Math.max(ix, 1), cols - 2)];
    this.shown = next; this.depth = m; this.last = now;
    const lattice = this.cornersOf(shown, cols, rows, n), same = this.field !== null && this.field.lattice.cols === lattice.cols && this.field.lattice.rows === lattice.rows
      && this.field.lattice.n === n && this.field.lattice.levels.every((v, i) => v === lattice.levels[i]);
    lattice.stamp = same ? this.field!.lattice.stamp : ++Focus.stamps;
    const out: FieldCell[] = resident.map(c => this.cellOf(c, lattice, (col(c) - px0) * FIELD_SUB + 1, (c.at.y - py0) * FIELD_SUB + 1, lv.zoom, d0, n));
    this.field = { n, lattice, cells: out };
    return changed && !same;
  }

  /** The lattice: the level at each corner of the field cells is the least of those that share it (the box's `cols` x `rows` cells make `cols + 1` x `rows + 1` corners); `n` where none lies. */
  private cornersOf(shown: Float32Array, cols: number, rows: number, n: number): Lattice {
    const w = cols + 1, levels = new Float32Array(w * (rows + 1));
    for (let b = 0; b <= rows; b++) for (let a = 0; a <= cols; a++) {
      let low = Infinity;
      for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) {
        const x = a + dx, y = b + dy;
        if (x >= 0 && x < cols && y >= 0 && y < rows) low = Math.min(low, shown[y * cols + x] ?? Infinity);
      }
      levels[b * w + a] = Number.isFinite(low) ? low : n;
    }
    return { cols: w, rows: rows + 1, n, levels, stamp: 0 };
  }

  /** The field's cell for the screen's cell `c`, its plate's corners at (`lx`, `ly`) of the lattice. */
  private cellOf(c: Cell, lattice: Lattice, lx: number, ly: number, zoom: number, d0: number, n: number): FieldCell {
    let hi = -Infinity, lo = Infinity;
    for (let b = 0; b <= FIELD_SUB; b++) for (let a = 0; a <= FIELD_SUB; a++) {
      const level = lattice.levels[(ly + b) * lattice.cols + lx + a];
      hi = Math.max(hi, level);
      lo = Math.min(lo, level);
    }
    const bottom = Math.max(d0, Math.floor(Math.min(lo, zoom)));
    const eps = 1e-9, top = Math.min(Math.max(Math.ceil(Math.min(hi, zoom) - eps), d0), n);
    const high = Math.max(Math.ceil(Math.min(c.resident.at!.depth, zoom) - eps), d0);
    return { ...c, lx, ly, bottom, top, zoom, high };
  }
}

/** Distinct plates a cell can blend. Bilinear interpolation stays between its lattice extrema.
 * Ancestor fallback can repeat a slot only in adjacent links. */
export function contributingSlots(c: DrawCell): number[] {
  const slots: number[] = [];
  for (let i = 0; i <= c.top - c.bottom && i < c.chain.length; i++) {
    const slot = c.chain[i].slot;
    if (slot >= 0 && slot !== c.chain[i - 1]?.slot) slots.push(slot);
  }
  return slots;
}
