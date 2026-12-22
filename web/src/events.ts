// What goes on in the world after the player's hand (handover 11): the one owner of the events. An event is what a stroke
// of a god tool starts, with every stroke pressed while it still goes on, until nothing of it moves; then the core settles
// it once and one Undo takes it all back. This holds the strokes' life (stroke.ts), the open strokes, the undo book
// (undo-book.ts), the effects (god-effects.ts), the paints (god-brushwork.ts), the marks on the map (event-marks.ts), the
// flood's course (flood-course.ts), the world's hold and what waits for the event to end. The page's clock moves it on at
// each turn (`step`), whether or not god mode is open and whether or not the map is drawn; god mode (god.ts) is only the
// hand that presses, moves and lets go.
import { UNCHANGED, amountOf, heldOf, type Brushed, type Editor, type GodPage, type GodTool, type Settled } from './god-types';
import { litSites } from './god-fire';
import { heatOf, paintWhy, settledNote } from './god-answers';
import { Effects } from './god-effects';
import { Brushwork } from './god-brushwork';
import { EventMarks } from './event-marks';
import { DRIVERS, type Driver, type RunHost } from './god-run';
import type { Blow } from './blow';
import type { Shower } from './meteor';
import type { Storm } from './storm';
import type { BrushSpecs } from './brush-overlay';
import type { BlowAim } from './tool-specs';
import type { Beat } from './swipe';
import { follow, handBeat, type Stroke } from './god-paint';
import { phaseOf, strokeBusy, strokeForget, strokeStart, strokeStep, type Point, type StrokeEvent, type StrokePhase, type StrokeState, type StrokeTodo } from './stroke';
import { undoBook } from './undo-book';

/** A stroke of a tool that rests (`GodTool.rests`) is quiet this long after its brush was let go, ms: a short lift of the
 * brush does not settle the world (a pause of the core of a few hundred ms). */
const SHAPE_REST_MS = 400;

/** The driver of the kind of tool `t`'s stroke. */
const driverOf = (t: GodTool): Driver => DRIVERS[t.run.kind];

/** What the events ask of the hand (god mode): the tool in it and its brush's radius, m, what to tell the player (why the
 * last paint edited nothing; what a settled event did), the menu drawn anew, and a burn whose fire the brush draws on. */
export interface Hand {
  tool(): GodTool | null;
  radiusM(): number;
  said(why: string): void;
  note(note: string): void;
  show(): void;
  lingered(st: Stroke): void;
}

/** The hand before god mode takes it. */
const NO_HAND: Hand = { tool: () => null, radiusM: () => 0, said() {}, note() {}, show() {}, lingered() {} };

export class WorldEvents implements RunHost {
  hand = NO_HAND;
  private life: StrokeState = strokeStart();
  /** The strokes of the events the core has not settled, by number. */
  private strokes = new Map<number, Stroke>();
  private book = undoBook();
  /** The stroke of each paint the core has not answered, oldest first (it answers in the order asked). */
  private sentBy: number[] = [];
  /** What waits for the event to be over (`whenSettled`). */
  private quiet: (() => void)[] = [];
  /** The tool and the hand's points of the stroke beginning. */
  private taking: { tool: GodTool; beats: Beat[] } | null = null;
  private work: Brushwork;
  private fx: Effects;
  private marks = new EventMarks();
  /** The part of the map in view as last drawn, squares (west, north, east, south), and the css px a square took. */
  private viewed: [number, number, number, number] | null = null;
  private scale = 1;

  /** `editor`: the live world's, where there is one. */
  constructor(readonly page: GodPage, private editor: () => Editor | null) {
    const radiusM = () => this.hand.radiusM(), said = (why: string) => this.hand.said(why), sent = (st: Stroke) => this.sent(st);
    this.work = new Brushwork({ page, editor, radiusM, marks: this.marks, sent, said });
    this.fx = new Effects({
      page, editor, radiusM, said, sent, stroke: () => this.stroke,
      strokeOf: id => { const st = this.strokes.get(id); return st && st.event === this.life.live ? st : undefined; }, view: () => this.viewed,
    });
    // (A flood's course laid, or none begun: a wave whose water ran nowhere says so.)
    page.course.pending = () => this.fx.courseStop(this.stroke);
    page.course.onDone = changed => {
      const t = [...this.strokes.values()].at(-1)?.tool;
      if (!changed && t && !heldOf(t)?.storm) this.hand.said(t.reason(UNCHANGED));
      this.page.redraw();
    };
  }

