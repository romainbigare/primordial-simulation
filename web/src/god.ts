// God mode on the live map (handover 11): the player picks a tool in the menu and edits the world with a round brush
// (wasm/src/edit/reads.rs `brush`, the core's `World::edit`). Each tool stands in a class (god-tools.ts `godClasses`) with the
// `Run` that says how its stroke goes (god-run.ts); a stroke settles when it ends (the ground built again, what was heated
// burns). The life of the strokes is one pure machine (stroke.ts): this runs what it asks. What a stroke leaves to be taken
// back is in the undo book (undo-book.ts); what the eye sees of it is the list of events (tool-events.ts), moved on once at
// each draw (`draw`). With a mouse the brush is where the pointer is; on a phone it stands at a sight in the middle of the
// map (`GodPage.aim`) and a stroke lasts while the tool's big button is held. This is what the kinds share: the menu
// (god-menu.ts), the strokes and the core's answers to them (god-answers.ts), the question about the place under the
// cursor (`Pointer`), and the brush drawn at its true size (god-draw.ts, god-view.ts).

import { UNCHANGED, amountOf, blowOf, heldOf, type Brushed, type Editor, type GodClass, type GodPage, type GodTool, type Probe, type Settled } from './god-types';
import { litSites } from './god-fire';
import { holdButton } from './god-controls';
import { heatOf, paintWhy, settledNote } from './god-answers';
import { GodMenu } from './god-menu';
import type { Blow } from './blow';
import { bootTurn } from './blow';
import type { Shower } from './meteor';
import type { Storm } from './storm';
import { Effects } from './god-effects';
import { Pointer } from './god-pointer';
import type { Stroke } from './god-paint';
import { Brushwork } from './god-brushwork';
import { schedule } from './schedule';
import { SWEEP_SHARE } from './blow';
import { swipeOf, throwOf } from './swipe';
import { strokeSeed } from './tool-events';
import type { BlowAim } from './tool-specs';
import { DRIVERS, type Driver, type RunHost } from './god-run';
import { FIRST_RADIUS, GodView, RADII_M, SIZE_SHOWN_MS, radiiFor } from './god-view';
import type { BrushSpecs } from './brush-overlay';
import { phaseOf, strokeBusy, strokeForget, strokeStart, strokeStep, strokeTool, type Point, type StrokeEvent, type StrokePhase, type StrokeState, type StrokeTodo, type Wait } from './stroke';
import { undoBook } from './undo-book';

/** A stroke of a tool that rests (`GodTool.rests`) settles this long after the brush was let go, ms, unless a stroke of
 * it begins before then and goes on with it: a short lift of the brush does not settle the world (a pause of the core
 * of a few hundred ms). */
const SHAPE_REST_MS = 400;

/** The points of a stroke's hand are kept this long, ms (a swipe reads the last of them, `SWIPE_WINDOW_MS`). */
const BEATS_KEPT_MS = 400;

/** The driver of the kind of tool `t`'s stroke. */
const driverOf = (t: GodTool): Driver => DRIVERS[t.run.kind];

/** What the strokes of tool `t` wait for once let go. */
const waitsOf = (t: GodTool): Wait[] => (t.rests ? ['landed'] : driverOf(t).waits(t));

export class God implements RunHost {
  private tool: GodTool | null = null;
  private radius = RADII_M[FIRST_RADIUS];
  /** The life of the strokes (stroke.ts), the strokes it has not done with (by number), and what to take back of each. */
  private life: StrokeState = strokeStart();
  private open = new Map<number, Stroke>();
  private book = undoBook();
  /** What the last paint or stroke says to the player: the plain reason the last paint edited none of the cells under it
   * ('': it did, or none was asked), and what the last stroke did that the player should know ('': nothing). */
  private says = { why: '', note: '' };
  /** What waits for the world to be settled (`whenSettled`). */
  private quiet: (() => void)[] = [];
  private pointer: Pointer;
  /** The button held for a stroke where the brush stands at the sight (`GodPage.aim`), the menu it stands in, the paints of
   * a stroke with the trail of a planting, and the shower, storm and waves (god-effects.ts). */
  private holdButton: HTMLButtonElement;
  private menu: GodMenu;
  private work: Brushwork;
  private fx: Effects;
  private view = new GodView();

