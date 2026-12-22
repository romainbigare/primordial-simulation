// What the debug log says of the map's plates (docs/workflow.md 9): once a second in `perf` (`plates`), and at the end of
// each gesture, a finger down to the map at rest (`gesture`). The map keeps the sums (cost.ts `BOOK`) and gives its levels
// (`PlateGauges`); this turns them into numbers a reader of the log can use.
import { BOOK, longest, spent, total } from './cost';
import type { Stolen } from './plate-arrays';

/** What the map's plates are at this moment. */
export interface PlateGauges {
  /** Screen pixels with no plate under them (always 0), and by how many levels softer than asked the plate under each is:
   * 0, 1, 2, 3 or more (pixels of the screen, css px squared times the pixel ratio squared). */
  uncoveredPx: number;
  softPx: number[]; displayedSoftPx: number[];
  /** Actual GPU canvas pixels per CSS pixel. Terrain coverage above uses the full planning resolution. */
  presentedDpr: number;
  /** Whether every plate in view is whole at the world's version, no job is in flight and no fade runs. */
  settled: boolean;
  /** What the picture still waits for, by name (empty where it is settled). */
  unsettled: string[];
  /** Plate pixels the next batch may hold (job-budget.ts `room`). */
  roomPx: number;
  /** Plates wanted, by reason, and plates that wait for the ground's tiles. */
  queue: { rank: number; asset: number };
  waitingForGround: number;
  blocked: { plates: number; ready: number; oldest: { depth: number; x: number; y: number; reason: string; age_ms: number } | null };
  /** Plates held and those of moving water lit. */
  held: number; lit: number;
  /** The depths the field is kept above the plates' finest by the slots (`levelsAt`), and the layers of the trees' and the water's arrays taken from a plate that held them. */
  cut: number; stolen: Stolen;
  /** The measured time of a megapixel of plates, ms. */
  msPerMp: number;
  /** Versions of the world being drawn, and fades running. */
  versions: number; fades: number;
  /** The memory of the GPU by array, MB: [label, MB]. */
  memoryMb: [string, number][];
}

/** What the log reads of the page for the plates. */
export interface PlateSource {
  /** Frames the map composed since the page began (a counter). */
  composed(): number;
  /** The plates now; null: there is no map. */
  plates(): PlateGauges | null;
}

/** The plates' levels are read at most this often while the map composes, ms (reading them costs the page's thread). */
const READ_EVERY_MS = 100;
/** A gesture ends when no finger is down, the view has not moved for this long and the map is settled, ms; or this long
 * after it began, if the map does not settle. */
const GESTURE_REST_MS = 400, GESTURE_MOST_MS = 20000;
/** A share of the screen below this is none (rounding). */
const NO_SHARE = 1e-4;

const digits = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const shareOf = (px: number[]) => { const n = px.reduce((a, b) => a + b, 0) || 1; return px.map(p => p / n); };
/** The sums a gesture and a second both read: jobs by kind, how they landed, plate pixels, drops, fences, draw calls. */
const KINDS = Object.keys(BOOK.jobs) as (keyof typeof BOOK.jobs)[];
const sumsOf = () => ({
  jobs: KINDS.map(k => total(BOOK.jobs[k])), landed: BOOK.landed.map(k => total(k)), plateMp: total(BOOK.plateMp) / 1e6,
  evicted: total(BOOK.evicted), fences: total(BOOK.fences), drawCalls: total(BOOK.drawCalls), composeMs: total(BOOK.compose), composes: total(`${BOOK.compose} n`),
});
type Sums = ReturnType<typeof sumsOf>;
const minus = (a: Sums, b: Sums): Sums => ({
  jobs: a.jobs.map((v, i) => v - b.jobs[i]), landed: a.landed.map((v, i) => v - b.landed[i]), plateMp: a.plateMp - b.plateMp,
  evicted: a.evicted - b.evicted, fences: a.fences - b.fences, drawCalls: a.drawCalls - b.drawCalls, composeMs: a.composeMs - b.composeMs, composes: a.composes - b.composes,
});

/** The second's batches: how many, the plate pixels each with plates held, the room, how long they took to land and how many were late. */
function batchesPerS(roomPx: number): Record<string, unknown> {
  const plates = spent(BOOK.jobs.plate), landed = spent(BOOK.batch.landed);
  return {
    per_s: digits(spent(BOOK.batch.sent)), with_plates_per_s: digits(plates), plate_px_each: plates ? Math.round(spent(BOOK.units.plate) / plates) : null,
    room_px: roomPx, plate_landing_ms: landed ? digits(spent(BOOK.batch.ms) / landed) : null, plate_late_per_s: digits(spent(BOOK.batch.late)),
  };
}

