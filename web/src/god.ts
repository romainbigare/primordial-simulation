// God mode on the live map (handover 11): the player picks a tool in the menu and edits the world with a round brush
// (wasm/src/edit.rs `brush`, the core's `World::edit`): a tool paints as the brush moves, paints at each of the page's
// frames while it is held (the ground, along the brush's path; heat), or makes one thing where the stroke begins (a
// lake); when the stroke ends it settles (`settle`: the ground built again, what was heated burns), a stroke of the
// ground once the brush rested after it. With a mouse the brush is where the pointer is; on a phone it stands at a
// sight in the middle of the map (`GodPage.aim`): a finger moves the map under it, and a stroke
// lasts while the tool's big button is held, so a finger never hides the brush nor paints by mistake. A burn's stroke
// ends as soon as the ground lights, and its fire spreads on the map (front.ts). A tool that comes in waves paints once a
// wave while held, each wave rolling in over the map first (god-wave.ts). The tools themselves stand in classes
// (god-tools.ts `godClasses`); this is what they share: the menu (god-menu.ts: the bar of the tool on with its sizes and
// its setting, done and the undo of the last stroke, and the list of all the tools to pick one), the strokes and
// the core's answers to them, the question to the core about the place under the cursor (`probe`), and the brush drawn
// over the map at its true size (god-draw.ts).

import { AT_MOST, TOO_FAR, UNCHANGED, type Brushed, type Editor, type GodClass, type GodPage, type GodTool, type Probe, type Settled } from './god-types';
import { drawBrush, drawFill, drawReason, drawSight, drawSizeTag, drawTrail, drawWide } from './god-draw';
import { litSites } from './god-fire';
import type { BrushFireSpec } from './brush-fire';
import { WaveRun, type RunUp, type Shore, type WaveSpec } from './god-wave';
import { holdButton, mostWhy, radiusText } from './god-controls';
import { GodMenu } from './god-menu';
import { Shower, type Meteor } from './meteor';
import { Storm } from './storm';
import { DELUGE_PACE, SURGE_PACE } from './flood-course';
import type { StormSpec } from './brush-storm';
import type { MeteorSpec } from './brush-meteor';

/** The brush's radii, m (its sizes), and the one it starts at. */
const RADII_M = [150, 300, 600, 1000, 2000, 3000], FIRST_RADIUS = 2;
/** Of a tool that paints where the brush moves, the least time between two paints of a stroke, ms, and the least move
 * of the brush's centre between them, a share of its radius: cells are edited once a stroke, so a paint where the
 * brush has not moved adds nothing. A paint that follows the brush's path (`GodTool.follows`) lays its places no
 * farther apart than that share of the radius. */
const PAINT_MS = 90, PAINT_MOVE = 0.25;
/** A tool with a rate and no tap (`GodTool.tapS`) paints only once held this long, ms: a tap does nothing. */
const HOLD_MS = 220;
/** A stroke of a tool that rests (`GodTool.rests`) settles this long after the brush was let go, ms, unless a stroke of
 * it begins before then and goes on with it: a short lift of the brush does not settle the world (a pause of the core
 * of a few hundred ms). */
const SHAPE_REST_MS = 400;
/** The ink of the brush where the tool cannot act: a dull red. */
const NO_INK = 'rgba(196,76,60,.95)';
/** How long the brush's size shows on the map after one is picked, ms. */
const SIZE_SHOWN_MS = 1500;
/** The fire of a burn that ended is drawn at least this long after the core answered its end, ms, and on while the
 * map's own burn plays (front.ts, `GodPage.burning`): the map's flames are as long as the core's (a metre or two), a
 * speck unless the map is near, so the brush's fire shows where the ground lit while it burns. */
const FIRE_LINGERS_MS = 1500;
/** A stroke that filled at least this much open water with ground, m², says so (`Settled.filled`): less is the
 * liquid settling a little elsewhere over the new ground. */
const FILLED_LEAST_M2 = 1e4;
const FILLED = 'This buried water under land. Undo brings it back.';
/** A planting whose ground's roots held under this share of what it holds for them last month (`Settled.roots`) says
 * the ground is dry: what is planted there wilts, and most of it dies within months unless rain comes. */
const DRY_ROOTS = 0.2;
/** Least time between two questions about the place under the cursor, ms. */
const PROBE_MS = 80;
/** A lake's water is drawn in its ring at most this long after the stroke settled, ms, where the world's samples do not
 * change (a lake the core did not dig). */
