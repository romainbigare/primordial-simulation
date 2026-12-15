// The one job in flight: what the card is given between two composed frames. A job is one submission followed by one fence: a
// slice of plates (rows, drawn by plate-draw.ts), one ground tile sent, some layers of the ground's detail sent, a read of the
// map's classes or of a ground window. The next is sent only once the fence of the last was seen (at the start
// of a frame, `landJob`), so a frame composed behind a job waits for it alone, and no timer polls the card.
import type { Fence, HeldGpu } from './gpu';
import { oldestWithin, type Sent } from './job-budget';
import { BOOK, spend } from './cost';
import { detailUpload, detailWaiting } from './detail';
import { PLATE_SIDE, type PlateAt } from './plate-grid';
import { inHand } from './plate-queue';
import { PlateDrawing, decidePlate, drawPlate, plateState, startPlate } from './plate-draw';
import { readClasses, readWindow } from './map-readback';
import { pace } from './map-camera';
import { type MapState } from './map-state';
import { behind, momentOf } from './map-version';
import { waterLive } from './map-clock';
import { shownOf } from './map-compose';
import { BEAT_EARLY } from './ticks';
import { type Plan, plateRank, spares } from './map-plan';
import { squaresRank } from './plate-rank';
import { tileSquares } from './tree-tiles';

/** What a job holds: plates (the cells of a plate's marks to decide, then its rows), the light of plates' moving water, ground tiles, layers of the detail, the animals' sprites, or a read. */
export type JobKind = 'plate' | 'beat' | 'ground' | 'detail' | 'animals' | 'readback';

/** A job sent: what it is, the fence behind it, the frame it was sent at, and the plates it made whole (they show from the frame
 * its fence is seen at). */
export interface Job { kind: JobKind; fence: Fence; frame: number; whole: { slot: number; at: PlateAt; version: number }[]; cost: Sent | null }

/** Look at the fence of the job in flight (`HeldGpu.tick` looked at it): where it landed, its plates are whole, and the card's
 * time for it moves the budget's share (job-budget.ts `JobBudget`). Whether one landed. */
export function landJob(st: MapState): boolean {
  const job = st.job;
  if (!job) return false;
  spend(BOOK.fences, 1);
  if (!job.fence.landed()) return false;
  st.job = null;
  spend(BOOK.landed[Math.min(Math.max(st.frames - job.frame, 1), BOOK.landed.length) - 1], 1);
  if (job.cost) { const ms = job.fence.ms(); spend(BOOK.frame.fence, ms); st.budget.landed(job.cost, ms); }
  const shown = st.versions.shown, g = st.grid;
  // (A plate of a version the screen has left, drawn while it was shown, is no plate of the version shown: its slot is let go.)
  for (const { slot, at, version } of job.whole) { if (shown && g && behind(g, { at, version }, shown)) st.store.release(slot); else st.store.whole(slot, at, version); }
  st.dirty = st.planDue = true;
  return true;
}

/** The job `kind` sent (`fence`: the one `HeldGpu.submit` made behind all that was sent so far), and the ms of the page's thread since `began` spent making it. */
function sentJob(st: MapState, fence: Fence, began: number, kind: JobKind, whole: Job['whole'] = [], cost: Sent | null = null): Job {
  spend(BOOK.jobs[kind], 1);
  spend(BOOK.sendMs[kind], performance.now() - began);
  if (cost) { cost.thread = performance.now() - began; spend(BOOK.units[cost.work], cost.units); }
  return { kind, fence, frame: st.frames, whole, cost };
}

/** Make the steps of the month's frame until the target of the mode is spent, at the frame's start (month-stage.ts). */
export function monthStep(st: MapState): void {
  if (!st.month.running()) return;
  const began = performance.now(), squares = st.month.run(st.budget.targetMs(pace(st)));
  if (squares === 0) return;
  spend(BOOK.units.month, squares); spend(BOOK.month.steps, performance.now() - began);
  st.invalidate();
}

/** Send the job of uploads the frame may, at its start, after the job before landed: the ground tile that came first (one job whatever its size), else the detail's layers, else the animals' sprites. The two write
 * textures the screen's draws read, and a write to a texture the card is still reading waits for it: at the frame's start the card has finished all
 * that was sent before the last job's fence, which is behind the last composed frame. Null where there is nothing to send. */
export function sendUpload(st: MapState, gpu: HeldGpu): Job | null {
  const began = performance.now(), tileJob = (): Job | null => {
    const sent = st.land!.tiles.upload(gpu);
    if (sent === 0) return null;
    spend(BOOK.units.ground, sent);
    return sentJob(st, gpu.submit(), began, 'ground');
  }, bytes = (work: 'detail' | 'animals', send: (limit: number) => number): Job | null => {
    const speed = pace(st), units = send(st.budget.units(work, speed));
    if (units === 0) return null;
    return sentJob(st, gpu.submit(), began, work, [], st.budget.sent(work, units, speed));
  };
  gpu.begin();
  return (st.land && tileJob()) || (detailWaiting() ? bytes('detail', detailUpload) : null) || (st.live.toSend() ? bytes('animals', limit => st.live.upload(gpu, limit)) : null);
}

/** Send the job of draws the frame may, after the screen was composed: a read asked for, the plates the plan wants (the cover first), the light of the moving
 * water. Null where there is nothing to send. */
