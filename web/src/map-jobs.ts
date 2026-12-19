// Choose one supporting job from the current view's dependencies and the work waiting for a turn.
import { notMade, type Fence, type HeldGpu } from './gpu';
import { waterWithin, type Sent } from './job-budget';
import { BOOK, spend } from './cost';
import { detailUpload, detailWaiting } from './detail';
import { PLATE_SIDE, type PlateAt } from './plate-grid';
import { inHand } from './plate-queue';
import { PlateDrawing, decidePlate, drawPlate, plateState, startPlate } from './plate-draw';
import { readClasses, readWindow } from './map-readback';
import { pace } from './map-camera';
import { type MapState } from './map-state';
import { type Candidate, type JobKind } from './map-order';
import { plateInView, immediatePlate, squaresInView } from './plate-choice';
import { placeKey } from './plate-store';
import { behind, momentOf } from './map-version';
import { waterLive } from './map-clock';
import { BEAT_EARLY } from './ticks';
import { type Plan, plateRank, spares } from './map-plan';
import { squaresRank } from './plate-rank';
import { tileSquares } from './tree-tiles';

/** A job sent: what it is, the fence behind it, the frame it was sent at, and the plates it made whole (they show from the frame
 * its fence is seen at). */
export interface Job { kind: JobKind; fence: Fence; frame: number; whole: { slot: number; at: PlateAt; version: number }[]; cost: Sent | null; visible?: boolean; sawBusy?: boolean }

/** Look at the fence of the job in flight (`HeldGpu.tick` looked at it): where it landed, its plates are whole, and the card's
 * time for it moves the budget's share (job-budget.ts `JobBudget`). Whether one landed. */
