// God mode on the live map (handover 11): the hand. The player picks a tool in the menu and edits the world with a round
// brush (wasm/src/edit/reads.rs `brush`, the core's `World::edit`): this holds the tool, the brush, the pointer, the menu
// and the brush drawn at its true size (god-draw.ts, god-view.ts), and presses, moves and lets go. What a press starts goes
// on in the world by itself (events.ts): it moves no time here. With a mouse the brush is where the pointer is; on a phone
// it stands at a sight in the middle of the map (`GodPage.aim`) and a stroke lasts while the tool's big button is held. A
// tool that acts at a finger's lift (`GodTool.touch`) is aimed by the finger on the map itself (map-pointer.ts).

import { blowOf, type Editor, type GodClass, type GodPage, type GodTool, type Probe } from './god-types';
import { holdButton } from './god-controls';
import { GodMenu } from './god-menu';
import { bootTurn, SWEEP_SHARE } from './blow';
import { Pointer } from './god-pointer';
import { schedule } from './schedule';
import { THROW_MOST_M, swipeOf, throwOf, type Beat } from './swipe';
import { handBeat } from './god-paint';
import type { Point } from './stroke';
import { strokeSeed } from './tool-events';
import type { BlowAim } from './tool-specs';
import type { BrushFireSpec } from './air-fire';
import { FIRST_RADIUS, GodView, RADII_M, SIZE_SHOWN_MS, radiiFor } from './god-view';
import type { WorldEvents } from './events';

/** The most boots in the air at once: a tap meanwhile is not taken. */
const BOOTS_IN_AIR_MOST = 3;
/** A boot, or the longest throw, drawn shorter than this, css px, is too far to see. */
const SEEN_LEAST_PX = 6;

export class God {
  private tool: GodTool | null = null;
  private radius = RADII_M[FIRST_RADIUS];
  /** What the last paint or stroke says to the player: the plain reason the last paint edited none of the cells under it
   * ('': it did, or none was asked), and what the last event did that the player should know ('': nothing). */
  private says = { why: '', note: '' };
  private pointer: Pointer;
  /** The button held for a stroke where the brush stands at the sight (`GodPage.aim`), and the menu it stands in. */
  private holdButton: HTMLButtonElement;
  private menu: GodMenu;
  private view = new GodView();
  /** A finger aiming a tool that acts at its lift (null: none): where it came down and is (squares), and its points, m. */
  private finger: { from: Point; at: Point; beats: Beat[] } | null = null;

  /** `editor`: the live world's, where there is one; `classes`: the tools, in their classes; `events`: what goes on. */
  constructor(readonly page: GodPage, editor: () => Editor | null, classes: GodClass[], private events: WorldEvents) {
    // (The button starts a stroke at the sight, on a phone alone.)
    this.holdButton = holdButton(() => { const aim = this.page.aim(); return aim !== null && this.start(...aim); }, () => this.end(), (x, y) => events.thumb(x, y));
    this.pointer = new Pointer({ editor, aiming: () => this.aiming(), drawnAt: () => this.view.drawnAt, toolOn: () => this.tool !== null, redraw: () => page.wake(), answered: (was, p) => this.answered(was, p) });
    this.menu = new GodMenu(page.holdBox, page.panel, classes, this.holdButton, { pick: t => this.pick(t), undo: () => this.undo(), close: () => page.close(), size: m => this.sized(m) });
    events.hand = {
      tool: () => this.tool, radiusM: () => this.radius, said: why => { this.says.why = why; }, note: note => { this.says.note = note; },
      show: () => this.show(), lingered: st => this.view.lingered(st),
    };
    this.show();
  }

  /** Whether the brush stands at the sight (a phone), not under the pointer. */
  aiming(): boolean { return this.page.aim() !== null; }

  /** The tool on and its brush's radius, m; null: none. */
  brushNow(): { tool: string; radius_m: number } | null { return this.tool ? { tool: this.tool.label, radius_m: this.radius } : null; }