  /** `editor`: the live world's, where there is one; `classes`: the tools, in their classes. */
  constructor(readonly page: GodPage, private editor: () => Editor | null, classes: GodClass[]) {
    // (The button starts a stroke at the sight, on a phone alone.)
    this.holdButton = holdButton(() => { const aim = this.page.aim(); return aim !== null && this.start(...aim); }, () => this.end(), (x, y) => this.thumb(x, y));
    this.work = new Brushwork({ page, editor, radiusM: () => this.radius, stroke: () => this.stroke, said: why => { this.says.why = why; } });
    this.pointer = new Pointer({ editor, aiming: () => this.aiming(), drawnAt: () => this.view.drawnAt, toolOn: () => this.tool !== null, redraw: () => page.redraw(), answered: (was, p) => this.answered(was, p) });
    this.fx = new Effects({
      page, editor, radiusM: () => this.radius, said: why => { this.says.why = why; }, stroke: () => this.stroke, current: () => this.current(),
      view: () => this.view.viewed,
    });
    this.menu = new GodMenu(page.holdBox, page.panel, classes, this.holdButton, { pick: t => this.pick(t), undo: () => this.undo(), close: () => page.close(), size: m => this.sized(m) });
    // (A flood's course laid, or none begun: the stroke that waited for it settles; a wave whose water ran nowhere: the tool says so.)
    page.course.pending = () => this.fx.courseStop(this.stroke);
    page.course.onDone = changed => {
      const t = this.current()?.tool;
      if (!changed && t && !heldOf(t)?.storm) this.says.why = t.reason(UNCHANGED);
      this.page.redraw();
    };
    this.show();
  }

  /** Whether the brush stands at the sight (a phone), not under the pointer. */
  aiming(): boolean { return this.page.aim() !== null; }

  /** The tool on and its brush's radius, m; null: none. */
  brushNow(): { tool: string; radius_m: number } | null { return this.tool ? { tool: this.tool.label, radius_m: this.radius } : null; }

  /** The stroke whose brush is down (null: none). */
  get stroke(): Stroke | null { return this.open.get(this.life.held) ?? null; }

  /** The phase the strokes are in (stroke.ts). */
  get phase(): StrokePhase { return phaseOf(this.life); }

  /** The stroke under way or let go and waiting (null: none). */
  private current(): Stroke | null { return this.stroke ?? this.open.get(this.life.waiting?.id ?? -1) ?? null; }

  /** Put the tool away and forget the place: a new world, or god mode closed. A stroke held ends as a stroke does
   * (`end`) and settles at once, so the core's answers to it come in their turn. */
  reset(): void {
    this.end(); this.settleNow(); this.fx.clear();
    this.holdButton.classList.remove('held');
    this.pointer.forget(); this.view.lake = null;
    this.pick(null);
  }

  /** The last stroke can no longer be undone: the world played on (the core forgets it), or a new world came. */
  forgetUndo(): void {
    if (this.life.undoable < 0) return;
    this.book.drop(this.life.undoable);
    this.life = strokeForget(this.life);
    this.show();
  }

  /** How strong the flash of the blasts is now, 0..1 (jolt.ts). */
  flash(): number { return this.fx.jolted.flash; }

  /** How far the map stands shaken now by the waves that broke and the meteors that landed, css px east and south. */
  shake(): [number, number] { return this.fx.jolted.shakePx; }

  /** What the effects over the map show as the last `draw` found it (tool-specs.ts). */
  get effects(): BrushSpecs { return this.fx.shown; }

  /** The meteor shower and the storm, for the drivers of the strokes (god-run.ts). */
  get shower(): Shower { return this.fx.shower; }
  get storm(): Storm { return this.fx.storm; }

  /** The blow of Stomp and Flick, for the drivers of the strokes (god-run.ts). */
  get blow(): Blow { return this.fx.blow; }

  /** Say `why` to the player in plain words, in the bar (the tool's reason). */
  said(why: string): void { this.says.why = why; this.show(); }

  /** Whether a tool is on. */
  toolOn(): boolean { return this.tool !== null; }

