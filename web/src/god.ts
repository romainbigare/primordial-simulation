// God mode on the live map (handover 11): the player picks a tool in the menu and edits the world with a round brush
// (wasm/src/edit.rs `brush`, the core's `World::edit`): a tool paints as the brush moves, paints at each of the page's
// frames while it is held (the ground, along the brush's path; heat), or makes one thing where the stroke begins (a
// lake); when the stroke ends it settles (`settle`: the ground built again, what was heated burns), a stroke of the
// ground once the brush rested after it. With a mouse the brush is where the pointer is; on a phone it stands at a
// sight in the middle of the map (`GodPage.aim`): a finger moves the map under it, and a stroke
// lasts while the tool's big button is held, so a finger never hides the brush nor paints by mistake. A burn's stroke
// ends as soon as the ground lights, and its fire spreads on the map (front.ts). A tool that comes in waves paints once a
// wave while held, each wave rolling in over the map first (god-wave.ts). The tools themselves stand in classes
// (god-tools.ts `godClasses`), each with the `Run` that says how its stroke goes (god-run.ts holds what each kind does);
// this is what they share: the menu (god-menu.ts: the bar of the tool on with its sizes and its setting, done and the undo
// of the last stroke, and the list of all the tools to pick one), the strokes and the core's answers to them, the
// question to the core about the place under the cursor (`probe`), and the brush drawn over the map at its true size
// (god-draw.ts, god-view.ts).

import { UNCHANGED, amountOf, heldOf, type Brushed, type Editor, type GodClass, type GodPage, type GodTool, type Probe, type Settled } from './god-types';
import { litSites } from './god-fire';
import { holdButton, mostWhy, planted } from './god-controls';
import { GodMenu } from './god-menu';
import { Shower, type Meteor } from './meteor';
import { Storm } from './storm';
import { Pointer } from './god-pointer';
import { Floods } from './god-floods';
import type { Stroke } from './god-paint';
import { Brushwork } from './god-brushwork';
import { DRIVERS, type Driver, type RunHost } from './god-run';
import { GodView } from './god-view';
import type { BrushSpecs } from './brush-overlay';

/** The brush's radii, m (its sizes), and the one it starts at. */
const RADII_M = [150, 300, 600, 1000, 2000, 3000], FIRST_RADIUS = 2;
/** A stroke of a tool that rests (`GodTool.rests`) settles this long after the brush was let go, ms, unless a stroke of
 * it begins before then and goes on with it: a short lift of the brush does not settle the world (a pause of the core
 * of a few hundred ms). */
const SHAPE_REST_MS = 400;
/** How long the brush's size shows on the map after one is picked, ms. */
const SIZE_SHOWN_MS = 1500;
/** A stroke that filled at least this much open water with ground, m², says so (`Settled.filled`): less is the
 * liquid settling a little elsewhere over the new ground. */
const FILLED_LEAST_M2 = 1e4;
const FILLED = 'This buried water under land. Undo brings it back.';

/** The driver of the kind of tool `t`'s stroke. */
const driverOf = (t: GodTool): Driver => DRIVERS[t.run.kind];

export class God implements RunHost {
  private tool: GodTool | null = null;
  private radius = RADII_M[FIRST_RADIUS];
  stroke: Stroke | null = null;
  /** The plain reason the last paint edited none of the cells under it ('': it did, or none was asked). */
  private lastWhy = '';
  /** The place under the cursor, and what the core says lies there. */
  private pointer: Pointer;
  /** The strokes ended whose settling the core has not answered yet, oldest first: the core answers in the order it was
   * asked, so the answers to their paints and their settling come before those of the stroke under way. The stroke
   * let go that waits `SHAPE_REST_MS` to settle (`GodTool.rests`), and its timer; and what waits for the world to be
   * settled (`whenSettled`). */
  private ended: Stroke[] = [];
  /** The strokes begun so far, and the number of the stroke the core can undo (none: -1). */
  private strokes = 0;
  private undoId = -1;
  private resting: Stroke | null = null;
  private restTimer = 0;
  private waiters: (() => void)[] = [];
  /** What the effects over the map show as the last `draw` found it, for the GPU to draw (brush-overlay.ts). */
  effects: BrushSpecs = { fire: null, storm: null, meteor: null, wave: null };
  /** What the last stroke did that the player should know ('': nothing): it buried water (`FILLED`). */
  private note = '';
  /** Whether a stroke settled that can be undone (the core keeps one). */
  private undoable = false;
  /** The button held for a stroke where the brush stands at the sight (`GodPage.aim`), and the menu it stands in. */
  private holdButton: HTMLButtonElement;
  private menu: GodMenu;
  /** The paints of a stroke and the trail of a planting. */
  private work: Brushwork;
  /** The meteor shower of a tool that rains (`ShowerRun`): its bodies falling and what their landings left. */
  readonly shower: Shower;
  /** The storm of a tool that brings one (`HeldRun.storm`). */
  readonly storm: Storm;
  /** The waves at sea and the floods they start. */
  private flooding: Floods;
  private view = new GodView();