const FILL_MOST_MS = 4000;
/** A body of the shower that strikes liquid raises this many rings of waves, this many ms apart, running out to this
 * many radii of its crater, each of a radius this share of that reach (god-wave.ts `Wave.radiusM`); the flood they bring stands this many crater
 * radii deep at its centre (`Act::Surge`; less toward its edge, and none over the liquid). A body some hundred m across
 * raises waves tens of m high near it (Ward and Asphaug 2000). */
const SPLASH_RINGS = 3, SPLASH_RING_MS = 450, SPLASH_RADII = 6, SPLASH_WAVE_SHARE = 0.2, FLOOD_RADII = 0.12;


/** A stroke under way: its tool, the place and time of its last paint (squares, ms), when it began (ms), where the
 * brush is now (squares) and where it was since its last paint, in order (of a tool that follows the path), the paints
 * sent, the timer that waits `HOLD_MS` and the animation frame that ticks while it is held (`tick`), and whether a
 * paint of it waits for the core's answer (a tool with a rate paints again only once answered, with the time since and
 * the path since: the core may take longer over a paint than a frame). */
interface Stroke {
  tool: GodTool; last: [number, number, number]; began: number; now: [number, number]; path: [number, number][];
  sent: number; held: number; frame: number; waiting: boolean;
  /** Of a tool that comes in waves: when its last wave was launched (ms). */
  waved: number;
  /** Of a tool with a rate: the time its paints covered, ms (the last covers what a tap lacks, `GodTool.tapS`), and
   * what they added at the brush's centre, in its unit (`GodTool.strokeMost`). */
  covered: number; added: number;
  /** Of heat: how much of the heat that lights it the cell under the brush nearest to lighting holds, of those that can
   * light (-1: no heat asked): the stroke ends as it lights (`GodTool.settlesLit`), so its ring is full then; and when
   * (ms) the ground first lit under it (0: not yet), as its fire bursts (shaders/brushfire.wgsl: the burst). */
  progress: number; lit: number;
}

export class God {
  private tool: GodTool | null = null;
  private radius = RADII_M[FIRST_RADIUS];
  private stroke: Stroke | null = null;
  /** The plain reason the last paint edited none of the cells under it ('': it did, or none was asked). */
  private lastWhy = '';
  /** The place under the cursor (squares), and the probe of the place last answered. */
  private at: [number, number] | null = null;
  private probe: Probe | null = null;
  /** Whether a question is out, and when the last was asked (ms). */
  private asking = false;
  private asked = 0;
  /** The timer of the question waiting for `PROBE_MS` to pass (0: none). */
  private askTimer = 0;
  /** The strokes ended whose settling the core has not answered yet, oldest first: the core answers in the order it was
   * asked, so the answers to their paints and their settling come before those of the stroke under way. The stroke
   * let go that waits `SHAPE_REST_MS` to settle (`GodTool.rests`), and its timer; and what waits for the world to be
   * settled (`whenSettled`). */
  private ended: Stroke[] = [];
  private resting: Stroke | null = null;
  private restTimer = 0;
  private waiters: (() => void)[] = [];
  /** The map's corner and the pixels a square takes, as last drawn. */
  private drawnAt: [number, number, number] | null = null;
  /** When the size of the brush picked last stops showing on the map (ms). */
  private sizeShownTill = 0;
  /** The fire in the brush as the last `draw` found it, for the GPU to draw (brush-fire.ts; null: none). */
  fire: BrushFireSpec | null = null;
  /** The waves of a tool that comes in waves (`GodTool.every`) under way, for the GPU to draw (null: none), and their
   * run (null: none since god mode opened). */
  wave: WaveSpec | null = null;
  private waves: WaveRun | null = null;
  /** The fire of the last burn, drawn where it struck (squares) till the map's own has begun (`till`, ms). */
  private lingers: { at: [number, number]; progress: number; till: number; lit: number } = { at: [0, 0], progress: 0, till: 0, lit: 0 };
  /** What the last stroke did that the player should know ('': nothing): it buried water (`FILLED`). */
  private note = '';
  /** Whether a stroke settled that can be undone (the core keeps one). */
  private undoable = false;
  /** The button held for a stroke where the brush stands at the sight (`GodPage.aim`), and the menu it stands in. */
  private holdButton: HTMLButtonElement;
  private menu: GodMenu;
  /** The trail of the stroke of a tool that trails (`GodTool.trails`): each paint's place (squares) and radius (m), and
   * its ink; drawn till the core settled it. */
  private trail: { at: [number, number][]; radius: number[]; ink: string } | null = null;
  /** The lake being dug: where (squares), its radius (m), its tool's ink, when its stroke ended (ms), the version of
   * the world's samples then, and when the core answered its settling (ms; 0: not yet). Its water is drawn in its
   * ring till the ground in view shows the samples it built (`GodPage.ground`). */
  private filling: { at: [number, number]; radius: number; ink: string; began: number; from: number; settled: number } | null = null;
  /** The meteor shower of a tool that rains (`GodTool.shower`): its bodies falling and what their landings left. */
  private shower: Shower;
  /** What the meteor shower shows, for the GPU to draw (brush-meteor.ts; null: nothing), and the part of the map in
   * view as last drawn, squares (west, north, east, south). */
  meteor: MeteorSpec | null = null;
  private viewed: [number, number, number, number] | null = null;
  /** The storm of a tool that brings one (`GodTool.storm`), and what it shows, for the GPU to draw (brush-storm.ts; null:
   * nothing). */
  private storm: Storm;
  stormSpec: StormSpec | null = null;
  /** The waves the shower's bodies raised where they struck liquid (null: none yet). */
  private splashes: WaveRun | null = null;