  /** Whether a stroke is held now (a finger or the big button is down). */
  stroking(): boolean { return this.life.held >= 0; }

  /** Whether a stroke is under way, let go and waiting, or its settling is still to come: the world holds meanwhile. */
  busy(): boolean { return strokeBusy(this.life); }

  /** Run `f` once the world is settled (save): a stroke let go settles at once, and `f` runs once the core answered
   * every settling asked; never while a stroke is under way. */
  whenSettled(f: () => void): void {
    if (this.stroke) return;
    this.settleNow();
    if (this.busy()) this.quiet.push(f); else f();
  }

  /** One event of the strokes: the machine's next state, and what it asks done. */
  private step(e: StrokeEvent): void {
    const { next, todo } = strokeStep(this.life, e);
    this.life = next;
    for (const t of todo) this.run(t);
  }

  /** What the machine asks of god mode. */
  private run(t: StrokeTodo): void {
    const st = this.open.get(t.id);
    switch (t.do) {
      case 'begin': this.began(t.id, t.at, t.ms, t.resume); break;
      case 'follow': if (st) { this.follow(st, t.at); this.beat(st, this.px(t.at[0]), this.px(t.at[1])); driverOf(st.tool).move(this, st); } break;
      case 'finish': if (st) this.finished(st, t.ms); break;
      case 'settle': if (st) this.asked(st); break;
      case 'revert': this.says.note = ''; this.book.undo(t.id); this.show(); break;
      case 'drop': this.open.delete(t.id); this.book.drop(t.id); this.fx.clear(t.id); break;
    }
  }

  /** The stroke let go settles now: what it waits for is cut short (`settleNow`, `undo`, a new stroke of another tool). */
  private settleNow(): void {
    const w = this.life.waiting;
    if (!w) return;
    this.step({ kind: 'landed', id: w.id });
    this.step({ kind: 'courseLaid', id: w.id });
  }

  /** The stroke let go settles once what it waits for is over (`Wait`): its brush rested `SHAPE_REST_MS` (of a tool that
   * rests), what its tool holds in the air landed, no flood is to come or under way (no wave that has not come ashore, no
   * course not laid). */
  private settleWhenQuiet(now: number): void {
    const w = this.life.waiting, st = this.open.get(w?.id ?? -1);
    if (!w || !st) return;
    const air = !st.tool.rests && (driverOf(st.tool).inAir?.(this) ?? false);
    if (st.tool.rests ? now - st.letGo >= SHAPE_REST_MS : !air) this.step({ kind: 'landed', id: w.id });
    if (this.life.waiting?.id === w.id && !this.floods()) this.step({ kind: 'courseLaid', id: w.id });
  }

  /** Ask the core to settle stroke `st`: a flood's course under way is laid first (the core drops one unlaid when the world
   * settles) and what its tool holds in the air lands. */
  private asked(st: Stroke): void {
    this.page.course.finish();
    driverOf(st.tool).flush?.(this);
    this.editor()?.settle();
  }

  /** Undo the last stroke, once the world is settled, where there is one (the machine waits for the core's answers). */
  undo(): void { this.step({ kind: 'undo' }); }

  /** Put the tool on away: true if one was on. */
  putAway(): boolean {
    if (!this.tool) return false;
    this.pick(null);
    return true;
  }

  /** Take tool `t` (null: none), and say how to use it; the world runs at real time at most while one is on. A stroke under way ends, and
   * where the tool changes, settles at once. */
  private pick(t: GodTool | null): void {
    if (t !== this.tool) { this.end(); this.settleNow(); }
    this.tool = t; this.says.why = ''; this.says.note = '';
    this.life = strokeTool(this.life, t?.rests === true, t ? waitsOf(t) : []);
    if (t?.least && this.radius < t.least) this.radius = radiiFor(t.least)[0];
    this.page.toolOn(t !== null);
    if (t?.run.kind === 'shower' || t?.run.kind === 'waves') this.page.warmEffect(t.run.kind);
    if (t && blowOf(t)?.gesture === 'swipe') this.page.blow.warm();
    this.show(); this.page.redraw();
  }

