// What the page spends, for the cost line (numbers.ts `showCost`) and the debug log (debug-watch.ts): amounts (ms of the
// page's thread, frames, tiles, ...) summed by name over one whole second, and the last whole second's sums, per second;
// and the most of each timed name in that second. While a debug log records, also the account of each map frame (`accounting`):
// the ms of each part of it and the calls to the card worth naming, told to the log where the frame was slow (`slow-frame`).
import { trace } from './trace';

/** The time the sums are taken over, ms. */
const COST_WINDOW_MS = 1000;
let sums = new Map<string, number>(), lastSums = new Map<string, number>(), sumsSince = performance.now();
let tops = new Map<string, number>(), lastTops = new Map<string, number>();
/** The sum of each name since the page began (a gesture's share of it is the difference of two readings). */
const totals = new Map<string, number>();

/** The names of the sums the map's plates keep (the parts that do the work call `spend` and `timed` with them; the debug log
 * reads them, debug-plates.ts). */
export const BOOK = {
  /** ms of the page's thread in one composed frame (`timed`; a count of frames with it). */
  compose: 'compose',
  /** GL draw calls sent by the composed frames. */
  drawCalls: 'draw calls',
  /** The batches that held work of each kind (map-jobs.ts). */
  jobs: { plate: 'job plate', ground: 'job ground', detail: 'job detail', readback: 'job readback', animals: 'job animals' },
  /** ms of the page's thread spent on each kind of work of the batches (a card that makes the thread wait for its work shows it here, not in the fence's time). */
  sendMs: { plate: 'send ms plate', ground: 'send ms ground', detail: 'send ms detail', readback: 'send ms readback', animals: 'send ms animals' },
  /** The batches sent, and of those that held plates: how many landed, the ms from their frame to the frame that saw them landed, and how many were late (job-budget.ts). */
  batch: { sent: 'batches', landed: 'plate batches landed', ms: 'plate batch landing ms', late: 'plate batches late' },
  /** ms of the page's thread in the parts of drawing a plate (plate-draw.ts): beginning it (once a plate), deciding its marks (once a batch of cells), finding the ground page it reads, drawing the ground's rows and the cover's (once a slice). */
  plateParts: { begin: 'plate begin ms', decide: 'plate decide ms', page: 'plate page ms', ground: 'plate ground ms', cover: 'plate cover ms' },
  /** ms of the page's thread in the parts that make a draw of the live map's bindings (land.ts `lawBinds`, map-drawing.ts `drawMap`): each texture it makes or writes where one is new. */
  landParts: { table: 'land table ms', flows: 'land flows ms', rock: 'land rock ms', wind: 'land wind ms', felling: 'land felling ms', fire: 'land fire ms', under: 'land under ms' },
  /** Frames a plate in hand was refused (`drawPlate` false), by what it waited for: a program, its ground or the models, the marks' programs when it begins (counts). */
  refused: { programs: 'plate refused programs', data: 'plate refused data', begin: 'plate refused begin' },
  /** ms of the page's thread when a month's frame is shown: the whole frame (live.ts), and its parts (page-view.ts `repaint`), then what the map sends of it to the card (textures.ts `upload`, land-flows.ts `textures`). */
  month: { frame: 'world frames', steps: 'month steps ms', land: 'month land ms', tiles: 'month tiles ms', cover: 'month cover ms', creatures: 'month creatures ms', herds: 'month herds ms', treks: 'month treks ms', coverWrite: 'month cover write ms', flowsBuild: 'month flows build ms', floodBuild: 'month flood build ms' },
  /** ms of the page's thread in the parts of a month's steps: the land's table rows, its table laid over the frame before, the cover's kinds, the copy of the laid table, its laying, its 16-bit floats. */
  stepParts: { table: 'step table ms', both: 'step table both ms', make: 'step cover make ms', copy: 'step cover copy ms', lay: 'step cover lay ms', half: 'step cover half ms', takers: 'step takers ms' },
  /** ms of the page's thread in the map's draw of a frame whole, and in the sends of the frame to the card (`HeldGpu.submit`: where a card that is busy makes the thread wait), and the sends the card had not finished when a frame was sent (a count a frame), then the ms of the parts of a frame that are not drawing: the look at the fences (`HeldGpu.tick`), the plan, and the commit of a version. */
  frame: { support: 'frame support ms', monthStep: 'frame month step ms', resize: 'frame resize ms', overlay: 'frame overlay ms', draw: 'map draw ms', submit: 'gpu submit ms', flight: 'frames in flight', behind: 'card behind ms', fence: 'fence age ms', look: 'frame look ms', plan: 'frame plan ms', commit: 'frame commit ms' },
  /** The generations of what a month publishes that were made (counts; bytes of their textures; the cover's kinds, K, summed over the generations: divide by the count): `Generations`. */
  generations: { cover: 'cover generations', coverBytes: 'cover generation bytes', coverKinds: 'cover generation kinds', land: 'land generations', landBytes: 'land generation bytes' },
  /** The instances the live layer's programs and the plates drew (counts; HeldGpu.pass). */
  instances: { plates: 'plates instances', members: 'members instances', signs: 'signs instances' } as Record<string, string>,
  /** What a ground job writes for the first time (counts): a tile, a layer of the atlases not written since they were made, a depth of tile not written before. */
  groundFirst: { tile: 'ground first tile', layer: 'ground first layer', depth: 'ground first depth' },
  /** The work the batches held, by kind that has a size (pixels of plates, with the pixels their marks' decided cells draw, bytes of ground, detail and animals), and the cells of marks decided, a count inside the plate work. */
  units: { plate: 'units plate', decide: 'units decide', ground: 'units ground', detail: 'units detail', animals: 'units animals', month: 'month squares' },
  /** Batches with work that landed on the next frame, the one after, the third, later (the GPU time a card can give). */
  landed: ['landed 1', 'landed 2', 'landed 3', 'landed more'],
  /** Pixels of plates drawn (a count; the log says megapixels a second). */
  plateMp: 'plate px',
  /** Plates dropped to make room. */
  evicted: 'evicted',
  /** Fences looked at, and the animation frames they were looked at in. */
  fences: 'fences',
  /** ms from a world frame to the commit of its version (`timed`-like: `spend` of the ms and of one). */
  commit: 'commit',
} as const;

