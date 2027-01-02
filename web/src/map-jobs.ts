// The frame's one batch: the uploads that wait, plates, and a read asked for. The screen joins it where one is due
// (map-frame.ts), and one fence is behind it all. The next is made once that fence is seen (`landBatch`): the card sizes its
// plates by when batches land (job-budget.ts `JobBudget.room`), the page's thread sizes its copies by the clock, and the order
// of the plan and of the ground's demand alone says what goes first.
import { notMade, type Fence, type HeldGpu } from './gpu';
import { BOOK, spend } from './cost';
import { detailUpload } from './detail';
import { PLATE_SIDE, type Grid, type PlateAt, plateRect } from './plate-grid';
import { inHand } from './plate-queue';
import { PlateDrawing, decidePlate, drawPlate, plateState, startPlate } from './plate-draw';
import { DECIDED_CELL_PX } from './deciding';
import { framesFirst } from './job-budget';
import { readClasses, readWindow } from './map-readback';
import { pace } from './map-camera';
import { type MapState } from './map-state';
import { plateInView, immediatePlate, squaresInView } from './plate-choice';
import { type Slot, placeKey } from './plate-store';
import { between } from './between';
import { monthTurn } from './map-season';
import { behind, momentOf } from './map-version';
import { type Plan, lacking, plateRank, spares } from './map-plan';
import { type BatchNote, slowBatch } from './batch-log';
import { squaresRank } from './plate-rank';
import { tileSquares } from './tree-tiles';
import { waterLive } from './map-clock';

/** The work a batch is counted by (`BOOK.jobs`). */
export type JobKind = 'plate' | 'ground' | 'detail' | 'animals' | 'readback';
/** A plate a batch drew to its last row: it shows once the batch's fence is seen. */
export interface Made { slot: number; at: PlateAt; version: number }
/** Plate pixels of one plate drawn in a batch: of which version, whether aside (else in place of the plate kept), and whether they made it whole (read by look/hits.mjs). */
export interface Drew { version: number; aside: boolean; px: number; whole: boolean }
/** What a batch holds besides the screen: whether its plates are awaited and the least plate pixels it may hold (job-budget.ts), its plate pixels (a decided cell counts the pixels it draws), the plates made whole, the kinds of work sent and whether ground in view went up;
 * and for the log (batch-log.ts) the pixels drawn into plates, the plates begun and how many of them as a copy, the cells of marks decided, and the ground tiles and bytes sent; `draws` says which plates the pixels went to. */
export interface Work { awaited: boolean; zoomingWater: boolean; least: number; px: number; whole: Made[]; kinds: JobKind[]; groundSeen: boolean; drawn: number; begun: number; copied: number; cells: number; tiles: number; groundBytes: number; draws: Drew[] }
/** The batch in flight: its work, its fence, the frame and time it was sent at, the ms it may take to land, the ms its frame is in time within, the ms the page's thread took to make it (its wait in the submit is the card's time), whether it holds a screen, and the log's note of it. */
export interface Batch extends Work { fence: Fence; frame: number; at: number; allowed: number; due: number; thread: number; screen: boolean; note: BatchNote }

/** A plate with this few rows left after a batch's share of it is finished in that batch, and none is begun with less room. */
const SLIVER_ROWS = 8;
/** Close terrain in metres per CSS pixel, where the banks and their vegetation resolve. */
const WATER_DETAIL_M_PX = 2;
/** What a plate begun as a copy adds to a batch besides its part, counted as drawn pixels: the copy of its layers and the passes it starts. So a batch of many small parts stays about as long as one of whole plates. */
const COPIED_PX = 16 * PLATE_SIDE;

/** Make the steps of the month's frame until the target of the mode is spent, at the frame's start (month-stage.ts). */
export function monthStep(st: MapState): void {
  if (!st.month.running()) return;
  const began = performance.now(), squares = st.month.run(st.budget.targetMs(pace(st)));
  if (squares === 0) return;
  spend(BOOK.units.month, squares); spend(BOOK.month.steps, performance.now() - began);
  st.invalidate();
}