/** A gesture under way: when it began, the sums then, and the worst of what the map showed. */
interface Gesture {
  at: number; sums: Sums; frames: number; composed: number; worstGap: number; uncovered: number; worstSoft: number;
  /** When the share of the screen 2 or more levels soft was last more than none, and the sum and count of its readings. */
  soft2At: number | null; meanSoft2: number; reads: number; readsAfterMove: number;
  /** Most of one composed frame's ms in the gesture's seconds. */
  composeMost: number; inputAt: number | null; inputDelay: number; inputDelayMost: number; inputSamples: number;
}

export class PlateWatch {
  private composedWas = 0; private lastComposeAt = 0; private lastReadAt = -Infinity;
  /** Since the last sample: composed frames, the longest gap between two, the most uncovered pixels read, the animation frames. */
  private composed = 0; private gap = 0; private uncovered = 0; private frames = 0;
  private fingers = 0; private movedAt = -Infinity; private lastRestAt = -Infinity;
  private gesture: Gesture | null = null;
  private lastSums = sumsOf();

  constructor(private source: PlateSource, private log: (kind: string, data: Record<string, unknown>) => void) {}

  /** Start counting from now. */
  start(now: number): void {
    this.composedWas = this.source.composed(); this.lastComposeAt = now; this.lastSums = sumsOf();
    this.composed = this.gap = this.uncovered = this.frames = 0; this.gesture = null; this.fingers = 0; this.movedAt = this.lastRestAt = -Infinity;
  }

  /** A finger went down on the map (`down`) or up. */
  touched(down: boolean, now: number): void {
    this.fingers = Math.max(0, this.fingers + (down ? 1 : -1));
    if (down) this.begin(now);
  }

  /** The view moved (a finger, a wheel, a key, a flight). */
  moved(now: number): void {
    this.movedAt = now; this.begin(now);
    const g = this.gesture!; g.soft2At = null; g.readsAfterMove = 0;
    if (g.inputAt === null) g.inputAt = now;
  }

  private begin(now: number): void {
    if (this.gesture) return;
    this.gesture = { at: now, sums: sumsOf(), frames: 0, composed: 0, worstGap: 0, uncovered: 0, worstSoft: 0, soft2At: null, meanSoft2: 0, reads: 0, readsAfterMove: 0, composeMost: 0, inputAt: null, inputDelay: 0, inputDelayMost: 0, inputSamples: 0 };
  }

  /** An animation frame at `now`: the map's composed frames since the last, the gap between composed frames, the plates' levels. */
  frame(now: number): void {
    const n = this.source.composed(), g = this.gesture;
    this.frames++; if (g) g.frames++;
    if (n !== this.composedWas) {
      const gap = now - this.lastComposeAt;
      this.composed += n - this.composedWas; this.gap = Math.max(this.gap, gap);
      if (g && g.inputAt !== null) { const delay = Math.max(0, now - g.inputAt); g.inputDelay += delay; g.inputDelayMost = Math.max(g.inputDelayMost, delay); g.inputSamples++; g.inputAt = null; }
      if (g) { g.composed += n - this.composedWas; g.worstGap = Math.max(g.worstGap, now - Math.max(this.lastComposeAt, g.at)); }
      this.composedWas = n; this.lastComposeAt = now;
      if (now - this.lastReadAt >= READ_EVERY_MS) this.read(now);
    }
    if (g && this.fingers === 0 && now - Math.max(this.movedAt, g.at) > GESTURE_REST_MS && now - this.lastRestAt >= READ_EVERY_MS) {
      this.lastRestAt = now; this.rest(now, g);
    }
  }

  /** Read the plates' levels: the most uncovered, how soft, and whether a gesture has come to rest. */
  private read(now: number): PlateGauges | null {
    const p = this.source.plates(), g = this.gesture;
    this.lastReadAt = now;
    if (!p) return p;
    this.uncovered = Math.max(this.uncovered, p.uncoveredPx);
    if (g) {
      const s = shareOf(p.displayedSoftPx), over2 = s.slice(2).reduce((a, b) => a + b, 0);
      g.uncovered = Math.max(g.uncovered, p.uncoveredPx);
      g.worstSoft = Math.max(g.worstSoft, ...s.map((v, i) => (v > NO_SHARE ? i : 0)));
      g.meanSoft2 += over2; g.reads++;
      g.readsAfterMove++;
      if (over2 > NO_SHARE) g.soft2At = now;
    }
    return p;
  }

