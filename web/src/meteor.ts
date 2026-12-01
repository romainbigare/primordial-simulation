// The Meteor shower of god mode (god-tools.ts): while the brush is held, bodies fall from the sky at random places
// under it, one every few tenths of a second, each seen falling for about a second, and where each lands the core cuts
// its crater and heats the ground about it (wasm/src/edit.rs `impact`: `Act::Impact` and `Act::Heat`). Let go, no more
// fall; those in the air still land, then the stroke settles and what was heated burns on the map (front.ts). Each
// impact shakes the map, more the larger its crater. This holds the bodies and their timing; meteor-draw.ts draws them.
import { drawShower, type ShowerView } from './meteor-draw';

/** A body of the shower: where it lands (squares), its crater's radius and depth (m), when it began to fall and how
 * long it falls (ms), the way it comes from on the screen (a unit, x east, y south), its own number (its draws), when
 * it landed (ms; 0: not yet), and when what it left began to fade (ms; Infinity: not yet, `Shower.fade`). */
export interface Meteor { at: [number, number]; craterM: number; depthM: number; born: number; fallMs: number; way: [number, number]; seed: number; hit: number; fade: number }

/** What the shower asks of god mode: where the brush is (squares; null: nowhere), its radius and a square's side (m);
 * that a body landed (its impact sent to the core); that nothing is in the air any more; and the map drawn anew (it
 * reads the shake then, `shake`). */
export interface ShowerHooks {
  where(): [number, number] | null; radiusM(): number; squareM(): number;
  impact(m: Meteor): void; landed(): void; redraw(): void;
}

/** A crater's radius is this share of the brush's radius (no less than `CRATER_LEAST_M`), times a draw between
 * `CRATER_SPREAD[0]` and `[1]`: the brush is where they fall, and a wider brush brings larger bodies. */
const CRATER_SHARE = 0.4, CRATER_LEAST_M = 250, CRATER_SPREAD = [0.65, 1.35];
/** A simple crater is a fifth as deep as it is wide (Pike 1977): its depth, in radii. */
const DEPTH_RADII = 0.4;
/** A body begins to fall every this many ms on average (drawn from an exponential), but no sooner than the least. */
const EVERY_MS = 380, EVERY_LEAST_MS = 140;
/** A body falls for this many ms, and up to this many more. */
const FALL_MS = 950, FALL_MORE_MS = 400;
/** The bodies of one shower come from one way on the screen (its radiant), each within this many radians of it. */
const RADIANT_SPREAD = 0.35;
/** A landing shakes the map by this many css px for a crater of `LANDING_SHAKE_CRATER_M`, by the square root of its size, at
 * most `LANDING_SHAKE_MOST_PX`; the shake dies away by e^-(t / `LANDING_SHAKE_MS`). */
const LANDING_SHAKE_PX = 11, LANDING_SHAKE_CRATER_M = 300, LANDING_SHAKE_MOST_PX = 30, LANDING_SHAKE_MS = 380;
/** A landing rumbles a phone for this many ms, a larger one up to twice as long. */
const LANDING_RUMBLE_MS = 160;
/** A landing's shake is spent once this many times `LANDING_SHAKE_MS` have passed. */
const LANDING_SHAKE_SPENT = 6;
/** What a landing leaves (fire, smoke, glow) lasts while the shower's stroke has not settled, then fades over
 * `SHOWER_FADE_MS` once its burn plays on the map (`fade`); its last smoke clears `CLEAR_MS` after that. */
export const SHOWER_FADE_MS = 5000, CLEAR_MS = 9000;
/** The most landings drawn: the newest (a long hold leaves many). */
const HITS_MOST = 48;
/** The most places a burn of the map grows from (burns.ts `SEEDS`). */
const LIT_MOST = 8;

export class Shower {
  /** The bodies in the air, and those that landed, oldest first. */
  private falling: Meteor[] = [];
  private hits: Meteor[] = [];
  private held = false;
  /** When the next body begins to fall (ms), the shower's way on the screen (radians), and the animation frame. */
  private next = 0;
  private radiant = 0;
  private frame = 0;
  private seeds = 0;

  constructor(private hooks: ShowerHooks) {}

  /** The brush is held: bodies begin to fall under it, the first at once. */
  begin(): void {
    this.held = true;
    this.next = performance.now();
    this.radiant = Math.random() * 2 * Math.PI;
    this.run();
  }

  /** The brush is let go: no more fall; those in the air land. */
  release(): void { this.held = false; }

  /** Whether a body is in the air. */
  inAir(): boolean { return this.falling.length > 0; }

  /** Every body in the air lands now (the stroke settles at once). */
  flush(): void {
    this.held = false;
    for (const m of this.falling.splice(0)) this.land(m, performance.now());
  }