/** Send the work that waits in the frame of `now`, at the camera's speed `speed`, without its fence (the caller places the batch's one). A read asked for keeps a promise of its own and is no part of what the batch waits for. */
export function sendWork(st: MapState, gpu: HeldGpu, speed: number, now: number): Work {
  const { soft, far } = lacking(st);
  const overdue = monthTurn(false, st.versions.waited(between.epoch, now));
  const first = framesFirst(speed, far, overdue);
  // A costly river screen and its incoming plates share one fence. Once the
  // water clock has backed off, give refinements the regular frame deadline.
  // Leave startup, overdue months and cards keeping up at 30 Hz alone.
  const beat = st.beat;
  const pressured = !overdue && !!st.submittedView && beat.visible.size > 0 &&
    st.cellM / st.cam.s < WATER_DETAIL_M_PX && (beat.pace.fps() < 30 || beat.pace.stopped(now));
  const zoomingWater = pressured && st.cam.s !== st.submittedView!.s;
  const awaited = soft > 0 && !pressured;
  const floor = st.budget.least(soft > 0, first);
  // Still finish a plate at rest. During a zoom allow the existing row
  // slicer to yield between uploads, even on a very soft frame.
  const least = zoomingWater ? st.budget.least(false, first) : pressured ? Math.min(floor, PLATE_SIDE ** 2) : floor;
  const work: Work = { awaited, zoomingWater, least, px: 0, whole: [], kinds: [], groundSeen: false, drawn: 0, begun: 0, copied: 0, cells: 0, tiles: 0, groundBytes: 0, draws: [] };
  gpu.begin();
  uploads(st, gpu, speed, work);
  const began = performance.now(), read = readJob(st, gpu);
  if (read) { read.catch(error => reportError(error)); sent('readback', began); }
  if (st.plan) drawPlates(st, gpu, st.plan, speed, work);
  return work;
}

/** Count a kind of work sent, and the ms of the page's thread since `began` spent on it. */
function sent(kind: JobKind, began: number): void {
  spend(BOOK.jobs[kind], 1);
  spend(BOOK.sendMs[kind], performance.now() - began);
}

/** The copies the page's thread makes: a piece of each kind that waits, then more while the time of a step lasts, the ground first (in view before ahead). */
function uploads(st: MapState, gpu: HeldGpu, speed: number, work: Work): void {
  const began = performance.now(), target = st.budget.targetMs(speed);
  const kinds = [['ground', () => groundPiece(st, gpu, work)], ['detail', () => detailUpload(1)], ['animals', () => st.live.upload(gpu, 1)]] as const;
  for (let round = 0, more = true; more; round++) {
    more = false;
    for (const [kind, send] of kinds) {
      if (round && performance.now() - began >= target) return;
      const at = performance.now(), bytes = send();
      if (!bytes) continue;
      more = true;
      spend(BOOK.units[kind], bytes);
      if (work.kinds.includes(kind)) spend(BOOK.sendMs[kind], performance.now() - at);
      else { work.kinds.push(kind); sent(kind, at); }
    }
  }
}

/** Send one ground tile: those in view, then the rest (ground.ts `uploadChoice`). The bytes (0: none waits). */
function groundPiece(st: MapState, gpu: HeldGpu, work: Work): number {
  const { plan, grid, land } = st;
  if (!grid || !plan || !land) return 0;
  const next = land.tiles.uploadChoice(t => plan.visibleGround.has(placeKey(t)) || squaresInView(grid, plan.sc, tileSquares(grid, t)));
  const bytes = next ? land.tiles.upload(gpu, next.layer) : 0;
  if (bytes) { work.groundSeen ||= next!.visible; work.tiles++; work.groundBytes += bytes; spend('ground batch tiles', 1); }
  return bytes;
}

