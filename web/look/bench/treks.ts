// The treks of the bench: made-up herds on a map of a few squares and the lots that move between them (the scene's `treks`), shown by the
// page's own code as fast play shows them: the herds' badges at the points of their cells (herd-places.ts `coarseHerds`, laid out by the
// page's `Signs`), and each lot as a trek (treks.ts) over the bench's ground, level but for the scene's lakes, its line drawn by the page's
// `Lines` and its rider by the page's `Signs`, at the real time the bench holds the page's clock at. A lot sets out at the first picture
// at or after its time, as a frame of the world brings it.
import { AnimalView } from '../../src/animal-view';
import { between } from '../../src/between';
import type { Gpu, Pass } from '../../src/gpu';
import { coarseHerds } from '../../src/herd-places';
import type { TakerCell, Takers } from '../../src/herds';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import { Lines } from '../../src/lines';
import { Signs } from '../../src/signs';
import { TrekGround, Treks } from '../../src/treks';
import type { SlotLife } from '../../src/walk/walk-types';
import { BenchCtx, BenchLayer, BenchLive, STEP_MS } from './layers';
import type { Scene, TreksScene } from './scene';

/** The squares in view the animal view is told of where the scene gives none: more than show the paths inside the squares. */
const TREKS_SQUARES = 36;
/** The animal view was told play is fast this long before the scene's real time starts, s. */
const LONG_AGO_S = 100;
/** A lake's liquid stands this deep, m (a wall to every way). */
const LAKE_DEEP_M = 5;
/** What the core would give a made-up kind beside its mass: a warm body, its coat and reach in the middle, and a walk of 1.2 m/s. */
const KEEP_K = 311, WALK_MS = 1.2;

/** A slot of takers of cell `cell`: `members` adults of a kind of `kg` that takes prey or not. */
const slotOf = (cell: number, slot: number, kg: number, hunts: boolean, members: number): SlotLife => ({
  cell, slot, root: slot, adults: members, young: 0, adultKg: kg, youngKg: kg / 10, genes: { reach: -0.5, keep: KEEP_K, coat: 0.5, enzyme: -6.5, strength: hunts ? 0.5 : -0.5 },
  roamM: 1000, walkMs: WALK_MS, forageMs: 0.1 * WALK_MS, standM: 1, perMJ: 3, work: 0.08, drinksPerDay: 1, restW: 50, sprintMs: 8 * WALK_MS, warmMs: WALK_MS,
});

/** The bytes the page sent to the card by `writeBox` since they were last asked for: what the lines' and signs' rows cost the pictures drawn. */
function countBytes(gpu: Gpu): { take(): number; stop(): void } {
  const was = gpu.writeBox.bind(gpu);
  let sent = 0;
  gpu.writeBox = (t, data, box, level, layer) => { sent += 16 * box[2] * box[3]; was(t, data, box, level, layer); };
  return { take: () => { const n = sent; sent = 0; return n; }, stop: () => { gpu.writeBox = was; } };
}

class BenchTreks implements BenchLive {
  readonly name = 'lines' as const;
  private treks: Treks;
  private cells: TakerCell[];
  /** Where each herd of the scene stands: its cell and its slot there. */
  private stands: { cell: TakerCell; slot: SlotLife }[] = [];
  /** The lots that have set out. */
  private sent = 0;
  private ground: TrekGround;
  private world = {};
  private bytes: ReturnType<typeof countBytes>;

  constructor(private s: TreksScene, private lines: Lines, private signs: Signs, private ctx: BenchCtx, lakes: [number, number, number][]) {
    const [ox, oy] = ctx.origin, byCell = new Map<number, TakerCell>();
    for (const [cell, kg, hunts, members] of s.herds) {
      const c = byCell.get(cell) ?? { cell, west: cell % s.across, north: Math.floor(cell / s.across), east: (cell % s.across) + 1, south: Math.floor(cell / s.across) + 1, slots: [] };
      byCell.set(cell, c);
      c.slots.push(slotOf(cell, c.slots.length, kg, hunts > 0, members));
      this.stands.push({ cell: c, slot: c.slots[c.slots.length - 1] });
    }
    this.cells = [...byCell.values()];
    this.ground = { liquidVersion: 0, coarseAt: (x, y) => ({ h: 0, liquid: lakes.some(([lx, ly, r]) => Math.hypot(x - ox - lx, y - oy - ly) < r) ? LAKE_DEEP_M : 0 }) };
    this.treks = new Treks(walked => lines.put('treks', walked), legs => signs.ride(legs), () => {});
    this.bytes = countBytes(ctx.gpu);
    this.advance([], between.now().ms);
  }

  /** A frame of the made-up world at real time `ms`: the herds as they stand, and the lots `flows` that landed. */
  private advance(flows: Takers['flows'], ms: number): void {
    const m = this.ctx.map.cell_m, takers: Takers = { cells: this.cells, flows, kills: [] };
    this.signs.setHerds(coarseHerds(this.cells, null, this.s.across, m), m, d => [d.sx * m + d.home[0], d.sy * m + d.home[1]]);
    this.treks.set(this.world, { w: this.s.across, h: this.s.across, cellM: m }, takers, this.ground, null, true, ms);
  }

  frame(f: LiveFrame): LiveNeed {
    const ms = between.now().ms, t = ms / 1000 - this.ctx.clockS, due: Takers['flows'] = [];
    for (; this.sent < this.s.lots.length && this.s.lots[this.sent][0] <= t; this.sent++) {
      const [, from, to, members] = this.s.lots[this.sent], a = this.stands[from], b = this.stands[to];
      a.slot.adults -= members; b.slot.adults += members;
      due.push({ from: a.cell.cell, fromSlot: a.slot.slot, to: b.cell.cell, toSlot: b.slot.slot, members });
    }
    if (due.length) this.advance(due, ms);
    const a = this.lines.frame(f), b = this.signs.frame(f);
    return { moves: a.moves || b.moves, nextMs: Math.min(a.nextMs, b.nextMs) };
  }
  above(p: Pass): void { this.lines.above(p); this.signs.above(p); }
  ready(): boolean { return this.signs.laid(); }
  drop(): void { this.lines.drop(this.ctx.gpu); this.bytes.stop(); }
  async notes(): Promise<string | null> { return `rows sent: ${this.bytes.take()} bytes`; }
}

export const treks: BenchLayer = {
  name: 'treks',
  programs: ['lines', 'signs'],
  fill(scene: Scene, ctx) {
    if (!scene.treks) return null;
    const look = new AnimalView();
    look.watch(true, scene.squares ?? TREKS_SQUARES, ctx.clockS - LONG_AGO_S);
    return new BenchTreks(scene.treks, new Lines(look, () => {}), new Signs(() => {}, () => STEP_MS), ctx, scene.background.lakes ?? []);
  },
};
