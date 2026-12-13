// The one job in flight: what the card is given between two composed frames. A job is one submission followed by one fence: a
// slice of plates (rows, drawn by plate-draw.ts), one ground tile sent, some layers of the ground's detail sent, a read of the
// map's classes or of a ground window, or a program made. The next is sent only once the fence of the last was seen (at the start
// of a frame, `landJob`), so a frame composed behind a job waits for it alone, and no timer polls the card.
import type { HeldGpu } from './gpu';
import { oldestWithin, type Sent } from './job-budget';
import { BOOK, spend } from './cost';
import { between } from './between';
import { detailSide, detailUpload, detailWaiting } from './detail';
import { PLATE_SIDE, type PlateAt } from './plate-grid';
import { inHand } from './plate-queue';
import { PlateDrawing, drawPlate, plateState } from './plate-draw';
import { readClasses, readWindow } from './map-readback';
import { MOVE_REST_MS } from './map-camera';
import { type MapState } from './map-state';
import { drawShare } from './map-version';
import { waterLive } from './map-clock';
import { cellsOf } from './map-compose';
import { BEAT_EARLY } from './ticks';
import type { Plan } from './map-plan';
import type { Screen } from './plate-choice';

/** What a job holds: plates (`slices`), the light of plates' moving water, ground tiles, layers of the detail, the animals' sprites, a read, or a program. */
export type JobKind = 'plate' | 'beat' | 'ground' | 'detail' | 'animals' | 'readback' | 'program';

/** A job sent: what it is, the fence behind it, the frame it was sent at, and the plates it made whole (they show from the frame
 * its fence is seen at). */
export interface Job { kind: JobKind; fence: { landed(): boolean; ms(): number }; frame: number; whole: { slot: number; at: PlateAt }[]; cost: Sent | null }

/** Whether the view moves: a pointer is down on the map or it moved within `MOVE_REST_MS`. */
export function moving(st: MapState): boolean { return st.gesture.size > 0 || performance.now() - st.movedAt < MOVE_REST_MS; }

/** Look at the fence of the job in flight (`HeldGpu.tick` looked at it): where it landed, its plates are whole, and the card's
 * time for it is learned (job-budget.ts `JobBudget`). Whether one landed. */
export function landJob(st: MapState): boolean {
  const job = st.job;
  if (!job) return false;
  spend(BOOK.fences, 1);
  if (!job.fence.landed()) return false;
  st.job = null;
  spend(BOOK.landed[Math.min(Math.max(st.frames - job.frame, 1), BOOK.landed.length) - 1], 1);
  if (job.cost) { const ms = job.fence.ms(); spend(BOOK.frame.fence, ms); st.budget.landed(job.cost, ms); }
  for (const { slot } of job.whole) st.store.whole(slot);
  st.dirty = st.planDue = true;
  return true;
}

/** The job `kind` sent: its fence behind all that was sent so far, and the ms of the page's thread since `began` spent making it. */
function sentJob(st: MapState, gpu: HeldGpu, began: number, kind: JobKind, whole: Job['whole'] = [], cost: Sent | null = null, fence = gpu.job()): Job {
  spend(BOOK.jobs[kind], 1);
  spend(BOOK.sendMs[kind], performance.now() - began);
  if (cost) { cost.thread = performance.now() - began; spend(BOOK.units[cost.work], cost.units); }
  return { kind, fence, frame: st.frames, whole, cost };
}

/** Make the steps of the month's frame until the target of the mode is spent, at the frame's start (month-stage.ts). */
export function monthStep(st: MapState): void {
  if (!st.month.running()) return;
  const began = performance.now(), squares = st.month.run(st.budget.targetMs(moving(st)));
  if (squares === 0) return;
  spend(BOOK.units.month, squares); spend(BOOK.month.steps, performance.now() - began);
  st.invalidate();
}

/** Send the job of uploads the frame may, at its start, after the job before landed: the ground tiles that came, else the detail's layers, else the animals' sprites. The two write
 * textures the screen's draws read, and a write to a texture the card is still reading waits for it: at the frame's start the card has finished all
 * that was sent before the last job's fence, which is behind the last composed frame. Null where there is nothing to send. */
export function sendUpload(st: MapState, gpu: HeldGpu): Job | null {
  const began = performance.now(), bytes = (work: 'ground' | 'detail' | 'animals', send: (limit: number) => number): Job | null => {
    const asked = st.budget.units(work, 0, moving(st)), units = send(asked);
    if (units === 0) return null;
    gpu.submit();
    return sentJob(st, gpu, began, work, [], st.budget.sent(work, 0, units, asked, moving(st)));
  };
  gpu.begin();
  return (st.land && bytes('ground', limit => st.land!.tiles.upload(gpu, limit))) || (detailWaiting() ? bytes('detail', detailUpload) : null) || (st.live.toSend() ? bytes('animals', limit => st.live.upload(gpu, limit)) : null);
}

/** Send the job of draws the frame may, after the screen was composed: a read asked for, the plates the plan wants (the cover first), the light of the moving
 * water, a program asked for (not while the view moves). Null where there is nothing to send. */