  /** The stroke whose brush is down (null: none). */
  get stroke(): Stroke | null { return this.strokes.get(this.life.held) ?? null; }

  /** The newest stroke of the events the core has not settled (null: none). */
  get latest(): Stroke | null { return [...this.strokes.values()].at(-1) ?? null; }

  /** The phase the strokes are in (stroke.ts). */
  get phase(): StrokePhase { return phaseOf(this.life); }

  /** The number the next stroke takes (the aim shows what its seed will draw). */
  get nextStroke(): number { return this.life.strokes + 1; }

  /** Whether a brush is down, an event goes on or its settling is still to come: the world holds meanwhile. */
  busy(): boolean { return strokeBusy(this.life); }

  /** Whether there is something an Undo would take back. */
  undoable(): boolean { return this.life.undoable >= 0 || this.life.live >= 0 || this.life.asked.length > 0; }

  /** Whether something waits for the event to be over (`whenSettled`). */
  waiting(): boolean { return this.quiet.length > 0; }

  get shower(): Shower { return this.fx.shower; }
  get storm(): Storm { return this.fx.storm; }
  get blow(): Blow { return this.fx.blow; }

  /** How strong the flash of the blasts is now, 0..1, and how far the map stands shaken, css px east and south (jolt.ts). */
  flash(): number { return this.fx.jolted.flash; }
  shake(): [number, number] { return this.fx.jolted.shakePx; }

  /** What the effects over the map showed as `specs` last found it (tool-specs.ts). */
  get effects(): BrushSpecs { return this.fx.shown; }

  /** What the effects show at `now` (ms), for a view `viewM` m tall, with where a blow would strike (`aim`: null for none). */
  specs(now: number, viewM: number, aim: BlowAim | null): BrushSpecs { return this.fx.specs(now / 1000, viewM, this.page.squareM(), aim); }

  /** Whether any effect still shows or moves. */
  alive(now: number): boolean { return this.busy() || this.fx.alive(now / 1000); }

  /** The map was drawn with its corner at (ox, oy) css px, a square `s` css px, `w` by `h` css px of it in view: the marks
   * of the events are drawn on it. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, w: number, h: number, now: number): void {
    this.viewed = [-ox / s, -oy / s, (w - ox) / s, (h - oy) / s];
    this.scale = s;
    this.marks.draw(ctx, ox, oy, s, now, this.page);
  }

  /** The brush of tool `t` comes down at `at` (squares) at `ms`, its hand having moved through `beats` (a finger that aimed
   * before it acted): a stroke of the event that goes on, or of a new one. */
  down(t: GodTool, at: Point, ms: number, beats: Beat[] = []): void {
    // (The world holds from here, before the stroke's first message: the player paints on the world they see.)
    this.page.held(true);
    this.taking = { tool: t, beats };
    this.input({ kind: 'down', at, ms });
  }

  /** The pointer of the stroke moved to `at` (squares). */
  move(at: Point): void { this.input({ kind: 'move', at, ms: performance.now() }); }

  /** The brush is let go (nothing where it is not down). */
  up(ms = performance.now()): void { if (this.stroke) this.input({ kind: 'up', at: this.stroke.now, ms }); }

  /** The thumb is at (`x`, `y`) css px on the big button: the hand of the stroke held (a phone's brush stands at the sight). */
  thumb(x: number, y: number): void {
    const st = this.stroke;
    if (st) this.beat(st, x, y);
  }

  /** The hand of stroke `st` is at (`x`, `y`) css px now, at the scale the map is drawn at. */
  private beat(st: Stroke, x: number, y: number): void { handBeat(st.beats, x, y, this.page.squareM() / this.scale); }

  /** Undo the last event: one that goes on is cut short, then taken back once the core settled it. */
  undo(): void { this.input({ kind: 'undo' }); }

  /** Run `f` once no event goes on and the core answered every settling asked (save). */
  whenSettled(f: () => void): void { if (this.busy()) this.quiet.push(f); else f(); }

  /** The last event can no longer be undone: the world played on (the core forgets it). */
  forgetUndo(): void {
    if (this.life.undoable < 0) return;
    this.book.drop(this.life.undoable);
    this.life = strokeForget(this.life);
    this.hand.show();
  }

  /** The world went away (a new world, a tape, a load): every event ends at once, and nothing of them stays. */
  reset(): void {
    this.fx.clear();
    this.marks.clear();
    this.page.course.forget();
    this.strokes.clear();
    this.sentBy = [];
    this.quiet = [];
    this.book = undoBook();
    this.life = strokeStart();
    this.page.held(false);
  }