  /** `editor`: the live world's, where there is one; `classes`: the tools, in their classes. */
  constructor(readonly page: GodPage, private editor: () => Editor | null, classes: GodClass[]) {
    // (The button starts a stroke at the sight, on a phone alone.)
    this.holdButton = holdButton(() => { const aim = this.page.aim(); return aim !== null && this.start(...aim); }, () => this.end());
    this.work = new Brushwork({ page, editor, radiusM: () => this.radius, stroke: () => this.stroke, said: why => { this.lastWhy = why; } });
    this.pointer = new Pointer({ editor, aiming: () => this.aiming(), drawnAt: () => this.view.drawnAt, toolOn: () => this.tool !== null, redraw: () => page.redraw(), answered: (was, p) => this.answered(was, p) });
    this.shower = new Shower({
      where: () => this.stroke?.now ?? null, radiusM: () => this.radius, squareM: () => page.squareM(),
      probe: (at, answer) => this.editor()?.probe(at[0], at[1], answer), view: () => this.view.viewed,
      impact: (m, settle) => this.struck(m, settle), waves: (m, travelS) => this.flooding.splash(this.stroke ?? this.resting, m, travelS),
      landed: () => { if (this.resting && driverOf(this.resting.tool).inAir) this.settleSoon(); },
      redraw: () => page.redraw(),
    });
    this.storm = new Storm({ where: () => this.stroke?.now ?? null, radiusM: () => this.radius, squareM: () => page.squareM(), view: () => this.view.viewed, redraw: () => page.redraw() });
    this.flooding = new Floods({
      page, editor, held: st => this.stroke === st, live: st => this.stroke === st || this.resting === st,
      radiusM: () => this.radius, said: why => { this.lastWhy = why; },
    });
    this.menu = new GodMenu(page.holdBox, page.panel, classes, this.holdButton, { pick: t => this.pick(t), undo: () => this.undo(), close: () => page.close(), size: m => this.sized(m) });
    // (A flood's course laid, or none begun: the stroke that waited for it settles. A wave whose water ran nowhere: the tool
    // says so; a storm's settling says where its rain fell.)
    // (The course runs no further than the next wave to come ashore: one launched, or the next a held stroke launches.)
    page.course.pending = () => {
      const st = this.stroke, every = st?.tool.run.kind === 'waves' ? st.tool.run.every : Infinity;
      const n = Math.min(this.flooding.nextAshore(), st ? st.waved + 2 * every : Infinity);
      return Number.isFinite(n) ? n : null;
    };
    page.course.onDone = changed => {
      const t = this.resting?.tool ?? this.stroke?.tool;
      if (!changed && t && !heldOf(t)?.storm) this.lastWhy = t.reason(UNCHANGED);
      this.settleSoon(); this.page.redraw();
    };
    this.show();
  }

  /** Whether the brush stands at the sight (a phone), not under the pointer. */
  aiming(): boolean { return this.page.aim() !== null; }

  /** The tool on and its brush's radius, m; null: none. */
  brushNow(): { tool: string; radius_m: number } | null { return this.tool ? { tool: this.tool.label, radius_m: this.radius } : null; }

  /** Put the tool away and forget the place: a new world, or god mode closed. A stroke held ends as a stroke does
   * (`end`) and settles at once, so the core's answers to it come in their turn. */
  reset(): void {
    this.end(); this.settleNow(); this.shower.clear(); this.storm.clear();
    this.holdButton.classList.remove('held');
    this.pointer.forget(); this.view.lake = null;
    this.pick(null);
  }

  /** The last stroke can no longer be undone: the world played on (the core forgets it), or a new world came. */
  forgetUndo(): void {
    if (!this.undoable) return;
    this.undoable = false;
    this.show();
  }

  /** How strong the flash of the blasts is now, 0..1 (jolt.ts). */
  flash(): number { const now = performance.now(); return Math.max(this.shower.flash(now), this.storm.flash(now)); }

