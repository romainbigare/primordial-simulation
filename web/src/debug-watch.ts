// What the debug log (debug.ts) watches on its own while it records: the page's pace each second (its frames, the time
// its thread and the GPU spend, the world's worker, the memory, the ground's tiles and its detail), and the moments it flags by
// itself: the screen that stops drawing, the world that stops stepping while it plays, an error, a lost GPU.
import { BOOK, longest, spent } from './cost';
import { detailSent } from './detail';
import type { DebugPage } from './debug';
import { PlateWatch } from './debug-plates';

/** A sample of the page's pace is taken this often, ms. */
const SAMPLE_MS = 1000;
/** Save the most recent completed screens at most every quarter second on visible frames. */
const RENDER_SAMPLE_MS = 250;
/** A gap between two animation frames of a visible page longer than this is slow, ms (a frame of 60 Hz is 17 ms). */
const SLOW_FRAME_MS = 100;
/** A gap between two animation frames of a visible page longer than this is a freeze of the screen, flagged, ms. */
const FREEZE_MS = 700;
/** No animation frame for this long while the page's timers still run (its thread free) is a screen stuck, flagged, ms. */
const STUCK_MS = 2500;
/** A running world whose date has not moved for this long is stuck, flagged, ms; or the time of `SIM_STALL_MONTHS` of its months
 * at the least rate of any gear, if longer. A held world is never flagged. */
const SIM_STALL_MS = 4000, SIM_STALL_MONTHS = 3;
/** The page's own log lines (console.error, console.warn) are cut to this many characters. */
const CONSOLE_CHARS = 600;

type Log = (kind: string, data: Record<string, unknown>) => void;

export class DebugWatch {
  private sampler = 0;
  private raf = 0;
  private nextSampleAt = 0;
  private lastRenderAt = 0;
  /** Since the last sample: animation frames, slow ones, the longest gap between two (ms), and the long tasks' time
   * (ms, where the browser says it). */
  private frames = 0; private slow = 0; private worst = 0; private longTasks = 0;
  private gaps: number[] = [];
  /** When the last animation frame came, and when the page last became visible (ms). */
  private lastRaf = 0; private shownAt = 0;
  private stuck = false;
  /** When the world's date last moved (or it began to play), whether it plays, and whether it was flagged stuck. */
  private dateAt = 0; private wasPlaying = false; private simStuck = false;
  private plates: PlateWatch;
  private observer: PerformanceObserver | null = null;
  private consoleWas: { error: typeof console.error; warn: typeof console.warn } | null = null;