/** Look at the fence of the batch in flight (`HeldGpu.tick` looked at it) at the frame of `now`: where it landed, its plates are whole, its screen is shown and the card's time for it moves the room (job-budget.ts). Whether one landed. */
export function landBatch(st: MapState, now: number): boolean {
  const batch = st.sent;
  if (!batch) return false;
  spend(BOOK.fences, 1);
  if (!batch.fence.landed()) return false;
  st.sent = null;
  timeBatch(st, batch, now);
  if (batch.screen) screenLanded(st, batch, now);
  wholePlates(st, batch);
  const { kinds, whole, groundSeen } = batch, shown = st.versions.shown, g = st.grid;
  // An incoming plate may complete a shared source during a fade before the swap.
  if (whole.length && st.versions.fading()) st.focusRevision = -1;
  if (whole.length || kinds.includes('ground') || kinds.includes('detail')) st.planDue = true;
  if (kinds.includes('animals') || kinds.includes('detail') || groundSeen ||
    (g && st.plan && whole.some(p => plateInView(g, st.plan!.sc, p.at) && p.version === shown?.id))) st.dirty = true;
  return true;
}

/** How long the batch took, for the room and the log. */
function timeBatch(st: MapState, batch: Batch, now: number): void {
  const ms = now - batch.at, late = st.budget.landed(batch.px, ms, batch.allowed, batch.thread, batch.screen);
  slowBatch(batch, ms);
  // (A batch the page's thread took most of says nothing of the card.)
  if (batch.thread <= ms / 2) st.live.budget.landed(ms > batch.due, batch.px > batch.least, st.live.playing, now);
  if (batch.kinds.length) spend(BOOK.landed[Math.min(Math.max(st.frames - batch.frame, 1), BOOK.landed.length) - 1], 1);
  if (batch.px) {
    spend(BOOK.batch.landed, 1); spend(BOOK.batch.ms, ms);
    if (late) spend(BOOK.batch.late, 1);
  }
  const fence = batch.fence.ms();
  spend(BOOK.frame.fence, fence);
  spend('fence map batch ms', fence);
  spend('fence map batch n', 1);
}

/** The screen of the batch is shown: the water's pace and the diagnostics hear how long it took. */
function screenLanded(st: MapState, batch: Batch, now: number): void {
  const elapsed = batch.fence.ms();
  if (st.beat.composeMs !== null) {
    st.landedComposition = st.composed;
    st.beat.screens.landed(now, st.beat.composeMs, st.beat.submitMs, elapsed);
  }
  // Count a submitted screen once, regardless of how many polls waited for it.
  st.beat.pace.pressure(now, st.beat.visible.size > 0 && waterLive(st), st.beat.submitMs, elapsed,
    st.cellM / (st.submittedView?.s ?? st.cam.s), st.beat.composeMs);
  spend('fence map screen ms', elapsed);
  spend('fence map screen n', 1);
}

/** The batch's plates are whole, or let go where their slot was taken, their version is gone or what they show is behind the one shown. */
function wholePlates(st: MapState, batch: Batch): void {
  const shown = st.versions.shown, g = st.grid;
  for (const { slot, at, version } of batch.whole) {
    const s = st.store.slot(slot);
    if (!s || s.version !== version || placeKey(s.at) !== placeKey(at)) continue;
    const of = st.versions.of(version);
    // (A plate due whole holds nothing of what it was drawn for. One due in part shows, and is drawn again from itself. A version of places keeps a plate drawn aside either way: `freshSlot`.)
    if ((dueWhole(g, s) && !(s.aside && of?.boxes)) || !of || (shown && g && behind(g, { at, version }, shown))) st.store.release(slot);
    else st.store.whole(slot, at, version);
  }
}

/** Whether all of the plate in slot `s` is out of date. */
function dueWhole(g: Grid | null, s: Slot): boolean {
  if (!g || !s.due) return false;
  const rect = plateRect(g, s.at);
  return s.due.every((v, i) => v === rect[i]);
}

/** A read asked for: the map's classes or a ground window, drawn and handed to the card to read back; its promise (null: none was drawn). */
function readJob(st: MapState, gpu: HeldGpu): Promise<void> | null {
  const squares = st.asked.length ? st.squaresOf(st.mapOf) : null;
  if (squares && !notMade(gpu, ['class']).length) return readClasses(st, gpu, squares);
  return st.windowAsk ? readWindow(st, gpu) : null;
}

function neededNow(st: MapState, plan: Plan, at: PlateAt): boolean {
  return immediatePlate(st.grid!, plan.sc, at, plan.mirror.has(placeKey(at)));
}

