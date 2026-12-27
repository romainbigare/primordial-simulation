// The debug log: a record of a session of play to send for review. The Debug button starts it; it then becomes Stop,
// with a Flag button beside it. The log holds the world (to make it again), what the player does (taps, keys, the
// view's moves and zooms, the tools), the page's pace each second, what the page loads and makes as it goes (trace.ts:
// the ground's detail, the GPU's programs), what the map's plates do (debug-plates.ts), and the moments flagged: by the
// player (a note and a picture of the map) and by the page itself (debug-watch.ts: a freeze, an error). Stop ends it at
// once and hands the browser a zip to keep (debug-report.ts: what is in it).
import type { Meta } from './data';
import type { MapPicture, View } from './map';
import type { Stats } from './live';
import type { WorldAsked } from './world-form';
import { iconSvg } from './icons';
import { whyNotIsolated } from './isolated';
import { shotOf } from './debug-shot';
import { DebugJournal } from './debug-journal';
import { offerRecovery } from './debug-recovery';
import type { DebugScreens } from './debug-screens';
import { DebugWatch } from './debug-watch';
import type { PlateSource } from './debug-plates';
import type { NamedMark } from './mark-seen';
import { debugZip, type Recording } from './debug-report';
import { saveFile } from './save-file';
import { traceTo } from './trace';

/** The page's build: the git commit it was built from (build.mjs). */
declare const PAGE_BUILD: string;

/** What the log reads of the page. */
export interface DebugPage extends PlateSource {
  /** The world shown, where it came from (`new`, `saved`, `tape`), and the settings of the form a new one was made with. */
  world(): { meta: Meta; from: string; asked: WorldAsked | null } | null;
  /** The date shown, years (null: no world). */
  year(): number | null;
  /** Whether the world steps: a live world not held (a tape: whether it plays). */
  playing(): boolean;
  /** Whether the page is not yet to be used: the loading screen is up, or a new world grows behind it. */
  busy(): boolean;
  /** The least months of the world a second at any gear, and the gear set (0 real time, 1 fast), and why the world holds ('': it does not). */
  least(): number;
  gear(): number;
  held(): string;
  /** How long the last question about a place waited for the worker's answer, ms. */
  probeMs(): number;
  /** Whether the screen shows mark `m` (mark-seen.ts). */
  markSeen(m: NamedMark): boolean;
  /** The thrown trees and the takers' bodies the live layer lists now. */
  drawnBodies(): { thrown_trees: number; bodies: number };
  layer(): string | null;
  /** The god tool on, and its brush's radius (m); null: none. */
  tool(): { tool: string; radius_m: number } | null;
  screens: DebugScreens;
  renderState(compact?: boolean): object;
  resources(): object | undefined;
  view(): View;
  /** The place under css px (x, y) of the map, in squares. */
  placeAt(x: number, y: number): [number, number];
  /** The ground's tiles: the one at the place (x, y) in squares at the depth the view is drawn at, those kept and those
   * in view still to come; null: no live map. */
  tiles(): { depth: number; kept: number; toCome: number } | null;
  /** Current displayed depth, without scanning the tile queue. */
  depth(): number | null;
  stats(): Stats | null;
  /** The threads that make a ground tile (null: no ground). */
  groundThreads(): number | null;
  /** The GPU's name; null: none. */
  gpu(): { name: string } | null;
  /** The live world as a snapshot file of `ew run` (its gzip) and its year; null: no live world. */
  snapshot(): Promise<{ gz: Uint8Array; year: number }> | null;
  /** The map's last picture, read back from the card. */
  picture(): Promise<MapPicture | null>;
  /** Draw the map anew at the next animation frame. */
  redraw(): void;
}