  /** Follow the pointer on `cv`: the place under it is asked of the core. */
  listen(cv: HTMLCanvasElement): void { this.pointer.listen(cv); }

  /** The core's answer `p` about a place, after `was`: the reason a paint gave is of its own place. */
  private answered(was: Probe | null, p: Probe): void {
    if (!this.stroke && was && was.cell !== p.cell) this.says.why = '';
    if (this.tool) this.page.redraw();
    if (!was || was.cell !== p.cell || was.fire !== p.fire || was.land !== p.land || was.patches !== p.patches) { this.show(); this.page.redraw(); }
  }

  /** A stroke of the tool on starting at (x, y) squares, true; false if no tool is on (the map moves). A stroke under
   * way ends first; a stroke let go goes on as this one where its tool rests (with its paint still awaited), else it
   * settles first. What it does at once and as it is held is its kind's (god-run.ts). */
  start(x: number, y: number): boolean {
    if (!this.tool) return false;
    // (The world holds from here, before the stroke's first message: the player paints on the world they see.)
    this.page.held(true);
    this.end();
    this.pointer.at = [x, y]; this.says.why = ''; this.says.note = '';
    this.step({ kind: 'down', at: [x, y], ms: performance.now() });
    this.page.redraw();
    return true;
  }

  /** Stroke `id` began at `at` (squares) at `ms`, or goes on as the stroke let go (`resume`). */
  private began(id: number, at: Point, ms: number, resume: boolean): void {
    const t = this.tool!, before = this.open.get(id);
    const st: Stroke = { tool: t, last: [at[0], at[1], ms], began: ms, now: at, path: [], waved: ms, sent: before?.sent ?? 0, letGo: 0, waiting: before?.waiting ?? false, covered: 0, added: 0, progress: -1, lit: 0, id, from: [at[0], at[1]], beats: [] };
    this.open.set(id, st);
    if (!resume) {
      // (Taken back last first: the effects, the flood's last frame, the bodies, the world's edit.)
      this.book.keep(id, () => this.editor()?.undo());
      this.book.keep(id, () => this.page.undid(id));
      this.book.keep(id, () => this.page.course.forget());
      this.book.keep(id, () => this.fx.clear(id));
    }
    driverOf(t).begin(this, st);
    this.page.stroked(true, at, t.label, this.radius);
  }

  /** The brush of stroke `st` was let go at `ms`: its kind's last paint; a stroke that did nothing is dropped. */
  private finished(st: Stroke, ms: number): void {
    st.letGo = ms;
    this.page.stroked(false, st.now, st.tool.label, this.radius);
    if (!driverOf(st.tool).end(this, st)) {
      this.step({ kind: 'cancel' });
      if (!this.busy()) this.page.held(false);
      return;
    }
    this.settleWhenQuiet(ms);
  }

  /** A lake's water is drawn in its ring from the tap of stroke `st` (`Lake`). */
  fill(st: Stroke): void {
    this.view.lake = { at: [st.now[0], st.now[1]], radius: this.radius, ink: st.tool.ink, began: st.began, from: this.page.ground()[0], settled: 0 };
  }

  /** Paint where the brush of stroke `st` is, and paint where the brush moved (god-brushwork.ts). */
  paint(st: Stroke, last = false): void { this.work.paint(st, last); }
  moved(st: Stroke): void { this.work.moved(st); }

  /** A frame of stroke `st` while held, at `now` (ms): the brush follows the sight where it stands there; the rest is its kind's. */
  private tickStroke(st: Stroke, now: number): void {
    const aim = this.page.aim();
    if (aim) { this.follow(st, aim); this.pointer.at = aim; }
    driverOf(st.tool).tick(this, st, now);
  }

  /** A wave of stroke `st` launched at `now` (ms): see `Floods.launch`. */
  launch(st: Stroke, now: number): void { this.fx.floods.launch(st, now); }

  /** The brush of stroke `st` is at `at` (squares) now: of a tool that follows the path, where it was is kept. */
  private follow(st: Stroke, at: Point): void {
    if (at[0] === st.now[0] && at[1] === st.now[1]) return;
    if (heldOf(st.tool)?.follows) st.path.push(st.now);
    st.now = at;
  }