  /** A turn of the page's clock at `now` (ms): the held stroke goes on, the effects move on, and an event of which nothing
   * moves any more is settled; while it moves, a fire a stroke of it lit is settled at once, so it burns on the map. */
  step(now: number): void {
    const st = this.stroke;
    if (st) this.tickStroke(st, now);
    this.fx.tick(now / 1000);
    if (this.life.live >= 0 && this.life.held < 0) {
      if (this.isQuiet(now)) this.input({ kind: 'quiet' });
      else this.stir();
    }
    if (this.busy() || this.fx.alive(now / 1000)) this.page.redraw();
  }

  /** Whether nothing of the event that goes on moves any more: nothing in the air or to come ashore, no flood's course,
   * and no brush of a tool that rests let go just now. */
  private isQuiet(now: number): boolean {
    if (this.fx.moving() || this.page.course.running()) return false;
    return this.ofEvent(this.life.live).every(st => !st.tool.rests || now - st.letGo >= SHAPE_REST_MS);
  }

  /** A fire lit by a stroke of an event that still goes on is settled within it (`Editor.settleWithin`). */
  private stir(): void {
    for (const st of this.ofEvent(this.life.live)) {
      if (!st.lit || st.stirred) continue;
      st.stirred = true;
      this.sent(st);
      this.editor()?.settleWithin();
    }
  }

  private ofEvent(event: number): Stroke[] { return [...this.strokes.values()].filter(st => st.event === event); }

  /** One input of the strokes: the machine's next state, and what it asks done. */
  private input(e: StrokeEvent): void {
    const { next, todo } = strokeStep(this.life, e);
    this.life = next;
    for (const t of todo) this.run(t);
  }

  /** What the machine asks. */
  private run(t: StrokeTodo): void {
    switch (t.do) {
      case 'begin': this.began(t.id, t.event, t.at, t.ms); break;
      case 'follow': { const st = this.strokes.get(t.id); if (st) { follow(st, t.at); this.beat(st, t.at[0] * this.scale, t.at[1] * this.scale); driverOf(st.tool).move(this, st); } break; }
      case 'finish': { const st = this.strokes.get(t.id); if (st) this.finished(st, t.ms); break; }
      // (What moves of the event stops; the course under way is laid by the settling, and the undo takes it back.)
      case 'stop': this.fx.clear(); this.marks.clear(); this.page.course.forget(); break;
      case 'settle': this.editor()?.settle(); break;
      case 'revert': this.hand.note(''); this.book.undo(t.event); this.hand.show(); break;
      case 'drop': this.strokes.delete(t.id); this.fx.clear(t.id); break;
    }
  }

  /** Stroke `id` of event `event` began at `at` (squares) at `ms`. */
  private began(id: number, event: number, at: Point, ms: number): void {
    const { tool: t, beats } = this.taking!, first = !this.ofEvent(event).length;
    const st: Stroke = { tool: t, last: [at[0], at[1], ms], began: ms, now: at, path: [], waved: ms, sent: 0, letGo: 0, waiting: false, covered: 0, added: 0, progress: -1, lit: 0, id, event, stirred: false, from: [at[0], at[1]], beats };
    this.strokes.set(id, st);
    // (Taken back last first: the effects, the bodies, the flood's last frame, the world's edit.)
    if (first) {
      this.book.keep(event, () => this.editor()?.undo());
      this.book.keep(event, () => this.page.course.forget());
    }
    this.book.keep(event, () => this.page.undid(id));
    this.book.keep(event, () => this.fx.clear(id));
    driverOf(t).begin(this, st);
    this.page.stroked(true, at, t.label, this.hand.radiusM());
  }

  /** The brush of stroke `st` was let go at `ms`: its kind's last paint; a stroke that did nothing is dropped. */
  private finished(st: Stroke, ms: number): void {
    st.letGo = ms;
    this.page.stroked(false, st.now, st.tool.label, this.hand.radiusM());
    if (driverOf(st.tool).end(this, st)) return;
    this.input({ kind: 'cancel', id: st.id });
    if (!this.busy()) this.over();
  }

  /** No event goes on any more: what waited runs, and the world is let go. */
  private over(): void {
    this.quiet.splice(0).forEach(f => f());
    this.page.held(false);
  }

  /** A paint of stroke `st` was sent to the core: its answer is its. */
  private sent(st: Stroke): void {
    st.waiting = true; st.sent++;
    this.sentBy.push(st.id);
  }

  said(why: string): void { this.hand.said(why); this.hand.show(); }

