// The Meteor shower of god mode (god-tools.ts): while the brush is held, bodies fall from the sky at random places
// under it, one every few tenths of a second, each seen falling for about a second. Where one strikes land the core
// cuts its crater and heats the ground about it; where it strikes standing liquid it cuts its crater in the floor and
// raises rings of waves (wasm/src/edit/make.rs `impact`: `Act::Impact`, `Act::Heat`; the waves are the Tsunami's, god-wave.ts
// `WaveRun.launch`, which call the core's surge, `Act::Surge`, where they come ashore). Every
// `SETTLE_EVERY_MS` a landing asks the world to settle at once, the stroke going on, so the map shows the world's own
// craters, scorched ground and fire as the shower falls (front.ts). Let go, no more fall; those in the air still land and
// their waves arrive, then the stroke settles. Each landing shakes the map. This holds the bodies and their timing;
// brush-meteor.ts draws them.
import type { MeteorSpec } from './brush-meteor';
import type { Probe } from './god-types';
import { Flashes } from './jolt';
import { schedule } from './schedule';

/** A body of the shower: where it lands (squares), its crater's radius and depth (m), when it began to fall and how
 * long it falls (ms), the way it comes from on the screen (a unit, x east, y south), its own number (its draws), when
 * it landed (ms; 0: not yet), whether it strikes standing liquid (null: not known yet; the core's answer is the last
 * word, `afloat`), when its waves were raised (ms; 0: none), and when what it left began to fade (ms; Infinity: not
 * yet, `Shower.fade`). */
export interface Meteor {
  at: [number, number]; craterM: number; depthM: number; born: number; fallMs: number; way: [number, number]; seed: number; hit: number;
  wet: boolean | null; splashed: number; fade: number;
}

/** What the shower asks of god mode: where the brush is (squares; null: nowhere), its radius and a square's side (m);
 * what lies under a place (the core's `probe`); that a body landed (its impact sent to the core; `settle`: the world
 * settles after it); that a body in the liquid raises its waves (they flood the shores they reach, god.ts); that
 * nothing is in the air or on its way any more; and the map drawn anew. */
export interface ShowerHooks {
  where(): [number, number] | null; radiusM(): number; squareM(): number;
  /** The part of the map in view, squares (west, north, east, south; null: not drawn yet). */
  view(): [number, number, number, number] | null;
  probe(at: [number, number], answer: (p: Probe) => void): void;
  impact(m: Meteor, settle: boolean): void; waves(m: Meteor, travelS: number): void;
  landed(): void; redraw(): void;
}

/** A crater's radius is this share of the brush's radius (no less than `CRATER_LEAST_M`), times a draw between
 * `CRATER_SPREAD[0]` and `[1]`: the brush is where they fall, and a wider brush brings larger bodies. */
const CRATER_SHARE = 0.6, CRATER_LEAST_M = 350, CRATER_SPREAD = [0.65, 1.35];
/** A simple crater is a fifth as deep as it is wide (Pike 1977): its depth, in radii. */
const DEPTH_RADII = 0.4;
/** A body begins to fall every this many ms on average (drawn from an exponential), but no sooner than the least. */
const EVERY_MS = 420, EVERY_LEAST_MS = 160;
/** A body falls for this many ms, and up to this many more. */
const FALL_MS = 1100, FALL_MORE_MS = 400;
/** The bodies of one shower come from one way on the screen (its radiant), each within this many radians of it. */
const RADIANT_SPREAD = 0.35;
/** A falling body is drawn this many heights of the view up the screen over where it lands when it comes into the
 * view's sky, and this many off to the side it comes from (the map's angled view stands height up the screen). */
const LIFT = 1.1, SLANT = 0.35;
/** The head's radius at the start and at the end of the fall, in crater radii (it heats and swells as it comes into
 * thicker air); no wider than this share of the view's height (near, a white-hot ball never fills the view), no less
 * than this share. */
const HEAD_RADII = [0.05, 0.14], HEAD_VIEW = 0.05, HEAD_LEAST_VIEW = 0.006;
/** The wind over the shower's smoke, m/s east and south. */
const WIND_M_S: [number, number] = [4, 1];
/** Where the view is narrower than the brush, this share of the bodies fall within the view (most of the shower is
 * seen wherever one looks); the rest anywhere under the brush. Tries at a place in the view before giving up. */