  /** `squares` in css px, at the scale the map was last drawn at (1 where it was not). */
  private px(squares: number): number { return squares * (this.view.drawnAt?.[2] ?? 1); }

  /** The hand of stroke `st` is at (`x`, `y`) css px now: the last of its points are kept, in m on the ground at the scale the map is drawn at, for a swipe (swipe.ts). */
  private beat(st: Stroke, x: number, y: number): void {
    const ms = performance.now(), mPerPx = this.page.squareM() / (this.view.drawnAt?.[2] ?? 1);
    st.beats.push([x * mPerPx, y * mPerPx, ms]);
    while (st.beats.length > 0 && ms - st.beats[0][2] > BEATS_KEPT_MS) st.beats.shift();
  }

  /** The thumb is at (`x`, `y`) css px on the big button: the hand of the stroke held (a phone's brush stands at the sight). */
  thumb(x: number, y: number): void {
    const st = this.stroke;
    if (st) this.beat(st, x, y);
  }

  /** The pointer of the stroke moved to (x, y) squares. */
  move(x: number, y: number): void { this.step({ kind: 'move', at: [x, y], ms: performance.now() }); }

  /** The stroke ends: its kind's last paint, and it settles once what its tool waits for is over. */
  end(): void {
    const st = this.stroke;
    if (st) this.step({ kind: 'up', at: st.now, ms: performance.now() });
  }

  /** Whether a flood is to come or under way: a wave that has not come ashore, or a course not laid. */
  floods(): boolean { return this.fx.floods.comingAshore() || this.page.course.running(); }

  /** The core's answer to a paint: the heat it holds, or the reason, where it edited none of its cells (a lake that was
   * not dug draws no water). */
  brushed(r: Brushed): void {
    const st = this.open.get(this.life.asked[0] ?? this.life.waiting?.id ?? this.life.held);
    if (!st) return;
    st.waiting = false;
    // (A blow tells the sprite layer who died even where none did: the bodies it laid are let go.)
    if (r.slain) this.page.slain(r.slain, st.id);
    const own = driverOf(st.tool).brushed;
    if (own) { own(this, st, r); return; }
    const heat = r.cells.filter(c => c.progress !== undefined);
    if (heat.length) this.heated(st, heat); else this.says.why = paintWhy(st.tool, r);
    if (amountOf(st.tool) && !r.changed) this.view.lake = null;
    this.page.redraw();
  }

  /** Heat's answer: the progress under the brush, and why none would light there; a tool whose fire runs on its own
   * (`settlesLit`) ends its stroke once a cell under it lights, so the fire spreads at once. */
  private heated(st: Stroke, cells: Brushed['cells']): void {
    const heat = heatOf(st.tool, cells);
    st.progress = heat.progress;
    if (st.progress >= 1 && !st.lit) st.lit = performance.now();
    this.says.why = heat.why;
    if (st === this.stroke && heldOf(st.tool)?.settlesLit && heat.lights) this.end();
  }

  /** The core's answer to the stroke's end: the cells it burnt, to the page, from where the stroke ended. */
  settled(r: Settled): void {
    const id = this.life.asked[0], st = this.open.get(id ?? -1);
    if (!st) return;
    this.open.delete(st.id);
    this.step({ kind: 'settledBy', id: st.id, undo: r.undo });
    if (this.view.lake && amountOf(st.tool)) this.view.lake.settled = performance.now();
    if (st.tool.trails) { this.work.trail = null; this.page.redraw(); }
    if (r.unplanted) this.says.why = st.tool.reason(r.unplanted);
    if (r.unrained) this.says.why = st.tool.reason(r.unrained);
    if (r.slain.length) this.page.slain(r.slain, st.id);
    // (What a stroke did is said only while it is the last: not once another tool is on or another stroke began.)
    const last = st.tool === this.tool && !this.busy();
    if (last) this.says.note = settledNote(st, r) || this.says.note;
    this.show();
    if (!this.busy()) { this.page.held(false); this.quiet.splice(0).forEach(f => f()); }
    driverOf(st.tool).settled(this, st, r);
  }