/** Close the second once it is over: its sums, per second, are the last ones. */
function rollCost(): void {
  const now = performance.now();
  if (now - sumsSince < COST_WINDOW_MS) return;
  lastSums = new Map([...sums].map(([key, v]) => [key, (v * 1000) / (now - sumsSince)]));
  lastTops = tops;
  sums = new Map();
  tops = new Map();
  sumsSince = now;
}

/** Add `amount` to the sum of `key`. */
export function spend(key: string, amount: number): void {
  rollCost();
  sums.set(key, (sums.get(key) ?? 0) + amount);
  totals.set(key, (totals.get(key) ?? 0) + amount);
}

/** The sum of `key` since the page began. */
export function total(key: string): number { return totals.get(key) ?? 0; }

/** The sum of `key` over the last whole second, per second. */
export function spent(key: string): number {
  rollCost();
  return lastSums.get(key) ?? 0;
}

/** The most one `timed` run of `key` took in the last whole second, ms. */
export function longest(key: string): number {
  rollCost();
  return lastTops.get(key) ?? 0;
}

/** Add one measured duration and retain its peak in the current window. */
export function measured(key: string, ms: number): void {
  spend(key, ms); spend(`${key} n`, 1);
  tops.set(key, Math.max(tops.get(key) ?? 0, ms));
}

// ---------------------------------------------------------------- the account of a frame

/** A frame is told to the log where its draw, a part of it or a call to the card took this long, ms. */
const ACCOUNT_SLOW_MS = 50;
/** A call to the card that is not a first draw, a new texture or a large upload is kept only past this, ms. */
const CALL_SLOW_MS = 10;
/** An upload to the card is kept from this many bytes. */
const UPLOAD_LARGE_BYTES = 1 << 20;
/** The newest calls kept between two frames. */
const CALLS_KEPT = 48;
/** The parts of less than this are left out of the log, ms. */
const PART_LEAST_MS = 1;

/** A call to the card: which context (`map`, `effects`), what it did (`draw`, `texture`, `upload`, `buffer`, ...), what on (a
 * program's use, a texture's label), its bytes, and whether it was the context's first draw of that use. */
export interface CardCall { context: string; op: string; name: string; bytes?: number; first?: boolean }

/** What is kept since the last frame ended (null: no log records, and nothing is kept). */
let account: { parts: Map<string, number>; calls: (CardCall & { ms: number; at: number })[] } | null = null;

/** Keep the account of each frame from now on, or none. */
export function accounting(on: boolean): void { account = on ? { parts: new Map(), calls: [] } : null; }

function accountPart(name: string, ms: number): void { account!.parts.set(name, (account!.parts.get(name) ?? 0) + ms); }

/** Run `f` as the part `name` of the frame's account: timed only while one is kept. Parts may hold parts. */
export function inFrame<T>(name: string, f: () => T): T {
  if (!account) return f();
  const t0 = performance.now();
  try { return f(); } finally { if (account) accountPart(name, performance.now() - t0); }
}

/** The time a call to the card begins (0: no account is kept, and `called` does nothing). */
export function calling(): number { return account ? performance.now() : 0; }

/** The call to the card begun at `t0` (`calling`) is done. */
export function called(t0: number, call: CardCall): void {
  if (!t0 || !account) return;
  const at = performance.now(), ms = at - t0;
  if (ms < CALL_SLOW_MS && !call.first && call.op !== 'texture' && (call.bytes ?? 0) < UPLOAD_LARGE_BYTES) return;
  account.calls.push({ ...call, ms, at });
  if (account.calls.length > CALLS_KEPT) account.calls.shift();
}

/** A map frame whose draw took `ms` is done: told to the log where it was slow, and the account begins again. */
export function frameAccounted(ms: number): void {
  if (!account) return;
  const { parts, calls } = account;
  if (ms >= ACCOUNT_SLOW_MS || [...parts.values()].some(v => v >= ACCOUNT_SLOW_MS) || calls.some(c => c.ms >= ACCOUNT_SLOW_MS)) {
    const now = performance.now(), tenth = (v: number) => Math.round(10 * v) / 10;
    trace('slow-frame', {
      ms: tenth(ms),
      parts: Object.fromEntries([...parts].filter(([, v]) => v >= PART_LEAST_MS).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, tenth(v)])),
      calls: calls.map(({ at, ms: took, ...c }) => ({ ...c, ms: tenth(took), ago_ms: Math.round(now - at) })),
    });
  }
  parts.clear(); calls.length = 0;
}

/** Run `f`, its time on the page's thread added to `key` (ms) and one to `key` + ' n'. */
export function timed<T>(key: string, f: () => T): T {
  const t0 = performance.now();
  try { return f(); } finally {
    const ms = performance.now() - t0;
    measured(key, ms);
    if (account) accountPart(key, ms);
  }
}