  constructor(private page: DebugPage, private log: Log, private flag: Log) {
    this.plates = new PlateWatch(page, log);
    addEventListener('error', e => this.failed('error', e.error instanceof Error ? `${e.error.message}\n${e.error.stack ?? ''}` : String(e.message)));
    addEventListener('unhandledrejection', e => this.failed('error', e.reason instanceof Error ? `${e.reason.message}\n${e.reason.stack ?? ''}` : String(e.reason)));
    // (A lost GPU is said on the canvas alone: a listener on the document's capture phase hears every canvas.)
    document.addEventListener('webglcontextlost', e => this.failed('gpu-lost', (e.target as HTMLElement).className || 'canvas'), true);
    document.addEventListener('webglcontextrestored', () => this.log('gpu-restored', {}), true);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.shownAt = this.lastRenderAt = performance.now();
      if (this.raf) this.page.screens.record(!document.hidden);
    });
  }

  start(): void {
    const now = performance.now();
    this.frames = this.slow = this.worst = this.longTasks = 0;
    this.gaps = [];
    this.lastRaf = this.shownAt = this.dateAt = now;
    this.stuck = this.simStuck = false; this.wasPlaying = this.page.playing();
    this.plates.start(now);
    this.page.screens.record(true);
    this.lastRenderAt = now;
    this.nextSampleAt = now + SAMPLE_MS;
    this.sampler = window.setInterval(() => this.sample(), SAMPLE_MS);
    const tick = (t: number) => { this.frame(t); this.raf = requestAnimationFrame(tick); };
    this.raf = requestAnimationFrame(tick);
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      this.observer = new PerformanceObserver(list => { for (const e of list.getEntries()) this.longTasks += e.duration; });
      this.observer.observe({ type: 'longtask' });
    }
    // (The page's own log lines go in the log too, and on to the console as before.)
    const was = this.consoleWas = { error: console.error, warn: console.warn };
    const said = (args: unknown[]) => args.map(a => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join(' ').slice(0, CONSOLE_CHARS);
    console.error = (...args: unknown[]) => { this.failed('console-error', said(args)); was.error.apply(console, args); };
    console.warn = (...args: unknown[]) => { this.log('console-warn', { text: said(args) }); was.warn.apply(console, args); };
  }

  stop(): void {
    this.page.screens.record(false);
    clearInterval(this.sampler); cancelAnimationFrame(this.raf); this.raf = 0;
    this.observer?.disconnect(); this.observer = null;
    if (this.consoleWas) { console.error = this.consoleWas.error; console.warn = this.consoleWas.warn; this.consoleWas = null; }
  }

  /** A finger went down on the map (`down`) or up. */
  touched(down: boolean): void { this.plates.touched(down, performance.now()); }

  /** The view moved. */
  moved(): void { this.plates.moved(performance.now()); }

  /** The live world's frame came; `moved`: its date moved. */
  worldFrame(moved: boolean): void {
    if (!moved) return;
    const now = performance.now();
    if (this.simStuck) this.log('sim-resumed', { stuck_ms: Math.round(now - this.dateAt) });
    this.simStuck = false; this.dateAt = now;
  }

  /** An error, flagged (`kind`: where it came from). */
  private failed(kind: string, text: string): void { this.flag(kind, { text }); }

  /** An animation frame: its gap to the last, slow or a freeze. */
  private frame(now: number): void {
    const gap = now - this.lastRaf;
    this.lastRaf = now; this.frames++;
    this.plates.frame(now);
    const resumed = this.stuck;
    if (resumed) { this.stuck = false; this.log('screen-resumed', { stuck_ms: Math.round(gap) }); }
    // (A page just shown again had no frames while hidden: no freeze.)
    if (document.hidden || now - this.shownAt < gap) return;
    const elapsed = now - this.lastRenderAt;
    if (elapsed >= RENDER_SAMPLE_MS) {
      this.log('render', { elapsed_ms: Math.round(elapsed), ...this.page.screens.take() });
      this.lastRenderAt = now;
    }
    this.gaps.push(gap);
    this.worst = Math.max(this.worst, gap);
    if (gap > SLOW_FRAME_MS) this.slow++;
    if (gap > FREEZE_MS && !resumed) this.flag('screen-freeze', { gap_ms: Math.round(gap), playing: this.page.playing() });
  }

  /** A sample of the page's pace; and a screen or a world stuck. */
  private sample(): void {
    const now = performance.now(), late = Math.max(0, now - this.nextSampleAt);
    this.nextSampleAt = now + SAMPLE_MS;
    if (!document.hidden && !this.stuck && now - this.lastRaf > STUCK_MS && now - this.shownAt > STUCK_MS) {
      this.stuck = true;
      this.flag('screen-stuck', { no_frame_ms: Math.round(now - this.lastRaf) });
    }
    this.watchWorld(now);
    const s = this.page.stats(), plates = this.plates.perf(now), heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const tiles = this.page.tiles(), round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d, [sent, layers, side] = detailSent();
    const gaps = this.gaps.sort((a, b) => a - b), percentile = (p: number) => gaps.length ? Math.round(gaps[Math.ceil(gaps.length * p) - 1]) : null;
    const timing = (prefix: string, kinds: string[]) => Object.fromEntries(kinds.map(kind => {
      const key = `${prefix} ${kind}`, n = spent(`${key} n`);
      return [kind, { samples_per_s: round(n), mean_ms: n ? round(spent(`${key} ms`) / n) : null }];
    }));
    this.log('perf', {
      main_peak_ms: { map: round(longest(BOOK.frame.draw)), plan: round(longest(BOOK.frame.plan)), commit: round(longest(BOOK.frame.commit)),
        screen_submit: round(longest('map screen submit ms')), support_submit: round(longest('map support submit ms')),
        poll: round(longest(BOOK.frame.look)), support: round(longest(BOOK.frame.support)), month_step: round(longest(BOOK.frame.monthStep)), resize: round(longest(BOOK.frame.resize)), overlay: round(longest(BOOK.frame.overlay)), submit: round(longest(BOOK.frame.submit)), fence_create: round(longest('map fence creation ms')), batch_flush: round(longest('map batch flush ms')), compose: round(longest(BOOK.compose)), world: round(longest(BOOK.month.frame)) },
      fps: this.frames, frame_gap_ms: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), over_33: gaps.filter(g => g > 33).length, over_50: gaps.filter(g => g > 50).length, over_100: gaps.filter(g => g > 100).length }, slow_frames: this.slow, worst_frame_ms: Math.round(this.worst), timer_late_ms: Math.round(late),
      long_tasks_ms: Math.round(this.longTasks),
      gpu_ms: { map: timing('gpu map', ['plate', 'ground', 'detail', 'animals', 'screen']), brush: timing('gpu brush', ['effects']) },
      syncs_per_s: round(spent('map fence creation ms n')), syncs_saved_per_s: round(spent('map fence shared')),
      ground_tiles_sent_per_s: round(spent('ground batch tiles')),
      fence_observed_ms: { map: timing('fence map', ['plate', 'ground', 'detail', 'animals', 'screen']), brush: timing('fence brush', ['effects']) },
      effects: { submitted_per_s: round(spent('effects submitted')), skipped_per_s: round(spent('effects skipped')),
        wet_per_s: round(spent('impacts wet')), dry_per_s: round(spent('impacts dry')),
        mean_age_ms: spent('impacts wet') + spent('impacts dry') ? round(spent('impact age ms') / (spent('impacts wet') + spent('impacts dry'))) : null,
        cloud_draws_per_s: round(spent('cloud draws')), target_pixels_per_s: round(spent('cloud target pixels')) },
      shown_refinements_per_s: round(spent('shown refinements')),
      fire_draws_per_s: round(spent('fire draws')), fire_culled_per_s: round(spent('fire culled')),
      fire_pixels_per_s: round(spent('fire pixels')), tree_depth_draws_per_s: round(spent('tree depth draws')),
      tree_requests_per_s: Object.fromEntries(['animals', 'interactions', 'fire', 'flood', 'other'].map(k => [k, round(spent('tree request ' + k))])),
      screen_pixels_per_s: round(spent('map screen pixels')), live_draws_per_s: round(spent('live draws')),
      upload_bytes_per_s: { ground: round(spent(BOOK.units.ground)), animals: round(spent(BOOK.units.animals)), detail: round(spent(BOOK.units.detail)) },
      ground_delivery: Object.fromEntries(['ground request', 'ground worker', 'ground request worker ms', 'ground upload', 'ground request upload ms', 'ground prediction used', 'ground prediction missed', 'ground first visible', 'ground request visible ms', 'ground unused eviction'].map(key => [key, round(spent(key))])),
      batch_flushes_per_s: round(spent('map batch flush ms n')),
      frame_deadline_misses_per_s: round(spent('frame deadline misses')),
      input_camera_ms: spent('input camera ms n') ? round(spent('input camera ms') / spent('input camera ms n')) : null,
      input_camera_peak_ms: spent('input camera ms n') ? round(longest('input camera ms')) : null,
      page_world_frames_ms: round(spent('world frames')), page_tiles_ms: round(spent('tiles')),
      page_detail_ms: round(spent('detail')), page_programs_ms: round(spent('programs')), detail_sent: [sent, layers], detail_side: side,
      ...(s ? { world_months_per_s: round(s.pace), world_month_ms: round(s.monthMs), worker_busy_pct: Math.round(100 * s.busy), world_stage_ms: round(s.stageMs), world_stage: s.stageName, world_frame_ms: round(s.frameMs), worker_framing_pct: Math.round(100 * s.framing), world_mb: round(s.memory / 2 ** 20) } : {}),
      path_plan_ms: round(spent('path plan')), path_settle_ms: round(spent('path settle')),
      sign_bytes: Math.round(spent('sign bytes')), line_bytes: Math.round(spent('line bytes')),
      tiles_worker_ms: round(spent('tile ms')), tiles_kept: tiles?.kept ?? null, tiles_to_come: tiles?.toCome ?? null,
      js_heap_mb: heap ? round(heap / 2 ** 20) : null,
      ...(plates ? { plates } : {}),
      year: this.page.year(), playing: this.page.playing(), gear: this.page.gear(), held: this.page.held(), probe_wait_ms: round(this.page.probeMs()), hidden: document.hidden,
    });
    this.frames = this.slow = this.worst = this.longTasks = 0; this.gaps = [];
  }

  /** A playing world whose date does not move is flagged once, till it moves again. */
  private watchWorld(now: number): void {
    const playing = this.page.playing() && !this.page.busy() && !document.hidden;
    if (playing && !this.wasPlaying) this.dateAt = now;
    this.wasPlaying = playing;
    if (!playing || this.simStuck) return;
    const speed = this.page.least(), most = Math.max(SIM_STALL_MS, (SIM_STALL_MONTHS * 1000) / speed);
    if (now - this.dateAt > most) {
      this.simStuck = true;
      this.flag('sim-freeze', { no_new_month_ms: Math.round(now - this.dateAt), least_months_per_s: speed });
    }
  }
}