  /** The places of this stroke's landings, m, for the burn the map plays (`LIT_MOST`, the newest). */
  sites(): [number, number][] {
    const m = this.hooks.squareM();
    return this.hits.filter(h => h.fade === Infinity).slice(-LIT_MOST).map(h => [h.at[0] * m, h.at[1] * m]);
  }

  /** The stroke settled and its burn plays on the map: what the landings left fades. */
  fade(): void {
    const now = performance.now();
    this.hits.forEach(h => { h.fade = Math.min(h.fade, now); });
    this.run();
  }

  /** Nothing of the shower stays (a new world, god mode closed, the stroke undone). */
  clear(): void {
    this.held = false; this.falling = []; this.hits = [];
    cancelAnimationFrame(this.frame); this.frame = 0;
    this.hooks.redraw();
  }

  /** Draw the shower over the map (its corner at (ox, oy) css px, a square `s` css px) at `now`. */
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, now: number): void {
    if (!this.falling.length && !this.hits.length) return;
    const view: ShowerView = { ox, oy, s, squareM: this.hooks.squareM(), W: ctx.canvas.clientWidth, H: ctx.canvas.clientHeight };
    drawShower(ctx, view, this.falling, this.hits, now);
  }

  /** Run the shower's frames while a body falls or what landed shows. */
  private run(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.tick());
  }

  /** A frame: bodies begin to fall while held, those due land, and the map is drawn anew (shaken, `shake`); the
   * frames stop once nothing is left to show. */
  private tick(): void {
    this.frame = 0;
    const now = performance.now(), at = this.hooks.where();
    while (this.held && at && now >= this.next) {
      this.falling.push(this.spawn(at, this.next));
      this.next += Math.max(EVERY_LEAST_MS, -Math.log(1 - Math.random()) * EVERY_MS);
    }
    if (!this.held || !at) this.next = Math.max(this.next, now);
    const was = this.falling.length;
    this.falling = this.falling.filter(m => now < m.born + m.fallMs || (this.land(m, m.born + m.fallMs), false));
    if (was && !this.falling.length && !this.held) this.hooks.landed();
    // (What faded is dropped, and the oldest past the most drawn.)
    this.hits = this.hits.filter(h => now < h.fade + SHOWER_FADE_MS + CLEAR_MS).slice(-HITS_MOST);
    this.hooks.redraw();
    if (this.held || this.falling.length || this.hits.length) this.run();
  }

  /** A body that begins to fall at `born` (ms) at a place drawn evenly over the brush about `at` (squares). */
  private spawn(at: [number, number], born: number): Meteor {
    const r = this.hooks.radiusM(), sq = this.hooks.squareM(), d = r * Math.sqrt(Math.random()), a = Math.random() * 2 * Math.PI;
    const craterM = Math.max(CRATER_SHARE * r, CRATER_LEAST_M) * (CRATER_SPREAD[0] + (CRATER_SPREAD[1] - CRATER_SPREAD[0]) * Math.random());
    const w = this.radiant + RADIANT_SPREAD * (2 * Math.random() - 1);
    return {
      at: [at[0] + (d * Math.cos(a)) / sq, at[1] + (d * Math.sin(a)) / sq], craterM, depthM: DEPTH_RADII * craterM,
      born, fallMs: FALL_MS + FALL_MORE_MS * Math.random(), way: [Math.cos(w), Math.sin(w)], seed: this.seeds++ & 1023, hit: 0, fade: Infinity,
    };
  }

  /** Body `m` lands at `t` (ms): its impact goes to the core, and it shows what it left. */
  private land(m: Meteor, t: number): void {
    m.hit = t;
    this.hits.push(m);
    this.hooks.impact(m);
    navigator.vibrate?.(Math.round(LANDING_RUMBLE_MS * Math.min(Math.sqrt(m.craterM / LANDING_SHAKE_CRATER_M), 2)));
  }

  /** How far the landings that are not spent shake the map at `now`, css px east and south: each a tremor of its own,
   * dying away. */
  shake(now: number): [number, number] {
    let x = 0, y = 0;
    for (const h of this.hits) {
      const age = now - h.hit;
      if (age < 0 || age > LANDING_SHAKE_SPENT * LANDING_SHAKE_MS) continue;
      const amp = Math.min(LANDING_SHAKE_PX * Math.sqrt(h.craterM / LANDING_SHAKE_CRATER_M), LANDING_SHAKE_MOST_PX) * Math.exp(-age / LANDING_SHAKE_MS), p = h.seed * 1.7;
      x += amp * (0.65 * Math.sin(0.083 * age + p) + 0.35 * Math.sin(0.191 * age + 2 * p));
      y += amp * (0.6 * Math.cos(0.071 * age + 3 * p) + 0.4 * Math.sin(0.173 * age + p));
    }
    return [x, y];
  }
}