const IN_VIEW = 0.7, IN_VIEW_TRIES = 24;
/** A landing asks the world to settle at once (its craters built, its fire lit) when this long passed since the last
 * that did, ms: often enough that the world's own fire runs with the shower, seldom enough for the core to keep up. */
const SETTLE_EVERY_MS = 1500;
/** Where the core has not answered yet, a place is taken as standing liquid where the open low ground lies within this
 * many m of it (`Probe.low`), or its cell holds less than this share of land. */
const WET_NEAR_M = 80, WET_LAND_SHARE = 0.15;
/** The waves a body raises in the liquid run out to the shores for this long, s; the stroke waits this much longer
 * before it settles, so the last shore they reach has its flood sent (god-wave.ts `onShore`, at a frame). */
const WAVE_TRAVEL_S = 2.4, SHORE_WAIT_S = 0.3;
/** A landing shakes the map by this many css px for a crater of `LANDING_SHAKE_CRATER_M`, by the square root of its size, at
 * most `LANDING_SHAKE_MOST_PX`; the shake dies away by e^-(t / `LANDING_SHAKE_MS`). */
const LANDING_SHAKE_PX = 11, LANDING_SHAKE_CRATER_M = 300, LANDING_SHAKE_MOST_PX = 30, LANDING_SHAKE_MS = 380;
/** A landing flashes the view (jolt.ts) with this strength for a crater of `LANDING_SHAKE_CRATER_M`, by the square root of
 * its size, at most 1; in liquid `FLASH_WET` of that. */
const LANDING_FLASH = 0.7, FLASH_WET = 0.5;
/** A landing rumbles a phone for this many ms, a larger one up to twice as long. */
const LANDING_RUMBLE_MS = 160;
/** A landing's shake is spent once this many times `LANDING_SHAKE_MS` have passed. */
const LANDING_SHAKE_SPENT = 6;
/** What a landing's blast leaves in the air (its cloud of dust and soot, its steam) lasts while the shower's stroke has
 * not settled, then fades over `SHOWER_FADE_MS` (`fade`); its last clears `CLEAR_MS` after that. */
export const SHOWER_FADE_MS = 5000, CLEAR_MS = 9000;
/** The most landings drawn: the newest (a long hold leaves many). */
const HITS_MOST = 48;
/** The most places a burn of the map grows from (burns.ts `SEEDS`). */
const LIT_MOST = 8;

export class Shower {
  /** The bodies in the air, those that landed (oldest first), and those whose impact the core has not answered. */
  private falling: Meteor[] = [];
  private hits: Meteor[] = [];
  private asked: Meteor[] = [];
  /** The flashes of the landings (the Jolt's). */
  private flashes = new Flashes();
  private held = false;
  /** When the next body begins to fall (ms), the shower's way on the screen (radians), the animation frame, and when a
   * landing last asked the world to settle (ms). */
  private next = 0;
  private radiant = 0;
  private frame = 0;
  private seeds = 0;
  private settledAt = 0;
  /** When the places a burn grows from were last asked for (ms, `sites`). */
  private sitesFrom = 0;

  constructor(private hooks: ShowerHooks) {}

  /** The brush is held: bodies begin to fall under it, the first at once. */
  begin(): void {
    this.held = true;
    this.next = performance.now();
    this.settledAt = this.next;
    this.radiant = Math.random() * 2 * Math.PI;
    this.run();
  }

  /** The brush is let go: no more fall; those in the air land. */
  release(): void { this.held = false; }

  /** Whether a body is in the air, or its waves on their way to the shores. */
  inAir(): boolean { return this.falling.length > 0 || this.hits.some(h => this.flooding(h)); }

  /** Every body in the air lands now and the stroke waits for no wave (it settles at once). */
  flush(): void {
    this.held = false;
    for (const m of this.falling.splice(0)) this.land(m, performance.now());
    for (const h of this.hits) if (this.flooding(h)) h.splashed = -1;
  }

  /** The core's answer to the oldest impact not answered: whether it struck standing liquid. */
  afloat(wet: boolean): void {
    const m = this.asked.shift();
    if (!m) return;
    m.wet = wet;
    if (wet) this.splash(m);
  }