/** While the view moves it is logged at most this often, ms; and once more when it rests this long. */
const VIEW_EVERY_MS = 250, VIEW_REST_MS = 400;
/** The most events a log keeps: past them the taps and the view's moves are counted, not kept. */
const MOST_EVENTS = 200000;
/** The most pictures and snapshots of the world a log keeps (each snapshot is a few MB). */
const MOST_SHOTS = 60, MOST_SNAPSHOTS = 12;
/** A flag of the page's own takes a picture only this long after its last, ms. */
const AUTO_SHOT_GAP_MS = 15000;
/** Stop waits this long at most for the pictures and snapshots under way, ms. */
const STOP_WAIT_MS = 6000;
/** Text a tap on a control is named by, cut to this many characters. */
const NAME_CHARS = 60;

export class DebugLog {
  private route: object | null = null;
  private journal = new DebugJournal(PAGE_BUILD);
  private rec: Recording | null = null;
  private watch: DebugWatch;
  private lastView = 0; private viewTimer = 0; private viewPending: View | null = null;
  private ticker = 0;
  /** Where each pointer down on the map went down (css px, ms), and the last place (css px). */
  private downs = new Map<number, { x: number; y: number; t: number }>();
  private lastDown: [number, number] | null = null;
  private lastAutoShot = -Infinity;
  private breadcrumbDepth: number | null = null;
  private breadcrumbActive = false;
  private pageHidden = false;

  constructor(private button: HTMLButtonElement, private flagButton: HTMLButtonElement, private noteBox: HTMLElement, private mapBox: HTMLElement, private page: DebugPage) {
    this.watch = new DebugWatch(page, (k, d) => this.event(k, d), (k, d) => this.autoFlag(k, d));
    traceTo((kind, data) => {
      // (A blow's mark is logged when it is seen: debug-watch.ts.)
      if (kind === 'mark') { if (this.rec) this.watch.struck(data as unknown as NamedMark); return; }
      if (!this.pageHidden && (kind === 'program-start' || kind === 'program')) {
        this.breadcrumbActive = true;
        this.journal.record(kind, data);
      }
      this.event(kind, data);
    });
    page.screens.onBreadcrumb(sample => {
      if (!this.rec && !this.pageHidden) this.checkpoint('render', page.renderState(true), sample);
    });
    button.onclick = () => (this.rec ? this.stop() : this.start());
    flagButton.onclick = () => this.flag();
    offerRecovery(this.journal);
    for (const kind of ['pagehide', 'pageshow', 'visibilitychange', 'webglcontextlost', 'webglcontextrestored']) {
      window.addEventListener(kind, () => {
        if (kind === 'pageshow') {
          if (!this.pageHidden) return;
          this.pageHidden = false;
        } else if (this.pageHidden) return;
        if (this.breadcrumbActive) this.checkpoint(kind);
        if (kind === 'pagehide') this.pageHidden = true;
      }, true);
    }
    this.listen();
    this.showButtons();
  }

  /** Keep user input, file contents and addresses out of browser storage. */
  private checkpoint(kind: string, render?: object, extra: object = {}): void {
    this.breadcrumbActive = true;
    const w = this.page.world(), v = this.page.view();
    this.journal.record(kind, {
      route: this.route, hidden: document.hidden, year: this.page.year(), seed: w?.meta.seed, ...this.viewInfo(v, kind === 'render'), ...(render ?? this.page.renderState()), ...extra,
    });
  }

  /** Log an event of kind `kind` (nothing while the log is off). */
  event(kind: string, data: Record<string, unknown> = {}): Record<string, unknown> | null {
    const r = this.rec;
    if (!r) return null;
    if (r.events.length >= MOST_EVENTS && (kind === 'pointer' || kind === 'view' || kind === 'perf' || kind === 'render')) { r.dropped++; return null; }
    const e = { t: Math.round(performance.now() - r.t0), k: kind, ...data };
    if (kind === 'render') {
      const sample = { route: this.route, year: this.page.year(), ...this.viewInfo(this.page.view(), true), ...this.page.renderState(true), ...data };
      this.journal.record(kind, sample);
      Object.assign(e, sample);
    }
    if (kind === 'perf') { const render = this.page.renderState(); this.checkpoint(kind, render); Object.assign(e, { render, resources: this.page.resources() }); }
    r.events.push(e);
    return e;
  }

