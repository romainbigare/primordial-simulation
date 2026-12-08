// What the map shows while play is fast (timelapse.ts), over the map's 2D canvas: for each kind a faint soft patch of where it lives (the
// members of each square spread over the ground by a smooth kernel, lapse-field.ts, so no square's edge shows), kept off the ground
// the kind cannot stand on (deep liquid, cliffs); and thin streaks along the ways the month's moves took between cells. A kind's colour
// is the one the Animals panel gives it. Members blend from the frame before to the latest by the clock's share (between.ts), so the
// patches change smoothly; a streak's brightness blends the same way. Nothing here keeps the cells' own shapes: each draw reads the
// timetable's slots (walk-timetable.ts) and the takers' flows (herds.ts).
import { between } from './between';
import { World, plane } from './data';
import { colourOf } from './herd-badges';
import type { SlotTable, TakerCell, TakerFlow } from './herds';
import { pickOfSlot } from './herds';
import { Grid, KERNEL_SQUARES, Spot, emptyGrid, latticeSum, splat } from './lapse-field';
import { NAV_TILES } from './ground';
import { Lapse } from './timelapse';
import type { Body, Nav, V2 } from './walk-types';
import { Route, apart, pointAt, routeOf } from './walk-route';
import { lengthOf } from './animal-form';
import { unit } from './walk-seed';
import { STAND_LENGTHS } from './walk-group';

/** The patches' samples lie this many css px apart on the screen (the image is smoothed over them), and the grid has no more than
 * `GRID_MOST` samples a side. */
const SAMPLE_PX = 10, GRID_MOST = 96;
/** The samples a kernel's radius holds at least (a field that is wide on the screen keeps its smoothness over its samples). */
const SAMPLES_A_REACH = 6;
/** The most opacity one kind's patch has at its densest (where its field is that of its fullest square everywhere). */
const PATCH_ALPHA = 0.3;
/** The most opacity all patches together have at a sample: the land reads under any number of kinds. */
const PATCH_TOTAL_ALPHA = 0.34;
/** The kinds drawn at most (the most members first). */
const KINDS_MOST = 10;
/** A square whose liquid is this deep (m) is water to every kind (the cell mask; the nav's walls mask where the ground is read). */
const WET_SQUARE_M = 2;
/** The cell mask is made again at most this often, ms (the squares' liquid changes slowly). */
const DRY_REFRESH_MS = 2000;
/** The mask is its dry share smoothed over the squares: it passes from 0 to 1 between these shares. */
const DRY_EDGE: [number, number] = [0.3, 0.7];
/** The ground is asked about for the patches' mask only while the view holds no more squares than the walk's tiles (ground.ts). */
const NAV_MASK_SQUARES = NAV_TILES;
/** The ms of one draw the mask spends reading the walk's ground, and how many samples it reads between looks at the clock. */
const MASK_BUDGET_MS = 3, MASK_CHUNK = 32;

/** The streaks: at most this many a kind are drawn, each `STREAK_PX` css px wide, in `STREAK_PIECES` pieces that brighten toward where
 * the members went; the brightest a streak gets, and the share of that a streak of the fewest members keeps (the rest grows with the members moved over
 * the most any move of the animal took), and how far a streak's ends lie from their cells' middles, in half widths of the cell. */
const STREAKS_PER_KIND = 4, STREAK_PX = 1.5, STREAK_PIECES = 8, STREAK_ALPHA = 0.8, STREAK_FLOOR = 0.35, STREAK_SPREAD = 0.8;
/** The most ms the walk's ground may take to find one way (one way is looked for a draw). */
const STREAK_WAY_MS = 3;

/** A move of members of one kind from one cell to another in the month: the animal, the cells' middles (m from the map's corner), the
 * members moved, the members of the month before, the most members any move of its animal took, its body, and the way it follows (made
 * when it is first drawn). */
interface Streak { key: string; animal: number; from: V2; to: V2; members: number; before: number; most: number; body: Body; route: Route | null; version: number }

/** A kind in view: its animal, the spots of its members near the view, and the most members it has in a square anywhere. */
interface Kind { animal: number; spots: Spot[]; most: number }