  /** A gesture at rest ends once the map is settled (or `GESTURE_MOST_MS` is out): its event. */
  private rest(now: number, g: Gesture): void {
    const p = this.source.plates();
    if (p && !p.settled && now - Math.max(this.movedAt, g.at) < GESTURE_MOST_MS) return;
    this.gesture = null;
    const d = minus(sumsOf(), g.sums);
    this.log('gesture', {
      end_reason: !p ? 'no-map' : p.settled ? 'settled' : 'timeout',
      ms: Math.round(now - g.at), settled_after_ms: Math.round(now - Math.max(this.movedAt, g.at)), frames: g.frames, composed: g.composed, worst_gap_ms: Math.round(g.worstGap),
      input_to_compose_ms: g.inputSamples ? [digits(g.inputDelay / g.inputSamples), digits(g.inputDelayMost)] : null,
      uncovered_px: g.reads ? g.uncovered : null, worst_soft_levels: g.reads ? g.worstSoft : null, soft_readings: g.reads, soft_readings_after_move: g.readsAfterMove,
      mean_share_2_or_more_soft: g.reads ? digits(g.meanSoft2 / g.reads, 3) : null,
      ms_until_under_2_soft: g.readsAfterMove ? Math.max(0, Math.round((g.soft2At ?? Math.max(this.movedAt, g.at)) - Math.max(this.movedAt, g.at))) : null,
      compose_ms: d.composes ? digits(d.composeMs / d.composes) : null, compose_most_ms: digits(g.composeMost), draw_calls_per_composed: d.composes ? digits(d.drawCalls / d.composes) : null,
      jobs: Object.fromEntries(KINDS.map((k, i) => [k, d.jobs[i]])), job_frames_to_land: d.landed, plate_mpx: digits(d.plateMp, 2), evicted: d.evicted,
      fences_per_frame: g.frames ? digits(d.fences / g.frames, 2) : null,
    });
  }

  /** The `plates` of the `perf` event for the second since the last: reads the plates now, and starts the next second. */
  perf(now: number): Record<string, unknown> | null {
    const p = this.read(now), sums = sumsOf(), d = minus(sums, this.lastSums), g = this.gesture;
    this.lastSums = sums;
    const composes = spent(`${BOOK.compose} n`), out = p && {
      composed: this.composed, composed_gap_ms: Math.round(this.gap), compose_ms: composes > 0 ? [digits(spent(BOOK.compose) / composes), digits(longest(BOOK.compose))] : null,
      draw_calls: composes > 0 ? digits(spent(BOOK.drawCalls) / composes) : null,
      presented_dpr: digits(p.presentedDpr), uncovered_px: this.uncovered, soft_share: shareOf(p.softPx).map(v => digits(v, 3)), displayed_soft_share: shareOf(p.displayedSoftPx).map(v => digits(v, 3)), settled: p.settled, unsettled: p.unsettled,
      jobs: Object.fromEntries(KINDS.map((k, i) => [k, d.jobs[i]])), job_frames_to_land: d.landed, batches: batchesPerS(p.roomPx), plate_mpx_s: digits(d.plateMp, 2), ms_per_mp: digits(p.msPerMp),
      job_send: Object.fromEntries(KINDS.map(k => { const n = spent(BOOK.jobs[k]), ms = spent(BOOK.sendMs[k]); return [k, { jobs_per_s: digits(n), ms_per_s: digits(ms), mean_ms: n ? digits(ms / n) : null }]; })),
      plate_parts: Object.fromEntries(Object.entries(BOOK.plateParts).map(([name, key]) => { const n = spent(`${key} n`); return [name, { calls_per_s: digits(n), ms_per_s: digits(spent(key)), mean_ms: n ? digits(spent(key) / n) : null, peak_ms: n ? digits(longest(key)) : null }]; })),
      work_units_per_s: Object.fromEntries(Object.entries(BOOK.units).map(([name, key]) => [name, digits(spent(key))])),
      queue: p.queue, waiting_for_ground: p.waitingForGround, version_blockers: p.blocked,
      store: { held: p.held, evicted: d.evicted, lit: p.lit, cut_depths: p.cut, stolen: p.stolen }, memory_mb: Object.fromEntries(p.memoryMb.map(([label, mb]) => [label, digits(mb)])),
      versions: p.versions, fades: p.fades, commit_ms: spent(`${BOOK.commit} n`) > 0 ? digits(spent(BOOK.commit) / spent(`${BOOK.commit} n`)) : null,
      fences_per_frame: this.frames ? digits(d.fences / this.frames, 2) : null,
    };
    if (g) g.composeMost = Math.max(g.composeMost, longest(BOOK.compose));
    this.composed = this.gap = this.uncovered = this.frames = 0;
    return out;
  }
}