export function sendDraw(st: MapState, gpu: HeldGpu, plan: Plan | null): Job | null {
  const began = performance.now();
  gpu.begin();
  if (readJob(st, gpu)) { gpu.submit(); return sentJob(st, gpu, began, 'readback'); }
  const plates = plan && platesJob(st, gpu, plan);
  if (plates) { gpu.submit(); return sentJob(st, gpu, began, 'plate', plates.whole, plates.cost); }
  const beat = plan && beatJob(st, gpu, plan);
  if (beat) { gpu.submit(); return sentJob(st, gpu, began, 'beat', [], beat); }
  let name = moving(st) ? undefined : st.warming.shift();
  while (name !== undefined && gpu.ready(name)) name = st.warming.shift();
  if (name !== undefined) { gpu.warm(name); return sentJob(st, gpu, began, 'program', [], null, { landed: () => gpu.ready(name), ms: () => 0 }); }
  return null;
}

/** Light the moving water of the plates in view whose light is older than a step of the beat (beat.ts), the oldest first, as many as
 * the budget's pixels allow: one job. The job sent, null where none was. The beat stops where the page is hidden, no moving water is
 * in view or the card cannot keep up (`waterLive`). */
function beatJob(st: MapState, gpu: HeldGpu, plan: Plan): Sent | null {
  if (!waterLive(st)) return null;
  const now = performance.now(), step = (BEAT_EARLY * 1000) / st.beat.pace.fps(), asked = st.budget.units('beat', 0, moving(st));
  const px = lightWater(st, gpu, plan.sc, slot => now - (st.beat.litAtSlot(slot) ?? -Infinity) >= step, asked);
  return px > 0 ? st.budget.sent('beat', 0, px, asked, moving(st)) : null;
}

/** Light the plates in view that hold moving water and that `due` names, the oldest light first, at the real time now, up to `limit`
 * pixels (one plate at least). The pixels lit. */
export function lightWater(st: MapState, gpu: HeldGpu, sc: Screen, due: (slot: number) => boolean, limit: number): number {
  const { arrays, land, beat, versions } = st, shown = versions.shown, g = st.grid;
  if (!arrays || !land || !g || !shown) return 0;
  const age = (slot: number) => beat.litAtSlot(slot) ?? -Infinity;
  const water = [...new Set(cellsOf(st, g, sc, shown.id).map(c => c.fine.slot))].filter(slot => arrays.water(slot) !== null && due(slot));
  let used = 0;
  for (const slot of oldestWithin(water, age, PLATE_SIDE ** 2, limit)) {
    if (beat.light(gpu, land, arrays, slot, arrays.takeLit(slot, st.frames), st.cellM)) used += PLATE_SIDE ** 2;
    else { arrays.dropLit(slot); break; }
  }
  return used;
}

/** A read asked for: the map's classes or a ground window, drawn and handed to the card to read back. Whether one was sent. */
function readJob(st: MapState, gpu: HeldGpu): boolean {
  if (st.asked.length && st.squares()) { readClasses(st, gpu, st.squares()!); return true; }
  return st.windowAsk !== null && readWindow(st, gpu);
}

/** Draw plates of the plan, in its order, as many rows as the budget allows for one job (the plate in hand first). The plates
 * made whole by it; null where none was drawn (nothing wanted is ready, every slot is pinned, or a program is not made yet). */
function platesJob(st: MapState, gpu: HeldGpu, plan: Plan): { whole: Job['whole']; cost: Sent } | null {
  const ps = plateState(st);
  if (!ps) return null;
  st.drawing = inHand(st.drawing, plan.queue, st.versions.alive());
  const queue = plan.queue.filter(w => !w.held && w.ready && !(st.drawing && st.drawing.version === w.version && st.drawing.at.depth === w.at.depth && st.drawing.at.x === w.at.x && st.drawing.at.y === w.at.y));
  if (!st.drawing && !queue.length) return null;
  const depth = st.drawing?.at.depth ?? queue[0].at.depth, whole: Job['whole'] = [];
  const asked = st.budget.units('plate', depth, moving(st));
  let left = asked, used = 0;
  while (left >= PLATE_SIDE) {
    if (!st.drawing) {
      const w = queue.shift();
      if (!w) break;
      const evicted = st.store.counts().evicted, slot = st.store.take(w.at, w.version, detailSide(), st.frames);
      if (slot === null) break;
      spend(BOOK.evicted, st.store.counts().evicted - evicted);
      st.drawing = new PlateDrawing(slot, w.at, w.version);
    }
    const d = st.drawing, rows = Math.min(PLATE_SIDE - d.rows, Math.floor(left / PLATE_SIDE)), version = st.versions.shown?.id === d.version ? st.versions.shown : st.versions.pending!;
    if (!drawPlate(ps, gpu, d, rows, between.at(drawShare(version), version.fireMs), version.cover, version.land)) break;
    left -= rows * PLATE_SIDE; used += rows * PLATE_SIDE;
    if (d.rows === PLATE_SIDE) { whole.push({ slot: d.slot, at: d.at }); st.drawing = null; }
  }
  if (used === 0) return null;
  spend(BOOK.plateMp, used);
  return { whole, cost: st.budget.sent('plate', depth, used, asked, moving(st)) };
}