  /** The places of the landings on land since this was last asked, m, for the burn the map plays (`LIT_MOST`, the
   * newest): the burn grows from them; and the largest of their craters' radii, m: the ground is hot that far about
   * them (front.ts `burnt`). */
  sites(): { lit: [number, number][]; hotM: number } {
    const m = this.hooks.squareM(), from = this.sitesFrom;
    this.sitesFrom = performance.now();
    const landed = this.hits.filter(h => !h.wet && h.hit > from).slice(-LIT_MOST);
    return { lit: landed.map(h => [h.at[0] * m, h.at[1] * m]), hotM: Math.max(0, ...landed.map(h => h.craterM)) };
  }

  /** The stroke settled: what the landings left in the air fades. */
  fade(): void {
    const now = performance.now();
    this.hits.forEach(h => { h.fade = Math.min(h.fade, now); });
    this.run();
  }

  /** Nothing of the shower stays (a new world, god mode closed, the stroke undone). */
  clear(): void {
    this.held = false; this.falling = []; this.hits = []; this.asked = [];
    this.flashes.clear();
    schedule.cancel(this.frame); this.frame = 0;
    this.hooks.redraw();
  }

  /** What the shower shows at `now` (ms) for the GPU to draw (brush-meteor.ts; null: nothing), on a view `viewM` m
   * tall: each body falling, its head drawn up the screen by its height (the map's angled view) and off to the side it
   * comes from, its trail back to where it came into the view's sky; each landing, as strong as it has not faded. */
  spec(now: number, viewM: number): MeteorSpec | null {
    if (!this.falling.length && !this.hits.length) return null;
    const sq = this.hooks.squareM(), m = (p: [number, number]): [number, number] => [p[0] * sq, p[1] * sq];
    const drawn = (b: Meteor, u: number): [number, number] => {
      const [x, y] = under(b, u);
      return [x, y - LIFT * (1 - u) * viewM];
    };
    // (The point on the ground under it: the view draws its height as the lift up the screen.)
    const under = (b: Meteor, u: number): [number, number] => {
      const left = (1 - u) * viewM, [x, y] = m(b.at);
      return [x + b.way[0] * SLANT * left, y + b.way[1] * SLANT * left];
    };
    return {
      falling: this.falling.map(b => {
        const u = Math.min(Math.max((now - b.born) / b.fallMs, 0), 1), grow = u * u;
        const headM = Math.min(b.craterM * (HEAD_RADII[0] + (HEAD_RADII[1] - HEAD_RADII[0]) * grow), HEAD_VIEW * viewM);
        return { head: drawn(b, u), headM: Math.max(headM, HEAD_LEAST_VIEW * viewM), done: u, top: drawn(b, 0), fallS: b.fallMs / 1000, seed: b.seed, under: under(b, u), underTop: under(b, 0) };
      }),
      landed: this.hits.map(h => ({
        at: m(h.at), craterM: h.craterM, age: (now - h.hit) / 1000, wet: h.wet === true, seed: h.seed,
        strong: h.fade === Infinity ? 1 : Math.max(0, 1 - (now - h.fade) / (SHOWER_FADE_MS + CLEAR_MS)),
      })),
      wind: WIND_M_S,
    };
  }

  /** Whether the waves of landing `h` are on their way to the shores. */
  private flooding(h: Meteor): boolean { return h.splashed > 0; }

  /** Run the shower's frames while a body falls or what landed shows. */
  private run(): void {
    if (!this.frame) this.frame = schedule.next(() => this.tick());
  }

  /** A frame: bodies begin to fall while held, those due land, waves that reached the shores are done with, and the map
   * is drawn anew (shaken, `shake`); the frames stop once nothing is left to show. */
  private tick(): void {
    this.frame = 0;
    const now = performance.now(), at = this.hooks.where();
    while (this.held && at && now >= this.next) {
      this.falling.push(this.spawn(at, this.next));
      this.next += Math.max(EVERY_LEAST_MS, -Math.log(1 - Math.random()) * EVERY_MS);
    }
    if (!this.held || !at) this.next = Math.max(this.next, now);
    const busy = this.inAir();
    this.falling = this.falling.filter(m => now < m.born + m.fallMs || (this.land(m, m.born + m.fallMs), false));
    for (const h of this.hits) if (this.flooding(h) && now >= h.splashed + 1000 * (WAVE_TRAVEL_S + SHORE_WAIT_S)) h.splashed = -1;
    if (busy && !this.inAir() && !this.held) this.hooks.landed();
    // (What faded is dropped, and the oldest past the most drawn.)
    this.hits = this.hits.filter(h => this.flooding(h) || now < h.fade + SHOWER_FADE_MS + CLEAR_MS).slice(-HITS_MOST);
    this.hooks.redraw();
    if (this.held || this.falling.length || this.hits.length) this.run();
  }