  /** A lake's water is drawn in its ring from the tap of stroke `st` (`Lake`). */
  fill(st: Stroke): void {
    this.marks.lake = { at: [st.now[0], st.now[1]], radius: this.hand.radiusM(), ink: st.tool.ink, began: st.began, from: this.page.ground()[0], settled: 0 };
  }

  paint(st: Stroke, last = false): void { this.work.paint(st, last); }
  moved(st: Stroke): void { this.work.moved(st); }

  /** A wave of stroke `st` launched at `now` (ms): see `Floods.launch`. */
  launch(st: Stroke, now: number): void { this.fx.floods.launch(st, now); }

  /** A turn of stroke `st` while held, at `now` (ms): the brush follows the sight where it stands there; the rest is its kind's. */
  private tickStroke(st: Stroke, now: number): void {
    const aim = this.page.aim();
    if (aim) follow(st, aim);
    driverOf(st.tool).tick(this, st, now);
  }

  /** The core's answer to the oldest paint not answered: the heat it holds, or the reason, where it edited none of its
   * cells (a lake that was not dug draws no water); of a settling within an event, what burnt. */
  brushed(r: Brushed): void {
    const st = this.strokes.get(this.sentBy.shift() ?? -1);
    if (!st) return;
    st.waiting = false;
    // (A blow tells the sprite layer who died even where none did: the bodies it laid are let go.)
    if (r.slain) this.page.slain(r.slain, st.id);
    const own = driverOf(st.tool).brushed;
    if (own) { own(this, st, r); return; }
    if (r.squares) { this.burnt(st, { burnt: r.burnt ?? [], squares: r.squares } as Settled); return; }
    const heat = r.cells.filter(c => c.progress !== undefined);
    if (heat.length) this.heated(st, heat); else this.hand.said(paintWhy(st.tool, r));
    if (amountOf(st.tool) && !r.changed) this.marks.lake = null;
    this.page.redraw();
  }

  /** Heat's answer: the progress under the brush, and why none would light there; a tool whose fire runs on its own
   * (`settlesLit`) ends its stroke once a cell under it lights, so the fire spreads at once. */
  private heated(st: Stroke, cells: Brushed['cells']): void {
    const heat = heatOf(st.tool, cells);
    st.progress = heat.progress;
    if (st.progress >= 1 && !st.lit) st.lit = performance.now();
    this.hand.said(heat.why);
    if (st === this.stroke && heldOf(st.tool)?.settlesLit && heat.lights) this.up();
  }

  /** The core's answer to an event's settling: the cells it burnt, to the page, and what it did. */
  settled(r: Settled): void {
    const event = this.life.asked[0];
    if (event === undefined) return;
    const list = this.ofEvent(event);
    list.forEach(st => this.strokes.delete(st.id));
    this.input({ kind: 'settledBy', undo: r.undo });
    const last = list.at(-1);
    if (this.marks.lake) this.marks.lake.settled = performance.now();
    if (list.some(st => st.tool.trails)) { this.marks.trails = []; this.page.redraw(); }
    if (last) this.tell(list, last, r);
    this.hand.show();
    if (!this.busy()) this.over();
    // (Each kind of the event's tools once, its newest stroke.)
    for (const st of new Map(list.map(st => [st.tool.run.kind, st])).values()) driverOf(st.tool).settled(this, st, r);
  }

  /** What the settled event of the strokes `list` (`last` the newest) says, and the bodies it killed. */
  private tell(list: Stroke[], last: Stroke, r: Settled): void {
    const newest = [...list].reverse(), planting = newest.find(st => st.tool.trails) ?? last;
    if (r.unplanted) this.hand.said(planting.tool.reason(r.unplanted));
    if (r.unrained) this.hand.said((newest.find(st => heldOf(st.tool)?.storm) ?? last).tool.reason(r.unrained));
    if (r.slain.length) this.page.slain(r.slain, last.id);
    // (What an event did is said only while it is the last and its tool is still in the hand.)
    const note = last.tool === this.hand.tool() && !this.busy() ? settledNote(planting, r) : '';
    if (note) this.hand.note(note);
  }

  /** The flames a settling burnt (`Settled.burnt`), to the map's fire from where stroke `st` is, and the fire of the
   * brush drawn on, where the ground lit, till the map's own has begun. */
  burnt(st: Stroke, r: Settled): void {
    if (!r.burnt.length) return;
    const m = this.page.squareM();
    this.page.burnt(r.squares, st.now, litSites([st.now[0] * m, st.now[1] * m], this.hand.radiusM(), st.progress).map(s => [s.x, s.y]));
    this.hand.lingered(st);
  }
}