  /** The view moved: logged at most every `VIEW_EVERY_MS` while it moves, and once it rests. */
  viewed(v: View): void {
    const depth = this.page.depth();
    if (!this.pageHidden && depth !== this.breadcrumbDepth) {
      this.breadcrumbDepth = depth;
      this.checkpoint('depth');
    }
    if (!this.rec) return;
    this.watch.moved();
    this.viewPending = v;
    clearTimeout(this.viewTimer);
    const now = performance.now();
    if (now - this.lastView >= VIEW_EVERY_MS) this.logView();
    else this.viewTimer = window.setTimeout(() => this.logView(), VIEW_REST_MS);
  }

  /** A new world came. */
  newWorld(): void { this.event('world', this.worldInfo()); }

  /** The live world's frame came; `moved`: its date moved. */
  worldFrame(moved: boolean): void { if (this.rec) this.watch.worldFrame(moved); }

  /** The state of the page now: the date, the view, the tool, the pace. */
  private state(): Record<string, unknown> {
    const s = this.page.stats();
    return {
      year: this.page.year(), playing: this.page.playing(), gear: this.page.gear(), held: this.page.held(), layer: this.page.layer(), tool: this.page.tool(),
      view: this.viewInfo(this.page.view()), ...(s ? { world_months_per_s: s.pace, worker_busy_pct: Math.round(100 * s.busy) } : {}),
    };
  }

  private viewInfo(v: View, compact = false): Record<string, unknown> {
    const m = this.page.world()?.meta, cellM = m?.cell_m ?? 1, cx = v.x + v.w / 2, cy = v.y + v.h / 2;
    const r = (a: number) => Math.round(a * 100) / 100;
    const camera = { centre_m: [Math.round(cx * cellM), Math.round(cy * cellM)], px_per_sq: r(v.s), m_per_px: Number((cellM / v.s).toPrecision(3)) };
    return compact ? camera : {
      ...camera, centre_sq: [r(cx), r(cy)], window_sq: [r(v.x), r(v.y), r(v.w), r(v.h)], zoom: r(v.zoom), tile: this.page.tiles(),
    };
  }

  private logView(): void {
    const v = this.viewPending;
    if (!v) return;
    this.viewPending = null; this.lastView = performance.now();
    this.event('view', this.viewInfo(v));
  }

  private worldInfo(): Record<string, unknown> {
    const w = this.page.world();
    if (!w) return { world: null };
    const m = w.meta, meta = { seed: m.seed, w: m.w, h: m.h, cell_m: m.cell_m, globe: m.globe, lat_south: m.lat_south, lat_north: m.lat_north, shape: m.shape ?? null, square_depth: m.square_depth ?? null, adaptive: m.adaptive ?? null, coarse_ground: m.coarse_ground ?? null, days_per_year: m.days_per_year };
    const a = w.asked;
    // (The page made again: the form's settings in its address, as world-form.ts `fillForm` reads them.)
    const url = a ? `?seed=${a.seed}&size=${a.size}&variety=${a.variety}&band=${a.band.join(',')}&shape=${a.shape.toLowerCase()}&weather=${a.weather}&coldRoster=${a.coldRoster ? 1 : 0}&adaptive=${a.adaptive ? 1 : 0}&coarse=${a.coarseGround ? 1 : 0}` : null;
    return { from: w.from, meta, asked: a, page_query: url, year: this.page.year() };
  }

  get recording(): boolean { return this.rec !== null; }

  /** Record a reproduction path in the same stream as hand-driven views. */
  beginRoute(route: Record<string, string>): void {
    this.route = route;
    if (!this.rec) this.start();
    this.event('coast-start', route);
    this.checkpoint('coast-start');
  }