  /** Whether a tool is on, and whether a finger acts with it on the map itself, at its lift. */
  toolOn(): boolean { return this.tool !== null; }
  liftsToAct(): boolean { return this.tool?.touch === 'finger'; }

  /** God mode closed, or the world went away: the brush is let go and the tool put away. What goes on in the world goes on. */
  leave(): void {
    this.cancel();
    this.end();
    this.holdButton.classList.remove('held');
    this.pointer.forget();
    this.pick(null);
  }

  /** Undo the last event (events.ts). */
  undo(): void { this.events.undo(); }

  /** Put the tool on away: true if one was on. */
  putAway(): boolean {
    if (!this.tool) return false;
    this.pick(null);
    return true;
  }

  /** Take tool `t` (null: none), and say how to use it; the world runs at real time at most while one is on. Where the
   * tool changes, a stroke under way ends. */
  private pick(t: GodTool | null): void {
    if (t !== this.tool) { this.cancel(); this.end(); }
    this.tool = t; this.says.why = ''; this.says.note = '';
    if (t?.least && this.radius < t.least) this.radius = radiiFor(t.least)[0];
    this.page.toolOn(t !== null);
    if (t?.run.kind === 'shower' || t?.run.kind === 'waves') this.page.warmEffect(t.run.kind);
    if (t && blowOf(t)?.gesture === 'swipe') this.page.blow.warm();
    this.show(); this.page.wake();
  }

  /** Follow the pointer on `cv`: the place under it is asked of the core. */
  listen(cv: HTMLCanvasElement): void { this.pointer.listen(cv); }

  /** The core's answer `p` about a place, after `was`: the reason a paint gave is of its own place. */
  private answered(was: Probe | null, p: Probe): void {
    if (!this.events.stroke && was && was.cell !== p.cell) this.says.why = '';
    if (this.tool) this.page.wake();
    if (!was || was.cell !== p.cell || was.fire !== p.fire || was.land !== p.land || was.patches !== p.patches) { this.show(); this.page.wake(); }
  }

  /** A stroke of the tool on starting at (x, y) squares, true; false if no tool is on (the map moves). Of a finger that
   * acts at its lift (`lift`), it is only aimed: nothing begins till `end`. */
  start(x: number, y: number, lift = false, ms = performance.now()): boolean {
    if (!this.tool) return false;
    this.cancel(); this.end();
    this.says.why = '';
    if (lift) { this.finger = { from: [x, y], at: [x, y], beats: [] }; this.move(x, y, ms); }
    else { this.pointer.at = [x, y]; this.blows(this.tool, [x, y], []); this.page.wake(); }
    return true;
  }

  /** The pointer of the stroke, or the finger aiming, moved to (x, y) squares. */
  move(x: number, y: number, ms = performance.now()): void {
    const f = this.finger;
    if (f) {
      const s = this.view.drawnAt?.[2] ?? 1;
      f.at = [x, y];
      handBeat(f.beats, x * s, y * s, this.page.squareM() / s, ms);
    } else this.events.move([x, y]);
    this.page.wake();
  }

  /** The brush is let go (nothing where it is not down); a finger that aimed acts: a tap where it was lifted, a swipe from
   * where it came down, along its last points. */
  end(ms = performance.now()): void {
    const f = this.finger, t = this.tool;
    this.finger = null;
    if (!f || !t) { this.events.up(); return; }
    if (this.blows(t, blowOf(t)?.gesture === 'swipe' ? f.from : f.at, f.beats, ms)) this.events.up(ms);
    this.page.wake();
  }

  /** The finger aiming is called off: nothing is done. */
  cancel(): void {
    if (!this.finger) return;
    this.finger = null;
    this.page.wake();
  }