  /** A body that begins to fall at `born` (ms) at a place drawn evenly over the brush about `at` (squares); the core
   * is asked what lies there while it falls. */
  private spawn(at: [number, number], born: number): Meteor {
    const r = this.hooks.radiusM(), sq = this.hooks.squareM(), place = this.place(at, r / sq);
    const craterM = Math.max(CRATER_SHARE * r, CRATER_LEAST_M) * (CRATER_SPREAD[0] + (CRATER_SPREAD[1] - CRATER_SPREAD[0]) * Math.random());
    const w = this.radiant + RADIANT_SPREAD * (2 * Math.random() - 1);
    const m: Meteor = {
      at: place, craterM, depthM: DEPTH_RADII * craterM,
      born, fallMs: FALL_MS + FALL_MORE_MS * Math.random(), way: [Math.cos(w), Math.sin(w)], seed: this.seeds++ & 1023, hit: 0,
      wet: null, splashed: 0, fade: Infinity,
    };
    this.hooks.probe(m.at, p => {
      if (m.wet !== null) return;
      const [x0, y0, x1, y1] = p.bounds, cell = (x1 - x0) * (y1 - y0) * sq * sq;
      m.wet = (p.low !== null && Math.hypot(p.low[0], p.low[1]) * sq < WET_NEAR_M) || p.land < WET_LAND_SHARE * cell;
    });
    return m;
  }

  /** A place drawn evenly over the brush about `at` of radius `r` (squares); where the view is narrower than the
   * brush, mostly within the view (`IN_VIEW`). */
  private place(at: [number, number], r: number): [number, number] {
    const draw = (): [number, number] => {
      const d = r * Math.sqrt(Math.random()), a = Math.random() * 2 * Math.PI;
      return [at[0] + d * Math.cos(a), at[1] + d * Math.sin(a)];
    };
    const v = this.hooks.view();
    if (!v || (v[2] - v[0]) * (v[3] - v[1]) >= Math.PI * r * r || Math.random() > IN_VIEW) return draw();
    // (Drawn evenly over the part of the view the brush's box covers, kept where it lies in the brush.)
    const [x0, y0, x1, y1] = [Math.max(v[0], at[0] - r), Math.max(v[1], at[1] - r), Math.min(v[2], at[0] + r), Math.min(v[3], at[1] + r)];
    for (let k = 0; k < IN_VIEW_TRIES && x1 > x0 && y1 > y0; k++) {
      const p: [number, number] = [x0 + (x1 - x0) * Math.random(), y0 + (y1 - y0) * Math.random()];
      if (Math.hypot(p[0] - at[0], p[1] - at[1]) <= r) return p;
    }
    return draw();
  }

  /** Body `m` lands at `t` (ms): its impact goes to the core (asking the world to settle after it, every
   * `SETTLE_EVERY_MS`), and it shows what it left; in the liquid it raises its waves. */
  private land(m: Meteor, t: number): void {
    m.hit = t;
    this.hits.push(m);
    this.asked.push(m);
    const settle = t - this.settledAt >= SETTLE_EVERY_MS;
    if (settle) this.settledAt = t;
    this.hooks.impact(m, settle);
    this.flashes.add(t, LANDING_FLASH * Math.sqrt(m.craterM / LANDING_SHAKE_CRATER_M) * (m.wet ? FLASH_WET : 1));
    if (m.wet) this.splash(m);
    navigator.vibrate?.(Math.round(LANDING_RUMBLE_MS * Math.min(Math.sqrt(m.craterM / LANDING_SHAKE_CRATER_M), 2)));
  }

  /** Landing `m` struck standing liquid: its waves run out (once). */
  private splash(m: Meteor): void {
    if (m.splashed || !m.hit) return;
    m.splashed = performance.now();
    this.hooks.waves(m, WAVE_TRAVEL_S);
  }

  /** How strong the landings' flash is at `now` (ms), 0..1 (jolt.ts). */
  flash(now: number): number { return this.flashes.level(now); }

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