  /** `editor`: the live world's, where there is one; `classes`: the tools, in their classes. */
  constructor(private page: GodPage, private editor: () => Editor | null, classes: GodClass[]) {
    // (The button starts a stroke at the sight, on a phone alone.)
    this.holdButton = holdButton(() => { const aim = this.page.aim(); return aim !== null && this.start(...aim); }, () => this.end());
    this.shower = new Shower({
      where: () => this.stroke?.now ?? null, radiusM: () => this.radius, squareM: () => page.squareM(),
      probe: (at, answer) => this.editor()?.probe(at[0], at[1], answer), view: () => this.viewed,
      impact: (m, settle) => this.struck(m, settle), waves: (m, travelS) => this.splash(m, travelS),
      landed: () => { if (this.resting?.tool.shower) this.settleSoon(); },
      redraw: () => page.redraw(),
    });
    this.storm = new Storm({ where: () => this.stroke?.now ?? null, radiusM: () => this.radius, squareM: () => page.squareM(), view: () => this.viewed, redraw: () => page.redraw() });
    this.menu = new GodMenu(page.holdBox, page.panel, classes, this.holdButton, { pick: t => this.pick(t), undo: () => this.undo(), close: () => page.close(), size: m => this.sized(m) });
    // (A flood's course laid, or none begun: the stroke that waited for it settles. A wave whose water ran nowhere: the tool
    // says so; a storm's settling says where its rain fell.)
    page.course.onDone = changed => {
      const t = this.resting?.tool ?? this.stroke?.tool;
      if (!changed && t && !t.storm) this.lastWhy = t.reason(UNCHANGED);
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
    this.probe = null; this.asking = false; this.filling = null;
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
    const now = performance.now(), [wx, wy] = this.waves?.shake(now) ?? [0, 0], [mx, my] = this.shower.shake(now), [sx, sy] = this.splashes?.shake(now) ?? [0, 0], [tx, ty] = this.storm.shake(now);
    return [wx + mx + sx + tx, wy + my + sy + ty];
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
    if (st.tool.shower) this.shower.flush();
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
  listen(cv: HTMLCanvasElement): void {
    const follow = (e: PointerEvent) => {
      const v = this.drawnAt;
      if (!v || this.aiming()) return;
      this.at = [(e.offsetX - v[0]) / v[2], (e.offsetY - v[1]) / v[2]];
      this.ask();
      if (this.tool) this.page.redraw();
    };
    cv.addEventListener('pointermove', follow);
    cv.addEventListener('pointerdown', follow);
    cv.addEventListener('pointerleave', () => { if (this.aiming()) return; this.at = null; if (this.tool) this.page.redraw(); });
  }

  /** Ask the core about the place under the cursor, at most once every `PROBE_MS` and one question at a time. */
  private ask(): void {
    if (!this.at || this.asking) return;
    const wait = this.asked + PROBE_MS - performance.now();
    if (wait > 0) { this.askTimer ||= window.setTimeout(() => { this.askTimer = 0; this.ask(); }, wait); return; }
    this.asking = true; this.asked = performance.now();
    this.editor()?.probe(...this.at, p => this.probed(p));
  }

  /** The core's answer about a place. */
  probed(p: Probe): void {
    this.asking = false;
    const was = this.probe;
    this.probe = p;
    // (The reason a paint gave is of its own place.)
    if (!this.stroke && was && was.cell !== p.cell) this.lastWhy = '';
    if (this.tool) this.page.redraw();
    if (!was || was.cell !== p.cell || was.fire !== p.fire || was.land !== p.land || was.patches !== p.patches) { this.show(); this.page.redraw(); }
  }

  /** A stroke of the tool on starting at (x, y) squares, true; false if no tool is on (the map moves). A stroke under
   * way ends first; a stroke that rests (`SHAPE_REST_MS`) goes on as this one where its tool rests (with its paint
   * still awaited), else it settles first. A tool with a rate begins to paint at once where it has a tap
   * (`GodTool.tapS`), else once held `HOLD_MS`; another tool paints at once, and while held paints where the brush
   * moves to (`tick`). */
  start(x: number, y: number): boolean {
    const t = this.tool;
    if (!t) return false;
    this.end();
    const on = this.resting?.tool === t && t.rests ? this.resting : null;
    if (on) { clearTimeout(this.restTimer); this.resting = null; } else this.settleNow();
    this.page.picked();
    this.at = [x, y]; this.lastWhy = ''; this.note = '';
    const now = performance.now();
    const st: Stroke = this.stroke = { tool: t, last: [x, y, now], began: now, now: [x, y], path: [], waved: now, sent: on?.sent ?? 0, held: 0, frame: 0, waiting: on?.waiting ?? false, covered: 0, added: 0, progress: -1, lit: 0 };
    if (t.storm) this.storm.begin();
    if (t.shower) { this.frames(st); this.shower.begin(); }
    else if (t.every) { this.launch(st); this.frames(st); }
    else if (t.rate && t.tapS === undefined) st.held = window.setTimeout(() => { if (this.stroke !== st) return; this.frames(st); this.paint(st); }, HOLD_MS);
    else if (t.rate) this.frames(st);
    else { this.paint(st); if (!t.amount) this.frames(st); }
    // A lake's water is drawn in its ring from the tap.
    if (t.amount && !t.every) this.filling = { at: [x, y], radius: this.radius, ink: t.ink, began: now, from: this.page.ground()[0], settled: 0 };
    this.page.stroked(true, [x, y], t.label, this.radius);
    return true;
  }

  /** Tick stroke `st` at each of the page's frames while it is held (`tick`). */
  private frames(st: Stroke): void {
    const next = () => { if (this.stroke !== st) return; this.tick(st); st.frame = requestAnimationFrame(next); };
    st.frame = requestAnimationFrame(next);
  }

  /** A tick of stroke `st` while held: the brush follows the sight where it stands there; a tool with a rate paints
   * again once the core answered its last paint, another where the brush moved. */
  private tick(st: Stroke): void {
    const aim = this.page.aim();
    if (aim) { this.follow(st, aim); this.at = aim; }
    if (st.tool.shower) return;
    if (st.tool.every) { if (!st.waiting && performance.now() - st.waved >= st.tool.every) { st.waved = performance.now(); this.launch(st); } }
    else if (st.tool.rate) { if (!st.waiting) this.paint(st); } else this.moved(st);
  }

  /** A wave of stroke `st`'s tool launched from the sea toward the coast nearest where its brush is now, as the core's
   * run-up names it (`Editor.runUp`); where the sea lies beyond the wave's reach, none, and the tool says so. */
  private launch(st: Stroke): void {
    const t = st.tool, height = t.amount?.() ?? 0;
    if (!t.every) return;
    this.editor()?.runUp(st.now[0], st.now[1], this.radius, height, t.code, run => {
      if (this.stroke !== st) return;
      this.lastWhy = run ? '' : t.reason(TOO_FAR);
      if (run) {
        this.waves ??= new WaveRun(t.every! / 1000);
        // (The surge is painted where the wave comes ashore; the wave runs up as far as the core says it will.)
        // (The flood begins where the wave comes ashore: the course of the surge the run-up was asked of.)
        const at: [number, number] = [...st.now], radiusM = this.radius;
        this.waves.launch(performance.now(), { kind: 'front', radiusM, run }, height, this.page.squareM(), () => this.flood(st, { at, radiusM, amountM: height, tool: t.code }));
      }
      this.page.redraw();
    });
  }

  /** The brush of stroke `st` is at `at` (squares) now: of a tool that follows the path, where it was is kept. */
  private follow(st: Stroke, at: [number, number]): void {
    if (at[0] === st.now[0] && at[1] === st.now[1]) return;
    if (st.tool.follows) st.path.push(st.now);
    st.now = at;
  }

  /** The pointer of the stroke moved to (x, y) squares: a paint there, once it moved far and long enough. */
  move(x: number, y: number): void {
    const st = this.stroke;
    if (!st) return;
    this.follow(st, [x, y]);
    if (!st.tool.rate && !st.tool.amount && !st.tool.shower) this.moved(st);
  }

  /** A paint of stroke `st` where its brush is now, if it moved far and long enough since its last and the core
   * answered that one (a fast drag never queues paints faster than the core does them; the next tick paints). */
  private moved(st: Stroke): void {
    const [x, y] = st.now, [lx, ly, lt] = st.last, far = Math.hypot(x - lx, y - ly) >= (PAINT_MOVE * this.radius) / this.page.squareM();
    if (far && !st.waiting && performance.now() - lt >= PAINT_MS) this.paint(st);
  }

  /** The stroke ends: a last paint (of a tool with a rate, what the time since its last adds, and what a tap lacks;
   * of another, where the brush moved since), and it settles, a stroke of a tool that rests once it rested
   * `SHAPE_REST_MS`; a tool with a rate and no tap let go before it painted does nothing. */
  end(): void {
    const st = this.stroke;
    if (!st) return;
    clearTimeout(st.held); cancelAnimationFrame(st.frame);
    this.stroke = null;
    this.page.stroked(false, st.now, st.tool.label, this.radius);
    if (st.tool.storm) this.storm.release();
    // (A shower's bodies in the air still land: it settles once the last has, `Shower.landed`.)
    if (st.tool.shower) { this.shower.release(); this.resting = st; if (!this.shower.inAir()) this.settleSoon(); return; }
    if (st.tool.rate && st.tool.tapS === undefined && !st.sent) { this.page.redraw(); return; }
    if (st.tool.rate) this.paint(st, true);
    else if (!st.tool.every && !st.tool.amount && (st.now[0] !== st.last[0] || st.now[1] !== st.last[1])) this.paint(st);
    // (A storm's rain runs over the land as the flood's course, from the rain the stroke kept.)
    if (st.tool.storm) this.page.course.rain(DELUGE_PACE, performance.now());
    this.resting = st;
    if (st.tool.rests) this.restTimer = window.setTimeout(() => this.settleNow(), SHAPE_REST_MS);
    else this.settleSoon();
  }

  /** Paint with stroke `st`'s tool where its brush is now (of a tool that follows the path, along it: `along`): by its
   * amount, or for a tool with a rate by what the time since its last paint adds (no more than `GodTool.mostS`; the
   * stroke's `last` paint: no less than what its tap lacks), its rate doubling every `doubling` s it has been held, at
   * most `doublings` times, and no more than the stroke may still add (`GodTool.strokeMost`: past it, nothing is
   * painted and the tool says so). */
  private paint(st: Stroke, last = false): void {
    const t = st.tool, [x, y] = st.now, now = performance.now();
    const ms = Math.max(Math.min(now - st.last[2], 1000 * (t.mostS ?? Infinity)), last && t.tapS ? 1000 * t.tapS - st.covered : 0);
    st.covered += ms;
    const rate = t.rate ? t.rate(this.radius) * (t.doubling ? 2 ** Math.min((now - st.began) / 1000 / t.doubling, t.doublings ?? Infinity) : 1) : 0;
    const left = t.strokeMost ? Math.max(t.strokeMost(this.radius) - Math.abs(st.added), 0) : Infinity;
    const asked = t.amount ? t.amount() : (rate * ms) / 1000;
    const amount = Math.sign(asked) * Math.min(Math.abs(asked), left);
    // (At its limit a stroke says so while held; let go, it says no more.)
    if (t.rate && amount === 0 && asked !== 0) { st.last = [x, y, now]; st.path = []; this.lastWhy = last ? '' : t.reason(AT_MOST); this.page.redraw(); return; }
    st.added += amount;
    const stamps = t.follows ? this.along(st, amount) : [[x, y, amount] as [number, number, number]];
    st.last = [x, y, now]; st.path = [];
    if (t.trails) {
      if (this.stroke === st && st.sent === 0) this.trail = { at: [], radius: [], ink: t.ink };
      this.trail?.at.push([x, y]); this.trail?.radius.push(this.radius);
    }
    st.waiting = true; st.sent++;
    this.editor()?.brush(t.code, stamps, this.radius, t.row());
  }

  /** Body `m` of the shower landed: its crater cut and the ground about it heated, in the stroke under way or resting
   * (wasm/src/edit.rs `impact`), the world settling after it where `settle` (the core's `row` 1). */
  private struck(m: Meteor, settle: boolean): void {
    const st = this.stroke ?? this.resting;
    if (!st) return;
    st.waiting = true; st.sent++;
    this.editor()?.brush(st.tool.code, [[m.at[0], m.at[1], m.depthM]], m.craterM, settle ? 1 : -1);
  }

  /** Body `m` of the shower struck standing liquid: `SPLASH_RINGS` rings of the Tsunami's waves (god-wave.ts) run out
   * from it, one after another, over `travelS` s to `SPLASH_RADII` of its crater's radius, `FLOOD_RADII` of it high
   * (no higher than the core says the liquid holds); the core is asked once for the run-up of the whole shore of the
   * body (`Source::Ring`), and where the first ring comes ashore one surge floods the land about it (`ashore`). */
  private splash(m: Meteor, travelS: number): void {
    const reach = SPLASH_RADII * m.craterM, now = performance.now(), height = FLOOD_RADII * m.craterM;
    this.splashes ??= new WaveRun(travelS);
    // (The rings share one answer of the core: it is asked once, by the first.)
    const answers: ((r: RunUp | null) => void)[] = [];
    let given: RunUp | null | undefined;
    const runUp = (answer: (r: RunUp | null) => void): void => {
      if (given !== undefined) { answer(given); return; }
      answers.push(answer);
      const code = (this.stroke ?? this.resting)?.tool.surge;
      if (answers.length === 1 && code !== undefined) this.editor()?.runUp(m.at[0], m.at[1], reach, height, code, r => { given = r; answers.forEach(f => f(r)); });
    };
    for (let k = 0; k < SPLASH_RINGS; k++) {
      const ring = { kind: 'ring' as const, at: m.at, reachM: reach, radiusM: SPLASH_WAVE_SHARE * reach, landAt: (p: [number, number]) => this.page.landAt(p) };
      this.splashes.launch(now + k * SPLASH_RING_MS, ring, height, this.page.squareM(), k === 0 ? s => this.ashore(s) : undefined, runUp);
    }
    this.page.redraw();
  }

  /** The waves of the shower came ashore at `s` (the body's whole shore within `s.radiusM` of the strike): the surge of
   * the shower's tool (`GodTool.surge`, the core's `Act::Surge` of `Source::Ring`) floods the land there, once. */
  private ashore(s: Shore): void {
    const st = this.stroke ?? this.resting, code = st?.tool.surge;
    if (!st || code === undefined) return;
    this.flood(st, { at: s.at, radiusM: s.radiusM, amountM: s.heightM, tool: code });
  }

  /** A wave of stroke `st` came ashore: the core's course of its flood begins (or the wave joins the one under way), over the
   * world as it stands, while the stroke is held or rests; the flood is laid once it has played out (flood-course.ts `finish`). */
  private flood(st: Stroke, f: { at: [number, number]; radiusM: number; amountM: number; tool: number }): void {
    if (this.stroke !== st && this.resting !== st) return;
    this.page.course.start(f, SURGE_PACE, performance.now());
    this.page.redraw();
  }

  /** Whether a flood is to come or under way: a wave that has not come ashore, or a course not laid. */
  private floods(): boolean {
    return (this.waves?.comingAshore() ?? false) || (this.splashes?.comingAshore() ?? false) || this.page.course.running();
  }

  /** The stroke that rests settles once no flood is to come or under way (and, of a shower, its bodies have landed). */
  private settleSoon(): void {
    if (!this.floods() && !(this.resting?.tool.shower && this.shower.inAir())) this.settleNow();
  }

  /** The places of a paint of `amount` of stroke `st` along the brush's path since its last paint (`Stroke.path`):
   * evenly along it, as few as keep them no more than `PAINT_MOVE` of the radius apart (one, where it is now, where it
   * did not move), each with its share of the amount. */
  private along(st: Stroke, amount: number): [number, number, number][] {
    const points: [number, number][] = [[st.last[0], st.last[1]], ...st.path, st.now];
    const legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    const length = legs.reduce((a, b) => a + b, 0), n = Math.max(1, Math.ceil(length / ((PAINT_MOVE * this.radius) / this.page.squareM())));
    const out: [number, number, number][] = [];
    for (let s = 1, leg = 0, walked = 0; s <= n; s++) {
      const want = (length * s) / n;
      while (leg < legs.length - 1 && walked + legs[leg] < want) walked += legs[leg++];
      const f = legs[leg] > 0 ? Math.min((want - walked) / legs[leg], 1) : 1, [a, b] = [points[leg], points[leg + 1]];
      out.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), amount / n]);
    }
    return out;
  }

  /** The core's answer to a paint: the heat it holds, or the reason, where it edited none of its cells (a lake that was
   * not dug draws no water). */
  brushed(r: Brushed): void {
    const st = this.ended[0] ?? this.resting ?? this.stroke;
    if (!st) return;
    st.waiting = false;
    // (A shower's landing says whether it struck liquid, and of a settling what burnt; its flood says nothing.)
    if (st.tool.shower) {
      r.afloat?.forEach(w => this.shower.afloat(w));
      if (r.burnt?.length && r.squares) { const s = this.shower.sites(); this.page.burnt(r.squares, st.now, s.lit, s.hotM); }
      this.page.redraw();
      return;
    }
    const heat = r.cells.filter(c => c.progress !== undefined);
    if (heat.length) this.heated(st, heat);
    // (The ground's tools and a lake answer no cells: only whether they changed the world.)
    else if (r.cells.length) {
      const done = (c: Brushed['cells'][number]) => c.done!.every(d => d);
      this.lastWhy = r.cells.some(done) ? '' : st.tool.reason(mostWhy(r.cells.filter(c => !done(c))));
    } else this.lastWhy = r.changed ? '' : st.tool.reason(UNCHANGED);
    if (st.tool.amount && !r.changed) this.filling = null;
    this.page.redraw();
  }

  /** Heat's answer: the progress under the brush, and why none would light there; a tool whose fire runs on its own
   * (`settlesLit`) ends its stroke once a cell under it lights, so the fire spreads at once. */
  private heated(st: Stroke, cells: Brushed['cells']): void {
    const can = cells.filter(c => !c.why);
    st.progress = can.reduce((most, c) => Math.max(most, c.progress!), 0);
    if (st.progress >= 1 && !st.lit) st.lit = performance.now();
    this.lastWhy = can.length ? '' : st.tool.reason(mostWhy(cells));
    if (st === this.stroke && st.tool.settlesLit && can.some(c => c.progress! >= 1)) this.end();
  }

  /** The core's answer to the stroke's end: the cells it burnt, to the page, from where the stroke ended. */
  settled(r: Settled): void {
    const st = this.ended.shift();
    if (!st) return;
    if (this.filling && st.tool.amount) this.filling.settled = performance.now();
    if (st.tool.trails) { this.trail = null; this.page.redraw(); }
    if (r.unplanted) this.lastWhy = st.tool.reason(r.unplanted);
    if (r.unrained) this.lastWhy = st.tool.reason(r.unrained);
    if (r.undo) this.undoable = true;
    // (What a stroke did is said only while it is the last: not once another tool is on or another stroke began.)
    const last = st.tool === this.tool && !this.stroke && !this.resting && !this.ended.length;
    if (last && r.filled >= FILLED_LEAST_M2) this.note = FILLED;
    if (last && st.tool.trails && r.planted > 0) this.note = planted(st.tool, r.planted, r.roots);
    this.show();
    if (!this.busy()) this.waiters.splice(0).forEach(f => f());
    // (A shower's burn grows from its landings, and what they left fades as it plays.)
    if (st.tool.shower) { if (r.burnt.length) { const s = this.shower.sites(); this.page.burnt(r.squares, st.now, s.lit, s.hotM); } this.shower.fade(); return; }
    if (!r.burnt.length) return;
    const m = this.page.squareM();
    this.page.burnt(r.squares, st.now, litSites([st.now[0] * m, st.now[1] * m], this.radius, st.progress).map(s => [s.x, s.y]));
    this.lingers = { at: st.now, progress: st.progress, till: performance.now() + FIRE_LINGERS_MS, lit: st.lit };
  }

  /** Over the map, with its corner at (ox, oy) and a square `s` pixels: the brush at its true size at the sight (a
   * phone: the place under it asked of the core as the map moves) or under the cursor, with the flames of the heat it
   * holds, its size just after one was picked (and always while it is wider than the view, with a frame at the view's
   * edge), and the reason over it where the tool cannot act there. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number): void {
    this.drawnAt = [ox, oy, s];
    this.fire = null;
    const t = this.tool, aim = this.page.aim(), now = performance.now();
    const waves = [this.waves, this.splashes].flatMap(w => w?.spec(now, this.page.squareM())?.waves ?? []);
    this.wave = waves.length ? { waves } : null;
    if (this.wave) this.page.redraw();
    if (this.resting?.tool.every) this.settleSoon();
    this.drawFilling(ctx, ox, oy, s, now);
    const W = ctx.canvas.clientWidth, H = ctx.canvas.clientHeight;
    this.viewed = [-ox / s, -oy / s, (W - ox) / s, (H - oy) / s];
    this.meteor = this.shower.spec(now, (H / s) * this.page.squareM());
    this.stormSpec = this.storm.spec(now);
    if (this.trail) drawTrail(ctx, this.trail.at.map(([x, y]) => [ox + x * s, oy + y * s]), this.trail.radius.map(r => (r / this.page.squareM()) * s), this.trail.ink);
    if (t && aim && !this.stroke && (!this.at || this.at[0] !== aim[0] || this.at[1] !== aim[1])) { this.at = aim; this.ask(); }
    if (!t || !this.at) return;
    const why = this.lastWhy || t.why(this.probe), ink = why ? NO_INK : t.ink;
    const [cx, cy] = [ox + this.at[0] * s, oy + this.at[1] * s];
    const r = (this.radius / this.page.squareM()) * s, progress = this.stroke?.progress ?? -1;
    drawBrush(ctx, cx, cy, r, ink, this.stroke !== null, t.settlesLit === true || t.every !== undefined || t.shower === true || t.storm === true, progress);
    // The fire of the heat held, and of a burn that ended till the map's own fire has begun to spread from it. (It
    // flickers: the map's overlay is drawn again at the next frame while it burns.)
    if (this.lingers.till > 0 && now >= this.lingers.till && !this.page.burning()) this.lingers.till = 0;
    const burnt = this.stroke ?? this.ended[0], linger = this.lingers.till > 0 ? this.lingers : null;
    const fire = burnt && !why ? { at: burnt.now, progress: burnt.progress, lit: burnt.lit } : linger;
    if (fire && fire.progress > 0) {
      const m = this.page.squareM();
      this.fire = { at: [fire.at[0] * m, fire.at[1] * m], radiusM: this.radius, progress: fire.progress, burstMs: fire.lit > 0 ? now - fire.lit : -1 };
      this.page.redraw();
    }
    if (aim) drawSight(ctx, cx, cy);
    // (A brush whose rim lies wholly out of the view says so, and its size, in place of the size picked.)
    if (r > Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy))) drawWide(ctx, cx, cy, ink, radiusText(this.radius));
    else if (now < this.sizeShownTill) drawSizeTag(ctx, cx, cy, r, radiusText(this.radius));
    if (why) drawReason(ctx, cx, cy, r, why);
  }

  /** The water of the lake being dug (`filling`), in its ring, till the core settled it and the ground in view shows
   * the samples it built, or `FILL_MOST_MS` after it settled where they did not change. */
  private drawFilling(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, now: number): void {
    const f = this.filling;
    if (!f) return;
    const [version, shown] = this.page.ground();
    if (f.settled && ((version !== f.from && shown === version) || now - f.settled > FILL_MOST_MS)) { this.filling = null; this.page.redraw(); return; }
    drawFill(ctx, ox + f.at[0] * s, oy + f.at[1] * s, (f.radius / this.page.squareM()) * s, f.ink, now - f.began);
    this.page.redraw();
  }

  /** The menu as god mode stands: the tool on, the place under the brush, the brush's sizes, whether a stroke can be
   * undone, and what the last stroke did that the player should know. */
  private show(): void {
    // (A stroke that rests is undone once it settled, `undo`.)
    this.menu.show({ tool: this.tool, probe: this.probe, radius: this.radius, radii: this.radii(), all: RADII_M, undoable: this.undoable || this.resting !== null, note: this.note });
  }

  /** The brush's radii the tool on may take (`GodTool.least`). */
  private radii(): number[] { return RADII_M.filter(m => m >= (this.tool?.least ?? 0)); }

  /** Take the brush's radius `m`; it shows its size on the map for `SIZE_SHOWN_MS`. */
  private sized(m: number): void {
    this.radius = m; this.sizeShownTill = performance.now() + SIZE_SHOWN_MS;
    this.show(); this.page.redraw();
    window.setTimeout(() => this.page.redraw(), SIZE_SHOWN_MS);
  }

}

/** What a planting of tool `t` did, in plain words: the kind and the ground it planted (`area`, m²), and where the
 * ground is dry (`roots`, `DRY_ROOTS`), that the plants may die. */
function planted(t: GodTool, area: number, roots: number | null): string {
  const set = t.setting?.(), kind = set?.choices[set.on]?.label ?? 'Plants';
  const dry = roots !== null && roots < DRY_ROOTS ? ' This ground is very dry now: most of these plants will likely die within a few months. Plants last longer on wet ground, near water.' : '';
  return `${kind}: planted on ${areaText(area)}.${dry}`;
}

/** An area `m2` (m²) in words: km² from a tenth of one, else hectares. */
const areaText = (m2: number) => (m2 >= 1e5 ? `${(m2 / 1e6).toPrecision(2)} km²` : `${Math.max(Math.round(m2 / 1e4), 1)} ha`);