  /** The one way an act of tool `t` begins, at `at` (squares), with the hand's points `beats`: false where it is not
   * taken. */
  private blows(t: GodTool, at: Point, beats: Beat[], ms = performance.now()): boolean {
    const run = blowOf(t);
    if (run?.gesture === 'tap' && this.events.blow.falling() >= BOOTS_IN_AIR_MOST) { this.says.note = 'Three boots are in the air. Wait for one to land.'; this.show(); return false; }
    if (run) {
      // (Too far to see: the boot, or the longest throw, is a few pixels.)
      const px = ((run.gesture === 'tap' ? run.sizeM() : THROW_MOST_M) / this.page.squareM()) * (this.view.drawnAt?.[2] ?? Infinity);
      this.says.note = px < SEEN_LEAST_PX ? `Zoom in to see the ${run.gesture === 'tap' ? 'boot' : 'throw'}.` : '';
      this.show();
    }
    this.events.down(t, at, ms, beats);
    return true;
  }

  /** Over the map, with its corner at (ox, oy) and a square `s` pixels: the brush at its true size (god-view.ts), the place
   * under it asked of the core as the map moves, at the sight (a phone). */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number): void {
    const aim = this.page.aim(), now = performance.now(), stroke = this.events.stroke;
    if (this.tool && aim && !stroke && (!this.pointer.at || this.pointer.at[0] !== aim[0] || this.pointer.at[1] !== aim[1])) { this.pointer.at = aim; this.pointer.ask(); }
    if (aim && stroke) this.pointer.at = aim;
    this.view.drawnAt = [ox, oy, s];
    if (this.finger && this.tool) this.view.ring(ctx, this.finger.at, this.tool, ox, oy, s);
    if (!this.tool || !this.pointer.at) return;
    this.view.brush(ctx, { tool: this.tool, at: this.pointer.at, aim, why: this.why(), radius: this.radius, stroke, burning: stroke ?? this.events.latest, now, ox, oy, s }, this.page);
  }

  /** The fire of the heat the brush holds, or of a burn that ended till the map's own has begun to spread from it (null:
   * none), at `now` (ms). */
  fire(now: number): BrushFireSpec | null {
    if (!this.tool || !this.pointer.at) return null;
    return this.view.fire(this.events.stroke ?? this.events.latest, this.why(), this.radius, now, this.page);
  }

  /** Why the tool cannot act where the brush is ('': it can). */
  private why(): string { return this.says.why || this.tool!.why(this.pointer.probe); }

  /** Where a blow would strike, for the effects to lay its shadow there (null: no tool of that kind, or no place yet): of a
   * tap, the boot's sole as the stroke to come will turn it, at the brush; of a swipe, the fingertip at the brush and,
   * while the hand moves, the strip it would sweep the way the hand goes (as far as the hand's speed would throw). */
  aim(now: number): BlowAim | null {
    const t = this.tool, run = t && blowOf(t), held = this.events.stroke, finger = this.finger;
    if (!run) return null;
    if (run.gesture === 'tap') {
      const at = finger?.at ?? (held ? null : this.pointer.at);
      return at ? { finger: false, at, sizeM: run.sizeM(), turn: bootTurn(strokeSeed(this.events.nextStroke)), way: null, trackM: 0 } : null;
    }
    const at = finger?.from ?? held?.from ?? this.pointer.at, beats = finger?.beats ?? held?.beats;
    if (!at) return null;
    const swipe = beats ? swipeOf(beats, now) : null;
    return { finger: true, at, sizeM: run.sizeM(), turn: 0, way: swipe?.way ?? null, trackM: swipe ? SWEEP_SHARE * throwOf(swipe.speed) : 0 };
  }

  /** The menu as god mode stands: the tool on, the place under the brush, the brush's sizes, whether there is an event to
   * undo, and what the last one did that the player should know. */
  private show(): void {
    this.menu.show({ tool: this.tool, probe: this.pointer.probe, radius: this.radius, radii: radiiFor(this.tool?.least), all: RADII_M, undoable: this.events.undoable(), note: this.says.note });
  }

  /** Take the brush's radius `m`; it shows its size on the map for `SIZE_SHOWN_MS`. */
  private sized(m: number): void {
    this.radius = m; this.view.sizeShownTill = performance.now() + SIZE_SHOWN_MS;
    this.show(); this.page.wake();
    schedule.after(SIZE_SHOWN_MS, () => this.page.wake());
  }
}