  /** How far the map stands shaken now by the waves that broke and the meteors that landed, css px east and south. */
  shake(): [number, number] {
    const now = performance.now(), f = this.flooding.shakes(now), [mx, my] = this.shower.shake(now), [tx, ty] = this.storm.shake(now);
    return [f.waves[0] + mx + f.splashes[0] + tx, f.waves[1] + my + f.splashes[1] + ty];
  }

  /** Whether a tool is on. */
  toolOn(): boolean { return this.tool !== null; }

  /** Whether a stroke is under way, rests (`SHAPE_REST_MS`) or its settling is still to come: the world does not play
   * meanwhile. */
  private busy(): boolean { return this.stroke !== null || this.resting !== null || this.ended.length > 0; }

  /** Run `f` once the world is settled (play, save, undo): a stroke that rests settles at once, and `f` runs once the
   * core answered every settling asked; never while a stroke is under way. */
  whenSettled(f: () => void): void {
    if (this.stroke) return;
    this.settleNow();
    if (this.busy()) this.waiters.push(f); else f();
  }

  /** The stroke that rests settles now (`Editor.settle`), where there is one. */
  private settleNow(): void {
    const st = this.resting;
    if (!st) return;
    // (A flood's course under way is laid first: the core drops one unlaid when the world settles.)
    this.page.course.finish();
    driverOf(st.tool).flush?.(this);
    clearTimeout(this.restTimer);
    this.resting = null;
    this.editor()?.settle();
    this.ended.push(st);
  }

  /** Undo the last stroke once the world is settled (`whenSettled`), where there is one. */
  undo(): void {
    this.whenSettled(() => {
      if (!this.undoable) return;
      this.undoable = false; this.note = '';
      this.shower.clear();
      // (What a course laid is taken back with the stroke: its last frame goes with it.)
      this.page.course.forget();
      this.page.undid(this.undoId);
      this.editor()?.undo();
      this.show();
    });
  }

  /** Put the tool on away: true if one was on. */
  putAway(): boolean {
    if (!this.tool) return false;
    this.pick(null);
    return true;
  }

  /** Take tool `t` (null: none), and say how to use it; the world pauses while one is on. A stroke under way ends, and
   * where the tool changes, settles at once. */
  private pick(t: GodTool | null): void {
    if (t !== this.tool) { this.end(); this.settleNow(); }
    this.tool = t; this.lastWhy = ''; this.note = '';
    if (t?.least && this.radius < t.least) this.radius = this.radii()[0];
    if (t) this.page.picked();
    this.show(); this.page.redraw();
  }

  /** Follow the pointer on `cv`: the place under it is asked of the core. */
  listen(cv: HTMLCanvasElement): void { this.pointer.listen(cv); }

  /** The core's answer `p` about a place, after `was`: the reason a paint gave is of its own place. */
  private answered(was: Probe | null, p: Probe): void {
    if (!this.stroke && was && was.cell !== p.cell) this.lastWhy = '';
    if (this.tool) this.page.redraw();
    if (!was || was.cell !== p.cell || was.fire !== p.fire || was.land !== p.land || was.patches !== p.patches) { this.show(); this.page.redraw(); }
  }

  /** A stroke of the tool on starting at (x, y) squares, true; false if no tool is on (the map moves). A stroke under
   * way ends first; a stroke that rests (`SHAPE_REST_MS`) goes on as this one where its tool rests (with its paint
   * still awaited), else it settles first. What it does at once and as it is held is its kind's (god-run.ts). */
  start(x: number, y: number): boolean {
    const t = this.tool;
    if (!t) return false;
    this.end();
    const on = this.resting?.tool === t && t.rests ? this.resting : null;
    if (on) { clearTimeout(this.restTimer); this.resting = null; } else this.settleNow();
    this.page.picked();
    this.pointer.at = [x, y]; this.lastWhy = ''; this.note = '';
    const now = performance.now();
    const st: Stroke = this.stroke = { tool: t, last: [x, y, now], began: now, now: [x, y], path: [], waved: now, sent: on?.sent ?? 0, held: 0, frame: 0, waiting: on?.waiting ?? false, covered: 0, added: 0, progress: -1, lit: 0, id: on?.id ?? ++this.strokes };
    driverOf(t).begin(this, st);
    this.page.stroked(true, [x, y], t.label, this.radius);
    return true;
  }