/** What the draw reads: the timetable's slots, the takers' cells and flows, the ground the ways are made over, and the world. */
export interface LapseSource {
  /** How many frames of takers came. */
  frames: number;
  slotsAt(nowS: number): SlotTable | null;
  moved(): { cells: TakerCell[]; flows: TakerFlow[] };
  ground(): Nav | null;
  current(): World | null;
}

export class LapseView {
  private canvas = document.createElement('canvas');
  private streaks: Streak[] = [];
  private streaksOf = -1;
  /** True once a draw has looked for a way over the ground (one a draw). */
  private looked = false;
  private cellMask: { key: unknown[]; grid: Grid } | null = null;
  private navMask: { key: unknown[]; v: Uint8Array; done: number } | null = null;
  private lattice = new Map<number, number>();

  constructor(private source: LapseSource, private lapse: Lapse) {}

  /** Draw the time-lapse on `ctx` (css px) over a map whose corner is at (ox, oy) and whose square takes `s` css px, in a view `W` x `H`
   * css px; true while it is not whole yet (the mask is still being read), so the map draws again. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, W: number, H: number): boolean {
    const t = between.live().ms / 1000, share = this.lapse.share(t), w = this.source.current(), table = w ? this.source.slotsAt(t) : null;
    if (share <= 0 || !w || !table) return false;
    const cellM = w.meta.cell_m, mpp = cellM / s, reach = KERNEL_SQUARES * cellM, blend = between.live().share;
    // The part of the map in view (m), and the grid of samples over it.
    const west = Math.max(-ox * mpp, 0), north = Math.max(-oy * mpp, 0), east = Math.min((W - ox) * mpp, w.meta.w * cellM), south = Math.min((H - oy) * mpp, w.meta.h * cellM);
    if (east <= west || south <= north) return false;
    const step = Math.max(SAMPLE_PX * mpp, reach / SAMPLES_A_REACH, Math.max(east - west, south - north) / GRID_MOST);
    const gw = Math.ceil((east - west) / step) + 1, gh = Math.ceil((south - north) / step) + 1;
    const kinds = this.kindsOf(table, blend, [west - reach, north - reach, east + reach, south + reach]);
    const mask = this.maskOf(w, table, gw, gh, west, north, step, cellM, [west, north, east, south]);
    ctx.save();
    ctx.globalAlpha = share;
    this.patches(ctx, kinds, gw, gh, west, north, step, cellM, mask.grid, mask.nav, [ox, oy, mpp]);
    this.streak(ctx, kinds, [ox, oy, s], [west, north, east, south], blend, share);
    ctx.restore();
    return mask.waiting;
  }

  /** The kinds in view: for each animal its spots (the members of each slot's squares by the blend between the two frames, split between
   * the two animals the slot is drawn as), those within the box `box` (m: west, north, east, south), and the most it has in
   * a square, the most members first. */
  private kindsOf(table: SlotTable, blend: number, box: number[]): Kind[] {
    const by = new Map<number, { animal: number; spots: Spot[]; members: number; squares: Map<number, number> }>();
    const cellM = this.source.current()!.meta.cell_m, w = this.source.current()!.meta.w;
    for (const s of table.slots) {
      const n = s.was + (s.is - s.was) * blend;
      if (n <= 0) continue;
      for (const [animal, part] of [[s.first, s.share], [s.second, 1 - s.share]] as const) {
        if (part <= 0) continue;
        const k = by.get(animal) ?? { animal, spots: [] as Spot[], members: 0, squares: new Map<number, number>() };
        k.members += n * part;
        const at = s.sy * w + s.sx;
        k.squares.set(at, (k.squares.get(at) ?? 0) + n * part);
        const x = (s.sx + 0.5) * cellM, y = (s.sy + 0.5) * cellM;
        if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) k.spots.push({ x, y, n: n * part });
        by.set(animal, k);
      }
    }
    return [...by.values()].sort((a, b) => b.members - a.members).slice(0, KINDS_MOST).map(k => ({ animal: k.animal, spots: k.spots, most: Math.max(...k.squares.values()) }));
  }

  /** The mask: the cell mask (dry share of the squares, smoothed) and, where the view holds few squares, the walk's ground read at the
   * samples (a few each draw); `waiting` is true while some samples are not read. */
  private maskOf(w: World, table: SlotTable, gw: number, gh: number, x0: number, y0: number, step: number, cellM: number, view: number[]): { grid: Grid; nav: Uint8Array | null; waiting: boolean } {
    const key = [w, Math.floor(performance.now() / DRY_REFRESH_MS), gw, gh, x0, y0, step];
    if (!this.cellMask || this.cellMask.key.some((k, i) => k !== key[i])) this.cellMask = { key, grid: this.dryGrid(w, gw, gh, x0, y0, step) };
    const nav = this.source.ground(), squares = Math.ceil((view[2] - view[0]) / cellM + 1) * Math.ceil((view[3] - view[1]) / cellM + 1);
    if (!nav || squares > NAV_MASK_SQUARES) { this.navMask = null; return { grid: this.cellMask.grid, nav: null, waiting: false }; }
    const body = bodyOfTable(table);
    const nkey = [w, nav.version, gw, gh, x0, y0, step, body.kg];
    if (!this.navMask || this.navMask.key.some((k, i) => k !== nkey[i])) this.navMask = { key: nkey, v: new Uint8Array(gw * gh).fill(NAV_UNREAD), done: 0 };
    const m = this.navMask, until = performance.now() + MASK_BUDGET_MS;
    while (m.done < gw * gh && (m.done % MASK_CHUNK !== 0 || performance.now() < until)) {
      const i = m.done % gw, j = Math.floor(m.done / gw), x = x0 + i * step, y = y0 + j * step;
      m.v[m.done++] = nav.known(x, y) ? (nav.wall(body, x, y) ? 0 : 1) : NAV_UNREAD;
    }
    return { grid: this.cellMask.grid, nav: m.v, waiting: m.done < gw * gh };
  }

  /** The dry share of the squares about each sample, 0 to 1, smoothed by the kernel (squares whose liquid is deep count as wet). */
  private dryGrid(w: World, gw: number, gh: number, x0: number, y0: number, step: number): Grid {
    const m = w.meta, cellM = m.cell_m, reach = KERNEL_SQUARES * cellM, depth = plane(w, 0, 'depth'), lut = w.lut[w.index.get('depth')!];
    const dry = emptyGrid(gw, gh, x0, y0, step), all = emptyGrid(gw, gh, x0, y0, step), x1 = x0 + (gw - 1) * step, y1 = y0 + (gh - 1) * step;
    const wet: Spot[] = [], land: Spot[] = [];
    for (let sy = Math.max(Math.floor((y0 - reach) / cellM), 0); sy <= Math.min(Math.floor((y1 + reach) / cellM), m.h - 1); sy++) {
      for (let sx = Math.max(Math.floor((x0 - reach) / cellM), 0); sx <= Math.min(Math.floor((x1 + reach) / cellM), m.w - 1); sx++) {
        (lut[depth[sy * m.w + sx]] >= WET_SQUARE_M ? wet : land).push({ x: (sx + 0.5) * cellM, y: (sy + 0.5) * cellM, n: 1 });
      }
    }
    splat(dry, land, reach);
    splat(all, [...land, ...wet], reach);
    for (let i = 0; i < dry.v.length; i++) dry.v[i] = all.v[i] > 0 ? dry.v[i] / all.v[i] : 0;
    return dry;
  }

  /** The patches of `kinds` on the canvas, one soft image of the samples drawn over the view: `view` is the map's corner and square
   * (css px) and the metres a pixel. */
  private patches(ctx: CanvasRenderingContext2D, kinds: Kind[], gw: number, gh: number, x0: number, y0: number, step: number, cellM: number, dry: Grid, nav: Uint8Array | null, view: number[]): void {
    const [ox, oy, mpp] = view, c = this.canvas, g = c.getContext('2d')!;
    if (c.width !== gw || c.height !== gh) { c.width = gw; c.height = gh; }
    const per = this.latticeOf(cellM);
    const layers = kinds.filter(k => k.spots.length > 0).map(k => {
      const field = emptyGrid(gw, gh, x0, y0, step);
      splat(field, k.spots, KERNEL_SQUARES * cellM);
      return { rgb: rgbOf(colourOf(k.animal)), field: field.v, scale: 1 / (per * k.most) };
    });
    const image = g.createImageData(gw, gh);
    for (let i = 0; i < gw * gh; i++) {
      const dryness = edge(dry.v[i]) * (nav && nav[i] !== NAV_UNREAD ? nav[i] : 1);
      let alpha = 0, red = 0, green = 0, blue = 0;
      for (const l of layers) {
        const a = PATCH_ALPHA * Math.sqrt(Math.min(l.field[i] * l.scale, 1)) * dryness;
        red = red * (1 - a) + l.rgb[0] * a; green = green * (1 - a) + l.rgb[1] * a; blue = blue * (1 - a) + l.rgb[2] * a;
        alpha = alpha * (1 - a) + a;
      }
      if (alpha <= 0) continue;
      image.data[4 * i] = red / alpha; image.data[4 * i + 1] = green / alpha; image.data[4 * i + 2] = blue / alpha;
      image.data[4 * i + 3] = Math.round(255 * Math.min(alpha, PATCH_TOTAL_ALPHA));
    }
    g.putImageData(image, 0, 0);
    // (The samples sit at the pixels' middles of the small image; it is drawn over the ground it stands for, smoothed.)
    const px = step / mpp;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(c, ox + (x0 / mpp) - px / 2, oy + (y0 / mpp) - px / 2, gw * px, gh * px);
  }

  /** What a field of one member in each square holds at a square's middle (lapse-field.ts `latticeSum`), by the square's side. */
  private latticeOf(side: number): number {
    let v = this.lattice.get(side);
    if (v === undefined) { v = latticeSum(side); this.lattice.set(side, v); }
    return v;
  }

  /** The streaks of the month's moves, those in view, the most members first, a few a kind. */
  private streak(ctx: CanvasRenderingContext2D, kinds: Kind[], view: number[], box: number[], blend: number, share: number): void {
    const [ox, oy, s] = view, w = this.source.current()!, cellM = w.meta.cell_m;
    this.renewStreaks(cellM);
    const mean = new Set(kinds.map(k => k.animal)), taken = new Map<number, number>();
    // (The ground is asked about for the ways only where the view holds few squares: it keeps a few tiles.)
    const nav = (box[2] - box[0]) / cellM * ((box[3] - box[1]) / cellM) <= NAV_MASK_SQUARES ? this.source.ground() : null;
    const inView = (p: V2) => p[0] >= box[0] - cellM && p[0] <= box[2] + cellM && p[1] >= box[1] - cellM && p[1] <= box[3] + cellM;
    this.looked = false;
    ctx.lineCap = 'round'; ctx.lineWidth = STREAK_PX;
    for (const st of this.streaks) {
      if (!mean.has(st.animal) || (!inView(st.from) && !inView(st.to)) || (taken.get(st.animal) ?? 0) >= STREAKS_PER_KIND) continue;
      taken.set(st.animal, (taken.get(st.animal) ?? 0) + 1);
      const members = st.before + (st.members - st.before) * blend, a = STREAK_ALPHA * (STREAK_FLOOR + (1 - STREAK_FLOOR) * Math.min(members / st.most, 1));
      const route = this.wayOf(st, nav);
      this.line(ctx, route, colourOf(st.animal), a * share, ox, oy, s, cellM);
    }
  }

  /** The way of streak `st`: over the walk's ground where both its ends are read (looked for once while the ground stands, for one
   * streak a draw; a way not found is kept as the straight line), else straight. */
  private wayOf(st: Streak, nav: Nav | null): Route {
    const version = nav?.version ?? -1;
    if (st.route && st.version === version) return st.route;
    if (nav && !this.looked && nav.known(st.from[0], st.from[1]) && nav.known(st.to[0], st.to[1])) {
      this.looked = true;
      const path = nav.path(st.body, st.from, st.to, STREAK_WAY_MS);
      st.route = (path ? routeOf(path, st.body, nav) : null) ?? straight(st);
      st.version = version;
      return st.route;
    }
    return st.route ?? straight(st);
  }

  /** Draw `route` as pieces that brighten along it to its end, in `colour`, at most `alpha` opaque. */
  private line(ctx: CanvasRenderingContext2D, route: Route, colour: string, alpha: number, ox: number, oy: number, s: number, cellM: number): void {
    const to = (p: V2): V2 => [ox + (p[0] / cellM) * s, oy + (p[1] / cellM) * s];
    ctx.strokeStyle = colour;
    for (let k = 0; k < STREAK_PIECES; k++) {
      ctx.globalAlpha = alpha * ((k + 1) / STREAK_PIECES);
      ctx.beginPath();
      const a = to(pointAt(route, (route.length * k) / STREAK_PIECES)), b = to(pointAt(route, (route.length * (k + 1)) / STREAK_PIECES));
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  }

  /** The streaks of the latest frame's flows: the lots that landed in cells' other cells, by animal, from cell and to cell, the
   * most members first; those of the frame before are kept to blend from. */
  private renewStreaks(cellM: number): void {
    const frames = this.source.frames;
    if (frames === this.streaksOf) return;
    this.streaksOf = frames;
    const before = new Map(this.streaks.map(s => [s.key, s.members])), { cells, flows } = this.source.moved();
    const cell = new Map(cells.map(c => [c.cell, c])), slot = new Map(cells.flatMap(c => c.slots.map(s => [`${c.cell}:${s.slot}`, s] as const)));
    const by = new Map<string, Streak>();
    for (const f of flows) {
      const a = cell.get(f.from), b = cell.get(f.to), life = slot.get(`${f.to}:${f.toSlot}`);
      if (!a || !b || !life || f.from === f.to) continue;
      const kg = life.adultKg > 0 ? life.adultKg : life.youngKg, pick = kg > 0 ? pickOfSlot(kg, life.genes) : null;
      if (!pick) continue;
      const length = lengthOf(kg), body: Body = { kg, lengthM: length, standM: STAND_LENGTHS * length, perMJ: life.perMJ, walkMs: life.walkMs, restW: life.restW };
      for (const [animal, part] of [[pick.first, pick.share], [pick.second, 1 - pick.share]] as const) {
        if (part <= 0) continue;
        const key = `${animal}:${f.from}:${f.to}`, st = by.get(key) ?? { key, animal, from: place(a, cellM, f.from, f.to, animal, 0), to: place(b, cellM, f.from, f.to, animal, 2), members: 0, before: before.get(key) ?? 0, most: 0, body, route: null, version: -1 };
        st.members += f.members * part;
        by.set(key, st);
      }
    }
    const most = new Map<number, number>();
    for (const st of by.values()) most.set(st.animal, Math.max(most.get(st.animal) ?? 0, st.members));
    for (const st of by.values()) st.most = most.get(st.animal)!;
    this.streaks = [...by.values()].sort((p, q) => q.members - p.members);
  }
}