  private start(): void {
    // (The session's numbers first: asking the GPU's name may wait for the card.)
    const g = this.page.gpu(), nav = navigator as Navigator & { deviceMemory?: number }, now = new Date();
    const session = {
      started: now.toISOString(), page: location.href.split('#')[0], agent: navigator.userAgent, screen_css: [innerWidth, innerHeight],
      device_pixel_ratio: devicePixelRatio, cores: navigator.hardwareConcurrency, isolated: self.crossOriginIsolated, why_not_isolated: whyNotIsolated() || null, device_memory_gb: nav.deviceMemory ?? null,
      gpu: g?.name ?? null, build: PAGE_BUILD,
    };
    this.rec = { t0: performance.now(), wall0: now, events: [], files: [], pending: [], flags: 0, shots: 0, snapshots: 0, dropped: 0 };
    this.journal.fresh();
    this.event('session', session);
    this.checkpoint('start');
    this.newWorld();
    this.event('state', this.state());
    this.snapshot('start');
    this.watch.start();
    this.ticker = window.setInterval(() => this.showButtons(), 1000);
    this.showButtons();
  }

  /** The log ends at once; its zip is handed to the browser once the pictures under way are done. */
  private async stop(): Promise<void> {
    const r = this.rec;
    if (!r) return;
    this.event('state', this.state());
    this.event('end', { ended: new Date().toISOString() });
    this.checkpoint('stop');
    this.journal.fresh();
    this.breadcrumbActive = false;
    this.route = null;
    this.rec = null;
    this.watch.stop(); clearInterval(this.ticker); clearTimeout(this.viewTimer);
    this.noteBox.hidden = true;
    this.showButtons();
    await Promise.race([Promise.allSettled(r.pending), new Promise(done => setTimeout(done, STOP_WAIT_MS))]);
    const p = (n: number) => String(n).padStart(2, '0'), d = r.wall0;
    await saveFile(`ew-debug-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.zip`, debugZip(r));
  }

  /** The player flags this moment: its time and state, a picture of the map, a snapshot of the world, and a note. */
  private flag(): void {
    const r = this.rec;
    if (!r) return;
    const n = ++r.flags, name = `flag-${String(n).padStart(2, '0')}`;
    const e = this.event('flag', { n, at: new Date().toISOString(), note: null, last_tap_px: this.lastDown, ...this.state() })!;
    e.picture = this.shot(name);
    e.world = this.snapshot(name, e);
    const text = this.noteBox.querySelector('textarea')!;
    text.value = '';
    this.noteBox.hidden = false;
    text.focus();
    const done = (keep: boolean) => {
      this.noteBox.hidden = true;
      if (keep) e.note = text.value.trim();
      this.noteBox.querySelectorAll('button').forEach(b => (b.onclick = null));
    };
    this.noteBox.querySelector<HTMLButtonElement>('[data-ok]')!.onclick = () => done(true);
    this.noteBox.querySelector<HTMLButtonElement>('[data-skip]')!.onclick = () => done(false);
  }

  /** The page flags this moment by itself (debug-watch.ts), with a picture if the last was long enough ago. */
  private autoFlag(reason: string, data: Record<string, unknown>): void {
    const e = this.event('auto-flag', { reason, ...data, ...this.state() });
    if (!e || !this.rec) return;
    const now = performance.now();
    if (now - this.lastAutoShot < AUTO_SHOT_GAP_MS) return;
    this.lastAutoShot = now;
    e.picture = this.shot(`auto-${String(this.rec.events.length).padStart(6, '0')}-${reason}`);
  }

  /** Take a picture of the map into `shots/<name>.jpg`; its path, or null past `MOST_SHOTS`. */
  private shot(name: string): string | null {
    const r = this.rec;
    if (!r || r.shots >= MOST_SHOTS) return null;
    r.shots++;
    const path = `shots/${name}.jpg`;
    r.pending.push(shotOf(this.mapBox, () => this.page.picture(), () => this.page.redraw()).then(b => { if (b) r.files.push({ path, bytes: b }); }));
    return path;
  }