/** The plate to draw next, not among those of `whole`: the slice in hand, unless it is ahead of the view and a plate in view is ready; else the first ready of the queue. */
function nextPlate(st: MapState, plan: Plan, whole: Made[]): PlateDrawing | Plan['queue'][number] | null {
  const hand = inHand(st.drawing, plan.queue, st.versions.alive());
  if (hand && neededNow(st, plan, hand.at)) return hand;
  let first: Plan['queue'][number] | null = null;
  for (const q of plan.queue) {
    if (q.held || !q.ready || whole.some(p => p.version === q.version && placeKey(p.at) === placeKey(q.at))) continue;
    if (neededNow(st, plan, q.at)) return q;
    first ??= q;
  }
  return hand ?? first;
}

/** Get a slot for the next plate. Keep only one unfinished slice. */
function inHandOf(st: MapState, plan: Plan, whole: Made[]): PlateDrawing | null {
  const w = nextPlate(st, plan, whole);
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
  if (dependencies) {
    const taken = st.store.slot(slot)!;
    taken.ground = dependencies;
    st.land!.tiles.delivery.builtPlate(taken, dependencies);
  }
  return (st.drawing = new PlateDrawing(slot, w.at, w.version));
}

/** Count `px` pixels drawn into the plate in hand `d` in the batch's account. */
function drew(st: MapState, work: Work, d: PlateDrawing, px: number, whole: boolean): void {
  work.px += px;
  work.draws.push({ version: d.version, aside: st.store.slot(d.slot)!.aside, px, whole });
}

/** Draw plates of the plan, in its order, as many as the room holds (the plate in hand first): a plate is begun (copied, where it can start from the one before: `COPIED_PX`), then its marks' cells are decided (each draws `DECIDED_CELL_PX` pixels, at least one row of cells), then the rows of its part drawn with what room is left. A slot that cannot be had, a program not made and the page's thread at its step's target each end it. */
function drawPlates(st: MapState, gpu: HeldGpu, plan: Plan, speed: number, work: Work): void {
  const ps = plateState(st);
  if (!ps) return;
  const began = performance.now(), target = st.budget.targetMs(speed);
  const held = st.budget.holds(work.least);
  // The previous view can have left room for eight cheap distant plates.
  const room = work.zoomingWater ? Math.min(held, PLATE_SIDE ** 2) : held;
  while (room - work.px >= PLATE_SIDE) {
    // (The first plate of a batch is drawn past its beginning, however long that took.)
    if ((work.drawn || work.cells) && performance.now() - began >= target) break;
    if (work.whole.length && !st.drawing && room - work.px < SLIVER_ROWS * PLATE_SIDE) break;
    const d = inHandOf(st, plan, work.whole);
    if (!d) break;
    if (!d.begun) {
      const version = st.versions.of(d.version)!;
      if (!startPlate(ps, gpu, d, momentOf(version), version, t => squaresRank(ps.grid, plan.sc, tileSquares(ps.grid, t)))) break;
      work.begun++;
      if (d.copied) { work.copied++; drew(st, work, d, COPIED_PX, false); continue; }
    }
    if (!d.decided) {
      const done = decidePlate(ps, gpu, d, (room - work.px) / DECIDED_CELL_PX);
      work.cells += done; drew(st, work, d, done * DECIDED_CELL_PX, false);
      if (!d.decided) break;
      continue;
    }
    const [, , width, height] = d.part, left = height - d.rows, fit = Math.floor((room - work.px) / Math.max(width, 1));
    const rows = left - fit <= SLIVER_ROWS ? left : fit;
    if (rows && !drawPlate(ps, gpu, d, rows)) break;
    drew(st, work, d, rows * width, d.rows === height); work.drawn += rows * width;
    if (d.rows === height) { work.whole.push({ slot: d.slot, at: d.at, version: d.version }); st.drawing = null; }
  }
  if (!work.px) return;
  work.kinds.push('plate'); sent('plate', began);
  spend(BOOK.plateMp, work.drawn); spend(BOOK.units.plate, work.px); spend(BOOK.units.decide, work.cells);
}
