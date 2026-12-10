// How a stroke of each kind of tool runs (god-types.ts `Run`): one driver for each kind, which god mode (god.ts) asks at
// the stroke's start, at each of the page's frames while it is held, when the pointer moves, and when it ends. A new kind of
// tool is one more entry of `DRIVERS`; a new tool of a kind that exists is only its entry in god-tools.ts.
import type { Brushed, GodPage, Settled } from './god-types';
import { heldOf } from './god-types';
import { DELUGE_PACE } from './flood-course';
import type { Stroke } from './god-paint';
import type { Shower } from './meteor';
import type { Storm } from './storm';
import { schedule } from './schedule';

/** A tool with a rate and no tap (`HeldRun.tapS`) paints only once held this long, ms: a tap does nothing. */
const HOLD_MS = 220;

/** What a driver may ask of god mode. */
export interface RunHost {
  readonly stroke: Stroke | null;
  readonly page: GodPage;
  readonly shower: Shower;
  readonly storm: Storm;
  /** Paint where the brush is (`last`: the stroke's last), a paint where the brush moved if it moved far and long enough,
   * and tick the stroke at each of the page's frames while it is held. */
  paint(st: Stroke, last?: boolean): void;
  moved(st: Stroke): void;
  frames(st: Stroke): void;
  /** Launch a wave of the stroke at `now` (ms). */
  launch(st: Stroke, now: number): void;
  /** Draw the water of a lake being dug in its ring, from the stroke's place. */
  fill(st: Stroke): void;
  /** The flames a stroke's settling burnt, for the map's fire (god.ts). */
  burnt(st: Stroke, r: Settled): void;
}

/** What the kind does, as god mode asks. */
export interface Driver {
  /** The stroke began: what it paints at once, and what ticks it. */
  begin(h: RunHost, st: Stroke): void;
  /** A frame while the stroke is held, after the brush followed the sight. */
  tick(h: RunHost, st: Stroke): void;
  /** The pointer of the stroke moved: the brush is where it moved to. */
  move(h: RunHost, st: Stroke): void;
  /** The stroke is let go: its last paint. False: it did nothing, and no settling follows. */
  end(h: RunHost, st: Stroke): boolean;
  /** Of a kind whose effects outlast the stroke: what its settling waits for (`inAir`), what it does when the stroke
   * settles at once (`flush`), the core's answers to its paints (`brushed`) and to its settling (`settled`). */
  inAir?(h: RunHost): boolean;
  flush?(h: RunHost): void;
  brushed?(h: RunHost, st: Stroke, r: Brushed): void;
  settled(h: RunHost, st: Stroke, r: Settled): void;
}

const heldRun: Driver = {
  begin(h, st) {
    const run = heldOf(st.tool)!;
    if (run.storm) h.storm.begin();
    // (A tool with a tap paints at once and each frame; one without begins once held `HOLD_MS`.)
    if (run.tapS === undefined) st.held = schedule.after(HOLD_MS, () => { if (h.stroke !== st) return; h.frames(st); h.paint(st); });
    else h.frames(st);
  },
  tick(h, st) { if (!st.waiting) h.paint(st); },
  move() {},
  end(h, st) {
    const run = heldOf(st.tool)!;
    if (run.storm) h.storm.release();
    if (run.tapS === undefined && !st.sent) { h.page.redraw(); return false; }
    h.paint(st, true);
    // (A storm's rain runs over the land as the flood's course, from the rain the stroke kept.)
    if (run.storm) h.page.course.rain(DELUGE_PACE, performance.now());
    return true;
  },
  settled: (h, st, r) => h.burnt(st, r),
};

const onceRun: Driver = {
  begin(h, st) { h.paint(st); h.fill(st); },
  tick() {},
  move() {},
  end: () => true,
  settled() {},
};

const dragRun: Driver = {
  begin(h, st) { h.paint(st); h.frames(st); },
  tick(h, st) { h.moved(st); },
  move(h, st) { h.moved(st); },
  end(h, st) {
    if (st.now[0] !== st.last[0] || st.now[1] !== st.last[1]) h.paint(st);
    return true;
  },
  settled() {},
};

const wavesRun: Driver = {
  begin(h, st) { h.launch(st, st.began); h.frames(st); },
  // (A wave each `every` ms of the stroke, at that time whenever the page looks: the same stroke, the same waves.)
  tick(h, st) {
    const every = st.tool.run.kind === 'waves' ? st.tool.run.every : Infinity;
    while (!st.waiting && performance.now() - st.waved >= every) h.launch(st, st.waved += every);
  },
  move() {},
  end: () => true,
  settled() {},
};

const showerRun: Driver = {
  begin(h, st) { h.frames(st); h.shower.begin(); },
  tick() {},
  move() {},
  // (A shower's bodies in the air still land: it settles once the last has, `Shower.landed`.)
  end(h) { h.shower.release(); return true; },
  inAir: h => h.shower.inAir(),
  flush: h => h.shower.flush(),
  // (A shower's landing says whether it struck liquid, and of a settling what burnt; its flood says nothing.)
  brushed(h, st, r) {
    r.afloat?.forEach(w => h.shower.afloat(w));
    if (r.burnt?.length && r.squares) { const s = h.shower.sites(); h.page.burnt(r.squares, st.now, s.lit, s.hotM); }
    h.page.redraw();
  },
  // (A shower's burn grows from its landings, and what they left fades as it plays.)
  settled(h, st, r) {
    if (r.burnt.length) { const s = h.shower.sites(); h.page.burnt(r.squares, st.now, s.lit, s.hotM); }
    h.shower.fade();
  },
};

/** The driver of each kind of `Run`. */
export const DRIVERS = { held: heldRun, once: onceRun, drag: dragRun, waves: wavesRun, shower: showerRun };