export function sendDraw(st: MapState, gpu: HeldGpu, plan: Plan | null): Job | null {
  const began = performance.now();
  gpu.begin();
  if (readJob(st, gpu)) return sentJob(st, gpu.submit(), began, 'readback');
  const plates = plan && platesJob(st, gpu, plan);
  if (plates) return sentJob(st, gpu.submit(), began, 'plate', plates.whole, plates.cost);
  const beat = plan && beatJob(st, gpu);
  if (beat) return sentJob(st, gpu.submit(), began, 'beat', [], beat);
  return null;
}

/** Light the moving water of the plates in view whose light is older than a step of the beat (beat.ts), the oldest first, as many as
 * the budget's pixels allow: one job. The job sent, null where none was. The beat stops where the page is hidden, no moving water is
 * in view or the card cannot keep up (`waterLive`). */
function beatJob(st: MapState, gpu: HeldGpu): Sent | null {
  if (!waterLive(st)) return null;
  const now = performance.now(), step = (BEAT_EARLY * 1000) / st.beat.pace.fps(), speed = pace(st), asked = st.budget.units('beat', speed);
  const px = lightWater(st, gpu, slot => now - (st.beat.litAtSlot(slot) ?? -Infinity) >= step, asked);
  return px > 0 ? st.budget.sent('beat', px, speed) : null;
}

/** Light the plates in view that hold moving water and that `due` names, the oldest light first, at the real time now, up to `limit`
 * pixels (one plate at least). The pixels lit. */
export function lightWater(st: MapState, gpu: HeldGpu, due: (slot: number) => boolean, limit: number): number {
  const { arrays, land, beat, versions } = st, shown = versions.shown, g = st.grid;
  if (!arrays || !land || !g || !shown) return 0;
  const age = (slot: number) => beat.litAtSlot(slot) ?? -Infinity;
  const water = [...new Set(shownOf(st, g, p => st.store.best(p))?.cells.flatMap(c => c.chain.map(l => l.slot)))].filter(slot => slot >= 0 && arrays.water(slot) !== null && due(slot));
  let used = 0;
  for (const slot of oldestWithin(water, age, PLATE_SIDE ** 2, limit)) {
    if (beat.light(gpu, land, arrays, slot, arrays.takeLit(slot, st.frames), st.cellM)) used += PLATE_SIDE ** 2;
    else { arrays.dropLit(slot); break; }
  }
  return used;
}

/** A read asked for: the map's classes or a ground window, drawn and handed to the card to read back. Whether one was sent. */
function readJob(st: MapState, gpu: HeldGpu): boolean {
  const squares = st.asked.length ? st.squaresOf(st.mapOf) : null;
  if (squares) { readClasses(st, gpu, squares); return true; }
  return st.windowAsk !== null && readWindow(st, gpu);
}

/** The plate of the plan to work on: the plate in hand, or the next of the plan's order that is ready, given a slot of the store. Null where none is wanted (nothing wanted is ready, or every slot holds a plate of less rank). */
function inHandOf(st: MapState, plan: Plan): PlateDrawing | null {
  const was = st.drawing;
  st.drawing = inHand(was, plan.queue, st.versions.alive());
  if (was && !st.drawing) st.store.release(was.slot);
  if (st.drawing) return st.drawing;
  const w = plan.queue.find(q => !q.held && q.ready);
  if (!w) return null;
  const evicted = st.store.counts().evicted, slot = st.store.take(w.at, w.version, plateRank(st.grid!, plan.sc, p => st.store.best(p) !== null), w.aside, spares(st, plan));
  if (slot === null) return null;
  spend(BOOK.evicted, st.store.counts().evicted - evicted);
  return (st.drawing = new PlateDrawing(slot, w.at, w.version));
}

/** Draw plates of the plan, in its order, as much as the budget allows for one job (the plate in hand first): a plate is begun, then its marks' cells are decided (each costs `JobBudget.cellPx` pixels
 * of the job's, at least one row of cells), then its rows drawn with what the job has left, so a plate's decision and its first rows are one job. The plates made whole by it; null where nothing was done
 * (nothing wanted is ready, every slot holds a plate of less reach, or a program is not made yet). */
function platesJob(st: MapState, gpu: HeldGpu, plan: Plan): { whole: Job['whole']; cost: Sent } | null {
  const ps = plateState(st);
  if (!ps) return null;
  const whole: Job['whole'] = [], cellPx = st.budget.cellPx();
  const speed = pace(st);
  let left = st.budget.units('plate', speed), used = 0, drawn = 0, cells = 0;
  while (left >= PLATE_SIDE) {
    const d = inHandOf(st, plan);
    if (!d) break;
    if (!d.begun) {
      const version = st.versions.of(d.version)!;
      if (!startPlate(ps, gpu, d, momentOf(version), version, t => squaresRank(ps.grid, plan.sc, tileSquares(ps.grid, t)))) break;
    }
    if (!d.decided) {
      const done = decidePlate(ps, gpu, d, left / cellPx);
      cells += done; left -= done * cellPx; used += done * cellPx;
      if (!d.decided) break;
      continue;
    }
    const rows = Math.min(PLATE_SIDE - d.rows, Math.floor(left / PLATE_SIDE));
    if (!drawPlate(ps, gpu, d, rows)) break;
    left -= rows * PLATE_SIDE; used += rows * PLATE_SIDE; drawn += rows * PLATE_SIDE;
    if (d.rows === PLATE_SIDE) { whole.push({ slot: d.slot, at: d.at, version: d.version }); st.drawing = null; }
  }
  if (used === 0) return null;
  spend(BOOK.plateMp, drawn); spend(BOOK.units.decide, cells);
  return { whole, cost: st.budget.sent('plate', used, speed) };
}