/** A sample of the nav mask that was not read (the ground there is not made). */
const NAV_UNREAD = 2;

/** The ease a dry share passes through from `DRY_EDGE`'s first to its second. */
function edge(d: number): number {
  const x = Math.min(Math.max((d - DRY_EDGE[0]) / (DRY_EDGE[1] - DRY_EDGE[0]), 0), 1);
  return x * x * (3 - 2 * x);
}

/** Where a streak of `animal` between cells `from` and `to` touches cell `c`, m from the map's corner: near its middle, moved by the
 * draws of the streak's own (stream `k` and the next), by up to `STREAK_SPREAD` of the cell's half width, so streaks between a
 * grid's neighbours do not all run along its lines. */
const place = (c: TakerCell, cellM: number, from: number, to: number, animal: number, k: number): V2 => [
  ((c.west + c.east) / 2 + (unit(from, to, animal * 4 + k) - 0.5) * STREAK_SPREAD * (c.east - c.west)) * cellM,
  ((c.north + c.south) / 2 + (unit(from, to, animal * 4 + k + 1) - 0.5) * STREAK_SPREAD * (c.south - c.north)) * cellM,
];

/** The way of a streak as a straight line between its cells. */
function straight(st: Streak): Route {
  return { points: [st.from, st.to], at: [0, apart(st.from, st.to)], share: [1], length: apart(st.from, st.to) };
}

/** The body of a slot of squares as the ground is asked about it. */
const bodyOf = (s: SlotTable['slots'][number]): Body => ({ kg: s.adultKg, lengthM: s.adultM, standM: STAND_LENGTHS * s.adultM, perMJ: s.perMJ, walkMs: s.walkMs, restW: s.restW });

/** The body the mask is made for: that of the slot with the most members. */
function bodyOfTable(table: SlotTable): Body {
  let best = table.slots[0];
  for (const s of table.slots) if (s.is > best.is) best = s;
  return bodyOf(best);
}

/** The red, green and blue (0..255) of a css colour of the form #rrggbb. */
function rgbOf(c: string): [number, number, number] { return [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as [number, number, number]; }
