// How a stroke of each kind of tool runs (god-types.ts `Run`): one driver for each kind, which god mode (god.ts) asks at
// the stroke's start, at each of the page's frames while it is held, when the pointer moves, and when it ends. A new kind of
// tool is one more entry of `DRIVERS`; a new tool of a kind that exists is only its entry in god-tools.ts.
import type { Brushed, GodPage, GodTool, Settled } from './god-types';
import { NO_SWIPE, blowOf, heldOf } from './god-types';
import { DELUGE_PACE } from './flood-course';
import { scene } from './scene-clock';
import type { Stroke } from './god-paint';
import type { Blow } from './blow';
import type { Shower } from './meteor';
import type { Storm } from './storm';
import type { Wait } from './stroke';
import { swipeOf } from './swipe';
import { strokeSeed } from './tool-events';

/** A tool with a rate and no tap (`HeldRun.tapS`) paints only once held this long, ms: a tap does nothing. */
const HOLD_MS = 220;

/** What a driver may ask of god mode. */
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
  /** The flames a stroke's settling burnt, for the map's fire (god.ts). */
  burnt(st: Stroke, r: Settled): void;
}

/** What the kind does, as god mode asks. */
export interface Driver {
  /** What a stroke of tool `t` let go waits for before it settles (a tool that rests also waits for its brush to rest). */
  waits(t: GodTool): Wait[];
  /** The stroke began: what it paints at once. */
  begin(h: RunHost, st: Stroke): void;
  /** A frame while the stroke is held (at `now`, ms), after the brush followed the sight. */
  tick(h: RunHost, st: Stroke, now: number): void;
  /** The pointer of the stroke moved: the brush is where it moved to. */
  move(h: RunHost, st: Stroke): void;
  /** The stroke is let go: its last paint. False: it did nothing, and no settling follows. */
  end(h: RunHost, st: Stroke): boolean;
  /** Of a kind whose effects outlast the stroke: whether they are still in the air (`inAir`), what it does when the stroke
   * settles at once (`flush`), the core's answers to its paints (`brushed`) and to its settling (`settled`). */
  inAir?(h: RunHost): boolean;
  flush?(h: RunHost): void;
  brushed?(h: RunHost, st: Stroke, r: Brushed): void;
  settled(h: RunHost, st: Stroke, r: Settled): void;
}

const heldRun: Driver = {
  waits: t => (heldOf(t)?.storm ? ['course'] : []),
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
  waits: () => [],
  begin(h, st) { h.paint(st); h.fill(st); },
  tick() {},
  move() {},
  end: () => true,
  settled() {},
};

const dragRun: Driver = {
  waits: () => [],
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
  waits: () => ['course'],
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
  waits: () => ['landed', 'course'],
  begin(h, st) { h.shower.begin(st.id, strokeSeed(st.id), st.began / 1000); },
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

const blowRun: Driver = {
  waits: () => ['landed'],
  // (A tap strikes where the stroke begins, at once; a swipe, where the hand is let go.)
  begin(h, st) { const run = blowOf(st.tool)!; if (run.gesture === 'tap') h.blow.stomp(st.id, strokeSeed(st.id), st.began / 1000, st.now, run.sizeM()); },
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
  // (What a blow has in the air, the boot's fall and the bodies thrown, still lands: it settles once the last has.)
  inAir: h => h.blow.inAir(),
  flush: h => h.blow.flush(),
  // (The core's answer to a blow says who died (`Brushed.slain`, taken by god mode); it changed the ground.)
  brushed(h) { h.page.redraw(); },
  settled() {},
};

/** The driver of each kind of `Run`. */
export const DRIVERS = { held: heldRun, once: onceRun, drag: dragRun, waves: wavesRun, shower: showerRun, blow: blowRun };