  /** A lake's water is drawn in its ring from the tap of stroke `st` (`Lake`). */
  fill(st: Stroke): void {
    this.view.lake = { at: [st.now[0], st.now[1]], radius: this.radius, ink: st.tool.ink, began: st.began, from: this.page.ground()[0], settled: 0 };
  }

  /** Paint where the brush of stroke `st` is, tick it at each of the page's frames while it is held, and paint where the
   * brush moved (god-brushwork.ts). */
  paint(st: Stroke, last = false): void { this.work.paint(st, last); }
  moved(st: Stroke): void { this.work.moved(st); }
  frames(st: Stroke): void { this.work.frames(st, s => this.tick(s)); }

  /** A tick of stroke `st` while held: the brush follows the sight where it stands there; the rest is its kind's. */
  private tick(st: Stroke): void {
    const aim = this.page.aim();
    if (aim) { this.follow(st, aim); this.pointer.at = aim; }
    driverOf(st.tool).tick(this, st);
  }

  /** A wave of stroke `st` launched at `now` (ms): see `Floods.launch`. */
  launch(st: Stroke, now: number): void { this.flooding.launch(st, now); }

  /** The brush of stroke `st` is at `at` (squares) now: of a tool that follows the path, where it was is kept. */
  private follow(st: Stroke, at: [number, number]): void {
    if (at[0] === st.now[0] && at[1] === st.now[1]) return;
    if (heldOf(st.tool)?.follows) st.path.push(st.now);
    st.now = at;
  }

  /** The pointer of the stroke moved to (x, y) squares. */
  move(x: number, y: number): void {
    const st = this.stroke;
    if (!st) return;
    this.follow(st, [x, y]);
    driverOf(st.tool).move(this, st);
  }

  /** The stroke ends: its kind's last paint, and it settles, a stroke of a tool that rests once it rested
   * `SHAPE_REST_MS`. */
  end(): void {
    const st = this.stroke;
    if (!st) return;
    clearTimeout(st.held); cancelAnimationFrame(st.frame);
    this.stroke = null;
    this.page.stroked(false, st.now, st.tool.label, this.radius);
    if (!driverOf(st.tool).end(this, st)) return;
    this.resting = st;
    if (st.tool.rests) this.restTimer = window.setTimeout(() => this.settleNow(), SHAPE_REST_MS);
    else this.settleSoon();
  }

  /** Body `m` of the shower landed: its crater cut and the ground about it heated, in the stroke under way or resting
   * (wasm/src/edit.rs `impact`), the world settling after it where `settle` (the core's `row` 1). */
  private struck(m: Meteor, settle: boolean): void {
    const st = this.stroke ?? this.resting;
    if (!st) return;
    st.waiting = true; st.sent++;
    const sq = this.page.squareM();
    this.page.struck([m.at[0] * sq, m.at[1] * sq], m.craterM);
    this.editor()?.brush(st.tool.code, [[m.at[0], m.at[1], m.depthM]], m.craterM, settle ? 1 : -1);
  }

  /** The stroke that rests settles once no flood is to come or under way (no wave that has not come ashore, no course
   * not laid) and, of a tool whose effects outlast its stroke (a shower), they are done. */
  private settleSoon(): void {
    const air = this.resting ? driverOf(this.resting.tool).inAir : undefined;
    if (!this.floods() && !air?.(this)) this.settleNow();
  }

  /** Whether a flood is to come or under way: a wave that has not come ashore, or a course not laid. */
  floods(): boolean { return this.flooding.comingAshore() || this.page.course.running(); }

  /** The core's answer to a paint: the heat it holds, or the reason, where it edited none of its cells (a lake that was
   * not dug draws no water). */
  brushed(r: Brushed): void {
    const st = this.ended[0] ?? this.resting ?? this.stroke;
    if (!st) return;
    st.waiting = false;
    if (r.slain?.length) this.page.slain(r.slain, st.id);
    const own = driverOf(st.tool).brushed;
    if (own) { own(this, st, r); return; }
    const heat = r.cells.filter(c => c.progress !== undefined);
    if (heat.length) this.heated(st, heat);
    // (The ground's tools and a lake answer no cells: only whether they changed the world.)
    else if (r.cells.length) {
      const done = (c: Brushed['cells'][number]) => c.done!.every(d => d);
      this.lastWhy = r.cells.some(done) ? '' : st.tool.reason(mostWhy(r.cells.filter(c => !done(c))));
    } else this.lastWhy = r.changed ? '' : st.tool.reason(UNCHANGED);
    if (amountOf(st.tool) && !r.changed) this.view.lake = null;
    this.page.redraw();
  }

