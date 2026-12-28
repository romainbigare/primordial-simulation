// The frame the world's worker posts (worker.ts): the core's state as bytes for the page, and what the worker measures of
// its own work (the months it steps and the time they take, the stages of its jobs, the frames it makes).
import { bytes, host, run, text } from './worker-core';

/** Real time the pace of the world is measured over, ms. */
const PACE_MS = 1000;

/** What the worker holds about its frames: whether months were stepped since the last, when the last was posted (ms), how
 * many posted the page has not yet drawn, and the window (x, y, w, h in squares) whose things the page draws one by one
 * (null: none). */
export const feed: { owed: boolean; posted: number; unshown: number; thingsAt: [number, number, number, number] | null } = { owed: false, posted: 0, unshown: 0, thingsAt: null };

/** Since `since` (ms): the months ended and the time their stages took, ms, the time the stages of every job took, ms, and
 * the longest stage and its name (`job stage`); and of the last whole second: the pace, months per second, the time a month
 * took, ms, the share of the time spent in jobs, and the longest stage and its name; and the same of the frames made: the
 * time a frame took, ms, and the share of the time making frames. */
export const meter = {
  stepped: 0, since: 0, pace: 0, steppingMs: 0, monthMs: 0, workingMs: 0, busy: 0, stageMost: 0, stageOf: '', stageMs: 0, stageName: '',
  framed: 0, framingMs: 0, frameMs: 0, framing: 0,
};

/** The meter measures anew from `now` (ms). */
export function meterFrom(now: number): void {
  meter.stepped = meter.steppingMs = meter.workingMs = meter.stageMost = meter.framed = meter.framingMs = 0; meter.stageOf = ''; meter.since = now;
}

/** The date (year, day) the samples' runoff was last handed to the page for: it runs once a month (`Flow`), so it is
 * made and sent only when the date moved or an edit changed the world. */
let runoffOf = '';
/** The version of the samples (`ground_version`) whose relief the page has: a new one's is sent with the next frame. */
let sentBuilds = 0;
/** The version of the grid of cells (`grid_version`) whose squares the page has. */
let sentGrid = 0;
/** The version of the takers (`takers_version`) the page has: a frame carries them when it moved (a new world's always). */
let sentTakers = -1;
/** The version of the ways (`ways_version`) the page has the list of: a frame carries the list when it moved (a new world's always). */
let sentWays = -1;

/** The relief of the ground's version `version` is sent to the page (`relief`), before the world settles. */
export function sentRelief(version: number): void { sentBuilds = version; }
/** The version of the samples the page has the relief of. */
export const reliefSent = (): number => sentBuilds;

/** A new world's frames count from nothing. */
export function resetMeter(now: number): void {
  feed.thingsAt = null; feed.owed = false; feed.unshown = 0;
  meter.pace = 0; meterFrom(now);
}

/** Post the world's frame: a new world's with its header and starting kinds; `edited`, a frame of the same date that
 * an edit changed. */
export function postFrame(kind: 'world' | 'frame', edited = false): void {
  const c = run.core!, made = performance.now(), date = `${c.year()}:${c.day()}`;
  const head = kind === 'world' ? text(c.meta()) : '';
  const kinds = kind === 'world' ? text(c.kinds()) : '';
  const frame = bytes(c.frame(), c.out_len());
  // (A new world's table is sent whole, with the cell of each square, and the parts of its ground where it is a saved one's;
  // so is the table of a world whose cells changed.)
  const squares = kind === 'world' || c.grid_version() !== sentGrid ? bytes(c.squares(), c.out_len()) : null;
  sentGrid = c.grid_version();
  const table = bytes(c.table(kind === 'world' ? 1 : 0), c.out_len());
  const ground = kind === 'world' && run.fromSaved ? bytes(c.ground_parts(), c.out_len()) : null;
  const runoff = kind === 'world' || edited || date !== runoffOf;
  const flows = runoff ? c.discharge() : 0, discharge = runoff && c.out_len() > 0 ? new Uint16Array(bytes(flows, c.out_len()).buffer) : null;
  const forkPlace = runoff ? JSON.parse(text(c.river_fork())) : undefined;
  const forks = runoff ? bytes(c.ground_links(), c.out_len()) : null;
  runoffOf = date;
  // (Read after the discharge, which adds the rivers that turned.)
  const touched = new Uint32Array(bytes(c.touched(), c.out_len()).buffer);
  const plumes = bytes(c.plumes(), c.out_len());
  const flood = bytes(c.flood(), c.out_len());
  // A new world's ground is the seed's, a saved one's as last built: the relief goes to the ground once the world builds
  // its samples anew.
  if (kind === 'world') sentBuilds = c.ground_version();
  const relief = c.ground_version() !== sentBuilds ? bytes(c.relief(), c.out_len()) : null;
  sentBuilds = c.ground_version();
  const marks = bytes(c.marks(), c.out_len());
  const takersVersion = c.takers_version();
  const takers = kind === 'world' || takersVersion !== sentTakers ? bytes(c.takers(), c.out_len()) : null;
  sentTakers = takersVersion;
  const waysChanged = kind === 'world' || c.ways_version() !== sentWays;
  const ways = waysChanged ? bytes(c.ways(), c.out_len()) : null;
  sentWays = c.ways_version();
  const things = feed.thingsAt ? bytes(c.things(...feed.thingsAt), c.out_len()) : null;
  const now = performance.now();
  meter.framed++; meter.framingMs += now - made;
  if (now - meter.since >= PACE_MS) {
    meter.pace = (meter.stepped * 1000) / (now - meter.since); meter.monthMs = meter.stepped ? meter.steppingMs / meter.stepped : meter.monthMs;
    meter.busy = meter.workingMs / (now - meter.since);
    meter.stageMs = meter.stageMost; meter.stageName = meter.stageOf;
    meter.frameMs = meter.framed ? meter.framingMs / meter.framed : 0; meter.framing = meter.framingMs / (now - meter.since);
    meterFrom(now);
  }
  const stats = { cells: c.cells(), pace: meter.pace, monthMs: meter.monthMs, busy: meter.busy, stageMs: meter.stageMs, stageName: meter.stageName, frameMs: meter.frameMs, framing: meter.framing, memory: c.memory.buffer.byteLength, threads: c.pool_threads() };
  const moved = [frame.buffer, marks.buffer, ...(forks ? [forks.buffer] : []), table.buffer, touched.buffer, plumes.buffer, ...(squares ? [squares.buffer] : []), ...(ground ? [ground.buffer] : []), flood.buffer, ...(things ? [things.buffer] : []), ...(takers ? [takers.buffer] : []), ...(ways ? [ways.buffer] : []), ...(discharge ? [discharge.buffer] : []), ...(relief ? [relief.buffer] : [])];
  host.postMessage({ kind, meta: head, kinds, edited, frame, table: table.buffer, touched, squares, ground, forks, forkPlace, discharge, plumes, flood, marks, takers, ways, relief, reliefVersion: sentBuilds, year: c.year(), day: c.day(), stats, things }, moved);
  feed.posted = now; feed.owed = false; feed.unshown++;
}