  /** The flames a settling burnt (`Settled.burnt`), to the map's fire from where the stroke ended, and the fire of the
   * brush drawn on, where the ground lit, till the map's own has begun. */
  burnt(st: Stroke, r: Settled): void {
    if (!r.burnt.length) return;
    const m = this.page.squareM();
    this.page.burnt(r.squares, st.now, litSites([st.now[0] * m, st.now[1] * m], this.radius, st.progress).map(s => [s.x, s.y]));
    this.view.lingered(st);
  }

  /** A frame at `now` (ms): the held stroke goes on, the effects move on, a stroke let go settles if it can, and the senses
   * are told what the events do (`Effects.tick`). The one tick of every tool's effects. */
  private tick(now: number): void {
    const st = this.stroke;
    if (st) this.tickStroke(st, now);
    this.fx.tick(now / 1000);
    this.settleWhenQuiet(now);
  }

  /** Over the map, with its corner at (ox, oy) and a square `s` pixels: the brush at its true size (god-view.ts). The
   * events move on and the effects under way are found for the GPU (`effects`); the place under the brush asked of the core
   * as the map moves, at the sight (a phone). */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number): void {
    const aim = this.page.aim(), now = performance.now();
    const W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    this.tick(now);
    if (this.tool && aim && !this.stroke && (!this.pointer.at || this.pointer.at[0] !== aim[0] || this.pointer.at[1] !== aim[1])) { this.pointer.at = aim; this.pointer.ask(); }
    const shown = this.fx.specs(now / 1000, (H / s) * this.page.squareM(), this.page.squareM(), this.aimOf(now));
    if (this.stroke || this.life.waiting || this.fx.alive(now / 1000)) this.page.redraw();
    this.view.filling(ctx, ox, oy, s, now, this.page);
    this.view.viewed = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    this.view.drawnAt = [ox, oy, s];
    if (this.work.trail) this.view.trail(ctx, ox, oy, s, this.work.trail, this.page.squareM());
    if (!this.tool || !this.pointer.at) return;
    shown.fire = this.view.brush(ctx, { tool: this.tool, at: this.pointer.at, aim, why: this.says.why || this.tool.why(this.pointer.probe), radius: this.radius, stroke: this.stroke, burning: this.stroke ?? this.open.get(this.life.asked[0] ?? -1) ?? null, now, ox, oy, s }, this.page);
  }

  /** Where a blow would strike, for the effects to lay its shadow there (null: no tool of that kind, or no place yet): of a tap, the
   * boot's sole as the stroke to come will turn it, at the brush; of a swipe, the fingertip at the brush and, while the hand
   * moves, the strip it would sweep the way the hand goes (as far as the hand's speed would throw). */
  private aimOf(now: number): BlowAim | null {
    const t = this.tool, run = t && blowOf(t), held = this.stroke;
    if (!run) return null;
    if (run.gesture === 'tap') return held || !this.pointer.at ? null : { finger: false, at: this.pointer.at, sizeM: run.sizeM(), turn: bootTurn(strokeSeed(this.life.strokes + 1)), way: null, trackM: 0 };
    const at = held ? held.from : this.pointer.at;
    if (!at) return null;
    const swipe = held ? swipeOf(held.beats, now) : null;
    return { finger: true, at, sizeM: run.sizeM(), turn: 0, way: swipe?.way ?? null, trackM: swipe ? SWEEP_SHARE * throwOf(swipe.speed) : 0 };
  }

  /** The menu as god mode stands: the tool on, the place under the brush, the brush's sizes, whether a stroke can be
   * undone, and what the last stroke did that the player should know. */
  private show(): void {
    // (A stroke let go is undone once it settled, `undo`.)
    this.menu.show({ tool: this.tool, probe: this.pointer.probe, radius: this.radius, radii: radiiFor(this.tool?.least), all: RADII_M, undoable: this.life.undoable >= 0 || this.life.waiting !== null, note: this.says.note });
  }

  /** Take the brush's radius `m`; it shows its size on the map for `SIZE_SHOWN_MS`. */
  private sized(m: number): void {
    this.radius = m; this.view.sizeShownTill = performance.now() + SIZE_SHOWN_MS;
    this.show(); this.page.redraw();
    schedule.after(SIZE_SHOWN_MS, () => this.page.redraw());
  }
}