  /** Heat's answer: the progress under the brush, and why none would light there; a tool whose fire runs on its own
   * (`settlesLit`) ends its stroke once a cell under it lights, so the fire spreads at once. */
  private heated(st: Stroke, cells: Brushed['cells']): void {
    const can = cells.filter(c => !c.why);
    st.progress = can.reduce((most, c) => Math.max(most, c.progress!), 0);
    if (st.progress >= 1 && !st.lit) st.lit = performance.now();
    this.lastWhy = can.length ? '' : st.tool.reason(mostWhy(cells));
    if (st === this.stroke && heldOf(st.tool)?.settlesLit && can.some(c => c.progress! >= 1)) this.end();
  }

  /** The core's answer to the stroke's end: the cells it burnt, to the page, from where the stroke ended. */
  settled(r: Settled): void {
    const st = this.ended.shift();
    if (!st) return;
    if (this.view.lake && amountOf(st.tool)) this.view.lake.settled = performance.now();
    if (st.tool.trails) { this.work.trail = null; this.page.redraw(); }
    if (r.unplanted) this.lastWhy = st.tool.reason(r.unplanted);
    if (r.unrained) this.lastWhy = st.tool.reason(r.unrained);
    if (r.slain.length) this.page.slain(r.slain, st.id);
    if (r.undo) { this.undoable = true; this.undoId = st.id; }
    // (What a stroke did is said only while it is the last: not once another tool is on or another stroke began.)
    const last = st.tool === this.tool && !this.stroke && !this.resting && !this.ended.length;
    if (last && r.filled >= FILLED_LEAST_M2) this.note = FILLED;
    if (last && st.tool.trails && r.planted > 0) this.note = planted(st.tool, r.planted, r.roots);
    this.show();
    if (!this.busy()) this.waiters.splice(0).forEach(f => f());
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

  /** Over the map, with its corner at (ox, oy) and a square `s` pixels: the brush at its true size (god-view.ts). The
   * effects under way are found for the GPU (`effects`); the place under the brush asked of the core as the map moves, at
   * the sight (a phone). */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number): void {
    const aim = this.page.aim(), now = performance.now();
    this.effects = { fire: null, storm: null, meteor: null, wave: this.flooding.spec(now) };
    if (this.effects.wave) this.page.redraw();
    if (this.resting && this.resting.tool.run.kind === 'waves') this.settleSoon();
    this.view.filling(ctx, ox, oy, s, now, this.page);
    const W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    this.effects.meteor = this.shower.spec(now, (H / s) * this.page.squareM());
    this.effects.storm = this.storm.spec(now);
    this.view.viewed = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    this.view.drawnAt = [ox, oy, s];
    if (this.work.trail) this.view.trail(ctx, ox, oy, s, this.work.trail, this.page.squareM());
    if (this.tool && aim && !this.stroke && (!this.pointer.at || this.pointer.at[0] !== aim[0] || this.pointer.at[1] !== aim[1])) { this.pointer.at = aim; this.pointer.ask(); }
    if (!this.tool || !this.pointer.at) return;
    this.effects.fire = this.view.brush(ctx, { tool: this.tool, at: this.pointer.at, aim, why: this.lastWhy || this.tool.why(this.pointer.probe), radius: this.radius, stroke: this.stroke, burning: this.stroke ?? this.ended[0] ?? null, now, ox, oy, s }, this.page);
  }

  /** The menu as god mode stands: the tool on, the place under the brush, the brush's sizes, whether a stroke can be
   * undone, and what the last stroke did that the player should know. */
  private show(): void {
    // (A stroke that rests is undone once it settled, `undo`.)
    this.menu.show({ tool: this.tool, probe: this.pointer.probe, radius: this.radius, radii: this.radii(), all: RADII_M, undoable: this.undoable || this.resting !== null, note: this.note });
  }

  /** The brush's radii the tool on may take (`GodTool.least`). */
  private radii(): number[] { return RADII_M.filter(m => m >= (this.tool?.least ?? 0)); }

  /** Take the brush's radius `m`; it shows its size on the map for `SIZE_SHOWN_MS`. */
  private sized(m: number): void {
    this.radius = m; this.view.sizeShownTill = performance.now() + SIZE_SHOWN_MS;
    this.show(); this.page.redraw();
    window.setTimeout(() => this.page.redraw(), SIZE_SHOWN_MS);
  }
}
