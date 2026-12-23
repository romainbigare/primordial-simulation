// How a stroke of each kind of tool runs (god-types.ts `Run`): one driver for each kind, which the events (events.ts) ask at
// the stroke's start, at each of the page's frames while it is held, when the pointer moves, and when it ends. A new kind of
// tool is one more entry of `DRIVERS`; a new tool of a kind that exists is only its entry in god-tools.ts.
import type { Brushed, GodPage, Settled } from './god-types';
import { NO_SWIPE, blowOf, heldOf } from './god-types';
import { DELUGE_PACE } from './flood-course';
import { scene } from './scene-clock';
import type { Stroke } from './god-paint';
import type { Blow } from './blow';
import type { Shower } from './meteor';
import type { Storm } from './storm';
import { swipeOf } from './swipe';
import { strokeSeed } from './tool-events';

/** A tool with a rate and no tap (`HeldRun.tapS`) paints only once held this long, ms: a tap does nothing. */
const HOLD_MS = 220;

/** What a driver may ask of the events. */
export interface RunHost {
  readonly stroke: Stroke | null;
  readonly page: GodPage;
  readonly shower: Shower;
  readonly storm: Storm;
  readonly blow: Blow;
  /** Say `why` to the player in plain words (the tool's reason). */
  said(why: string): void;
  /** Paint where the brush is (`last`: the stroke's last), and a paint where the brush moved if it moved far and long enough. */
  paint(st: Stroke, last?: boolean): void;
  moved(st: Stroke): void;
  /** Launch a wave of the stroke at `now` (ms). */
  launch(st: Stroke, now: number): void;
  /** Draw the water of a lake being dug in its ring, from the stroke's place. */
  fill(st: Stroke): void;
  /** The flames a stroke's settling burnt, for the map's fire (events.ts). */
  burnt(st: Stroke, r: Settled): void;
}

/** What the kind does, as the events ask. */
export interface Driver {
  /** The stroke began: what it paints at once. */
  begin(h: RunHost, st: Stroke): void;
  /** A frame while the stroke is held (at `now`, ms), after the brush followed the sight. */
  tick(h: RunHost, st: Stroke, now: number): void;
  /** The pointer of the stroke moved: the brush is where it moved to. */
  move(h: RunHost, st: Stroke): void;
  /** The stroke is let go: its last paint. False: it did nothing, and no settling follows. */
  end(h: RunHost, st: Stroke): boolean;
  /** The core's answers to its paints, of a kind that has its own (`brushed`), and to its event's settling (`settled`). */
  brushed?(h: RunHost, st: Stroke, r: Brushed): void;
  settled(h: RunHost, st: Stroke, r: Settled): void;
}

const heldRun: Driver = {
  begin(h, st) { if (heldOf(st.tool)!.storm) h.storm.begin(st.id, strokeSeed(st.id), st.began / 1000); },
  // (A tool with a tap paints at each frame; one without begins once held `HOLD_MS`.)
  tick(h, st, now) { if (!st.waiting && (heldOf(st.tool)!.tapS !== undefined || now - st.began >= HOLD_MS)) h.paint(st); },
  move() {},
  end(h, st) {
    const run = heldOf(st.tool)!;
    if (run.storm) h.storm.release(st.letGo / 1000);
    if (run.tapS === undefined && !st.sent) { h.page.redraw(); return false; }
    h.paint(st, true);
    // (A storm's rain runs over the land as the flood's course, from the rain the stroke kept.)
    if (run.storm) h.page.course.rain(DELUGE_PACE, scene.ms());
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
  begin(h, st) { h.paint(st); },
  tick(h, st) { h.moved(st); },
  move(h, st) { h.moved(st); },
  end(h, st) {
    if (st.now[0] !== st.last[0] || st.now[1] !== st.last[1]) h.paint(st);
    return true;
  },
  settled() {},
};

const wavesRun: Driver = {
  begin(h, st) { h.launch(st, st.began); },
  // (A wave each `every` ms of the stroke, at that time whenever the page looks: the same stroke, the same waves.)
  tick(h, st, now) {
    const every = st.tool.run.kind === 'waves' ? st.tool.run.every : Infinity;
    while (!st.waiting && now - st.waved >= every) h.launch(st, st.waved += every);
  },
  move() {},
  end: () => true,
  settled() {},
};

const showerRun: Driver = {
  begin(h, st) { h.shower.begin(st.id, strokeSeed(st.id), st.began / 1000); },
  tick() {},
  move() {},
  // (A shower's bodies in the air still land: its event goes on till the last has.)
  end(h) { h.shower.release(); return true; },
  // (A shower's landing says whether it struck liquid, and the first on land has lit its fire: events.ts `stir`. Of a
  // settling within it, what burnt.)
  brushed(h, st, r) {
    r.afloat?.forEach(w => h.shower.afloat(w));
    if (!st.lit && r.afloat?.includes(false)) st.lit = performance.now();
    if (r.burnt?.length && r.squares) { const s = h.shower.sites(); h.page.burnt(r.squares, st.now, s.lit, s.hotM); }
    h.page.redraw();
  },
  // (A shower's burn grows from its landings, and what they left fades as it plays.)
  settled(h, st, r) {
    if (r.burnt.length) { const s = h.shower.sites(); h.page.burnt(r.squares, st.now, s.lit, s.hotM); }
    h.shower.fade();
  },
};

const blowRun: Driver = {
  // (A tap strikes where its stroke begins, as the press is let go; a swipe, when the stroke ends.)
  begin(h, st) { const run = blowOf(st.tool)!; if (run.gesture === 'tap') h.blow.stomp(st.id, strokeSeed(st.id), st.began / 1000, st.now, run.sizeM(st.grown)); },
  tick() {},
  move() {},
  end(h, st) {
    const run = blowOf(st.tool)!;
    if (run.gesture === 'tap') return true;
    // (The hand's last moments say the way and the speed; a hand that rested throws nothing, and the stroke did nothing.)
    const swipe = swipeOf(st.beats, st.letGo);
    if (!swipe) { h.said(st.tool.reason(NO_SWIPE)); return false; }
    h.blow.flick(st.id, strokeSeed(st.id), st.letGo / 1000, st.from, swipe.way, swipe.speed);
    return true;
  },
  // (The core's answer to a blow says who died (`Brushed.slain`, taken by the events); it changed the ground.)
  brushed(h) { h.page.redraw(); },
  settled() {},
};

/** The driver of each kind of `Run`. */
export const DRIVERS = { held: heldRun, once: onceRun, drag: dragRun, waves: wavesRun, shower: showerRun, blow: blowRun };