  /** Keep a snapshot of the live world into `worlds/<name>.bin.gz`, asked of the world at once; its path, or null (no live
   * world, or past `MOST_SNAPSHOTS`). The ms it took to come are in its event (`late_ms`) and in the flag `flagged` it is of
   * (`world_late_ms`). */
  private snapshot(name: string, flagged?: Record<string, unknown>): string | null {
    const r = this.rec, asked = r && r.snapshots < MOST_SNAPSHOTS ? this.page.snapshot() : null;
    if (!r || !asked) return null;
    r.snapshots++;
    const path = `worlds/${name}.bin.gz`, at = performance.now();
    r.pending.push(asked.then(s => {
      const late = Math.round(performance.now() - at);
      r.files.push({ path, bytes: s.gz });
      this.event('snapshot', { path, year: s.year, late_ms: late });
      if (flagged) flagged.world_late_ms = late;
    }));
    return path;
  }

  /** The buttons: Debug, or Stop with the time recorded and Flag beside it. */
  private showButtons(): void {
    const r = this.rec, b = this.button;
    b.classList.toggle('rec', r !== null);
    b.setAttribute('aria-pressed', String(r !== null));
    this.flagButton.hidden = r === null;
    if (!r) { b.innerHTML = `${iconSvg('bug')}<span class="lb">Debug</span>`; b.title = 'Debug: record a log of this session, to send for review'; return; }
    const s = Math.floor((performance.now() - r.t0) / 1000);
    b.innerHTML = `${iconSvg('stop')}<span class="lb">${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</span>`;
    b.title = 'Stop the log and download it';
  }

  /** Taps and clicks, keys, the controls changed, the page hidden or resized: logged while the log is on. */
  private listen(): void {
    const box = this.mapBox, opts = { capture: true, passive: true };
    box.addEventListener('pointerdown', e => {
      const at = this.at(e);
      this.downs.set(e.pointerId, { x: at[0], y: at[1], t: performance.now() });
      this.lastDown = at;
      this.watch.touched(true);
      this.event('pointer', { act: 'down', id: e.pointerId, type: e.pointerType, button: e.button, px: at, sq: this.page.placeAt(...at), tool: this.page.tool()?.tool ?? null });
    }, opts);
    const up = (e: PointerEvent) => {
      const d = this.downs.get(e.pointerId), at = this.at(e);
      if (this.downs.delete(e.pointerId)) this.watch.touched(false);
      this.event('pointer', { act: e.type === 'pointerup' ? 'up' : 'cancel', id: e.pointerId, px: at, sq: this.page.placeAt(...at), moved_px: d ? Math.round(Math.hypot(at[0] - d.x, at[1] - d.y)) : null, held_ms: d ? Math.round(performance.now() - d.t) : null });
    };
    box.addEventListener('pointerup', up, opts); box.addEventListener('pointercancel', up, opts);
    document.addEventListener('click', e => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('button, a, label, select, summary, [role=radio], [role=button]');
      if (el && !box.contains(el)) this.event('control', { name: controlName(el) });
    }, opts);
    document.addEventListener('change', e => {
      const el = e.target as HTMLInputElement;
      if (el.tagName !== 'TEXTAREA') this.event('change', { name: controlName(el), value: el.type === 'file' ? el.files?.[0]?.name ?? '' : el.value });
    }, opts);
    document.addEventListener('keydown', e => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag !== 'TEXTAREA' && tag !== 'INPUT') this.event('key', { key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    }, opts);
    document.addEventListener('visibilitychange', () => this.event('visible', { on: !document.hidden }));
    addEventListener('resize', () => this.event('screen', { css: [innerWidth, innerHeight], device_pixel_ratio: devicePixelRatio }));
  }

  /** The place of a pointer's event in the map's box, css px. */
  private at(e: PointerEvent): [number, number] {
    const r = this.mapBox.getBoundingClientRect();
    return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top)];
  }
}

/** A control named as the log says it: its id, its label or title, or its text. */
function controlName(el: HTMLElement): string {
  const words = el.getAttribute('aria-label') || el.title || el.textContent?.trim().replace(/\s+/g, ' ') || '';
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${words ? ` "${words.slice(0, NAME_CHARS)}"` : ''}`;
}