export function landJob(st: MapState): boolean {
  const job = st.job;
  if (!job) return false;
  spend(BOOK.fences, 1);
  if (!job.fence.landed()) { job.sawBusy = true; return false; }
  st.job = null;
  spend(BOOK.landed[Math.min(Math.max(st.frames - job.frame, 1), BOOK.landed.length) - 1], 1);
  const ms = job.fence.ms();
  spend(BOOK.frame.fence, ms);
  spend('fence map ' + job.kind + ' ms', ms);
  spend('fence map ' + job.kind + ' n', 1);
  if (job.cost) {
    const pressure = st.budget.landed(job.cost, ms, !!job.sawBusy);
    if (job.kind === 'beat') st.beat.pace.time(pressure, performance.now());
  }
  const shown = st.versions.shown, g = st.grid;
  for (const { slot, at, version } of job.whole) {
    const s = st.store.slot(slot);
    if (!s || s.version !== version || placeKey(s.at) !== placeKey(at)) continue;
    if (!st.versions.of(version) || (shown && g && behind(g, { at, version }, shown))) st.store.release(slot);
    else st.store.whole(slot, at, version);
  }
  // An incoming plate may complete a shared source during a fade before the swap.
  if (job.whole.length && st.versions.fading()) st.focusRevision = -1;
  if (job.whole.length || job.kind === 'ground' || job.kind === 'detail') st.planDue = true;
  if (job.kind === 'animals' || job.kind === 'detail' || (job.kind === 'ground' && job.visible) ||
    (g && st.plan && job.whole.some(p => plateInView(g, st.plan!.sc, p.at) && p.version === shown?.id))) st.dirty = true;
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

/** Read the player's question first, then ready visible plates or their ground, then the work outside the view. */
const PRIORITY = { read: 0, visiblePlate: 1, visibleGround: 2, plate: 3, ground: 4, detail: 5, animals: 6, beat: 7 };

export function sendJob(st: MapState, gpu: HeldGpu): Job | null {
  const { plan, grid, land } = st, candidates: Candidate[] = [];
  const ground = grid && plan ? land?.tiles.uploadChoice(t =>
    plan.visibleGround.has(placeKey(t)) || squaresInView(grid, plan.sc, tileSquares(grid, t))) : null;
  const plate = plan && nextPlate(st, plan);
  if (st.asked.length || st.windowAsk) candidates.push({ kind: 'readback', priority: PRIORITY.read });
  if (plate && grid && plan) {
    const visible = neededNow(st, plan, plate.at);
    candidates.push({ kind: 'plate', priority: visible ? PRIORITY.visiblePlate : PRIORITY.plate });
  } else if (st.drawing) {
    st.store.release(st.drawing.slot);
    st.drawing = null;
  }
  if (ground) candidates.push({ kind: 'ground', priority: ground.visible ? PRIORITY.visibleGround : PRIORITY.ground });
  if (detailWaiting()) candidates.push({ kind: 'detail', priority: PRIORITY.detail });
  if (st.live.toSend()) candidates.push({ kind: 'animals', priority: PRIORITY.animals });
  if (plan && st.beat.pending) candidates.push({ kind: 'beat', priority: PRIORITY.beat });
  if (!candidates.length) return null;
  gpu.begin();
  return st.support.send(candidates, kind => {
    const run = () => {
      const job = runJob(st, gpu, kind, ground?.layer);
      if (job && kind === 'ground') job.visible = ground?.visible;
      return job;
    };
    return kind === 'readback' ? run() : gpu.sample('map ' + kind, run, (job, ms) => {
      if (job?.cost) st.budget.measured(job.cost, ms);
    });
  });
}

function runJob(st: MapState, gpu: HeldGpu, kind: JobKind, layer?: number): Job | null {
  const began = performance.now(), speed = pace(st), plan = st.plan;
  switch (kind) {
    case 'readback': {
      const read = readJob(st, gpu);
      if (!read) return null;
      let finished: number | null = null;
      const marked = () => { finished = performance.now(); };
      const done = read.then(marked, error => { marked(); reportError(error); });
      // The read already submitted its own fence. Retire the job once the GPU data is copied.
      const fence = { landed: () => finished !== null, ms: () => (finished ?? performance.now()) - began, done: () => done };
      return sentJob(st, fence, began, kind);
    }
    case 'plate': {
      const plate = plan && platesJob(st, gpu, plan);
      return plate ? sentJob(st, gpu.submit(), began, kind, plate.whole, plate.cost) : null;
    }
    case 'beat': {
      const beat = beatJob(st, gpu);
      return beat ? sentJob(st, gpu.submit(), began, kind, [], beat) : null;
    }
    default: {
      const units = kind === 'ground' ? st.land!.tiles.upload(gpu, layer)
        : kind === 'detail' ? detailUpload(st.budget.units(kind, speed))
        : st.live.upload(gpu, st.budget.units(kind, speed));
      return units > 0 ? sentJob(st, gpu.submit(), began, kind, [], st.budget.sent(kind, units, speed)) : null;
    }
  }
}

/** After four steps, age outranks area so a small visible stream cannot starve. */
const WATER_PRIORITY_STEPS = 4;

/** Light the moving water of the plates in view whose light is older than a step of the beat (beat.ts), the most visible or overdue first, as many as
 * the budget's pixels allow: one job. The job sent, null where none was. The beat stops where the page is hidden, no moving water is
 * in view or the card cannot keep up (`waterLive`). */
function beatJob(st: MapState, gpu: HeldGpu): Sent | null {
  if (!st.beat.pending) return null;
  st.beat.pending = false;
  if (!waterLive(st)) return null;
  const now = performance.now(), step = (BEAT_EARLY * 1000) / st.beat.pace.fpsAt(st.cellM / st.cam.s), speed = pace(st), asked = st.budget.units('beat', speed);
  const limit = st.gesture.size ? Math.min(asked, PLATE_SIDE ** 2) : asked;
  const px = lightWater(st, gpu, slot => now - (st.beat.litAtSlot(slot) ?? -Infinity) >= step, limit);
  if (px > 0) st.dirty = true;
  return px > 0 ? st.budget.sent('beat', px, speed) : null;
}

/** Light the plates in view that hold moving water and that `due` names, the most visible or overdue first, at the real time now, up to `limit`
 * pixels (one plate at least). The pixels lit. */
export function lightWater(st: MapState, gpu: HeldGpu, due: (slot: number) => boolean, limit: number): number {
  const { arrays, land, beat, versions } = st, shown = versions.shown, g = st.grid;
  if (!arrays || !land || !g || !shown) return 0;
  const age = (slot: number) => beat.litAtSlot(slot) ?? -Infinity;
  const impact = beat.visible;
  const water = [...impact.keys()].filter(slot => slot >= 0 && arrays.water(slot) !== null && due(slot));
  const now = performance.now(), maxAge = WATER_PRIORITY_STEPS * 1000 / st.beat.pace.fpsAt(st.cellM / st.cam.s);
  let used = 0;
  for (const slot of waterWithin(water, age, slot => impact.get(slot)!, now, maxAge, PLATE_SIDE ** 2, limit)) {
    if (beat.light(gpu, land, arrays, slot, arrays.takeLit(slot, st.frames), st.cellM)) used += PLATE_SIDE ** 2;
    else { arrays.dropLit(slot); break; }
  }
  return used;
}

/** A read asked for: the map's classes or a ground window, drawn and handed to the card to read back. Whether one was sent. */
function readJob(st: MapState, gpu: HeldGpu): Promise<void> | null {
  const squares = st.asked.length ? st.squaresOf(st.mapOf) : null;
  if (squares && !notMade(gpu, ['class']).length) return readClasses(st, gpu, squares);
  return st.windowAsk ? readWindow(st, gpu) : null;
}

function neededNow(st: MapState, plan: Plan, at: PlateAt): boolean {
  return immediatePlate(st.grid!, plan.sc, at, plan.mirror.has(placeKey(at)));
}

/** Resume a wanted slice unless ready visible work takes precedence over speculative work. */
function nextPlate(st: MapState, plan: Plan, whole?: Job['whole']): PlateDrawing | Plan['queue'][number] | null {
  const hand = inHand(st.drawing, plan.queue, st.versions.alive());
  if (hand && neededNow(st, plan, hand.at)) return hand;
  let first: Plan['queue'][number] | null = null;
  for (const q of plan.queue) {
    if (q.held || !q.ready || whole?.some(p => p.version === q.version && placeKey(p.at) === placeKey(q.at))) continue;
    if (neededNow(st, plan, q.at)) return q;
    first ??= q;
  }
  return hand ?? first;
}

/** Get a slot for the next plate. Keep only one unfinished slice. */
function inHandOf(st: MapState, plan: Plan, whole: Job['whole'], speed: number): PlateDrawing | null {
  const w = nextPlate(st, plan, whole);
  // Admission precedes eviction. A prediction that cannot run must not displace a usable layer.
  if (w && !neededNow(st, plan, w.at) && !st.budget.speculate(`plate:${st.frames}`, st.budget.targetMs(speed), performance.now())) return null;
  if (w instanceof PlateDrawing) return w;
  if (st.drawing) {
    st.store.release(st.drawing.slot);
    st.drawing = null;
  }
  if (!w) return null;
  const evicted = st.store.counts().evicted, slot = st.store.take(w.at, w.version, plateRank(st.grid!, plan.sc, p => st.store.best(p) !== null), w.aside, spares(st, plan));
  if (slot === null) return null;
  spend(BOOK.evicted, st.store.counts().evicted - evicted);
  const dependencies = plan.dependencies.get(placeKey(w.at));
  if (dependencies) st.land!.tiles.delivery.builtPlate(st.store.slot(slot)!, dependencies);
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
    const d = inHandOf(st, plan, whole, speed);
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
