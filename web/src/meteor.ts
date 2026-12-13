// The Meteor shower of god mode (god-tools.ts): while the brush is held, bodies fall from the sky at places drawn under
// it, one every few tenths of a second, each seen falling for about a second. Where one strikes land the core cuts its
// crater and heats the ground about it; where it strikes standing liquid it cuts its crater in the floor and raises
// rings of waves (wasm/src/edit/make.rs `impact`: `Act::Impact`, `Act::Heat`; the waves are the Tsunami's, god-wave.ts
// `WaveRun.launch`, which call the core's surge, `Act::Surge`, where they come ashore). Every `SETTLE_EVERY_S` a landing
// asks the world to settle at once, the stroke going on, so the map shows the world's own craters, scorched ground and
// fire as the shower falls (front.ts). Let go, no more fall; those in the air still land and their waves arrive, then the
// stroke settles. This holds the bodies and their timing and writes them as events (tool-events.ts): a `rock` while it
// falls, an `impact` once it landed. Every draw is from the stroke's seed (seed.ts), so the same stroke falls the same.
import type { Probe } from './god-types';
import { Airborne } from './airborne';
import { unit, seedOf } from './seed';
import { blastOf } from './jolt';
import { stopS, type ToolEvent, type ToolEvents } from './tool-events';
import type { Point } from './stroke';

/** A body of the shower: where it lands (squares), its crater's radius and depth (m), its seed word, when it landed (s;
 * 0: not yet), whether it strikes standing liquid (null: not known yet; the core's answer is the last word, `afloat`),
 * when its waves were raised (s; 0: none, -1: they are done), its event while it falls and the event of its blast. */
export interface Meteor {
  at: Point; craterM: number; depthM: number; seed: number; hit: number; wet: boolean | null; splashed: number;
  rock: ToolEvent; impact: { id: number; e: ToolEvent } | null;
}

/** What the shower asks of god mode: where the brush is (squares; null: nowhere), its radius and a square's side (m);
 * the part of the map in view (squares: west, north, east, south; null: not drawn yet); what lies under a place (the
 * core's `probe`); that a body landed (its impact sent to the core; `settle`: the world settles after it); and that a body
 * in the liquid raises its waves (they flood the shores they reach, god.ts). */
export interface ShowerHooks {
  where(): Point | null; radiusM(): number; squareM(): number;
  view(): [number, number, number, number] | null;
  probe(at: Point, answer: (p: Probe) => void): void;
  impact(m: Meteor, settle: boolean): void; waves(m: Meteor, travelS: number): void;
}

/** A crater's radius is this share of the brush's radius (no less than `CRATER_LEAST_M`), times a draw between
 * `CRATER_SPREAD[0]` and `[1]`: the brush is where they fall, and a wider brush brings larger bodies. */
const CRATER_SHARE = 0.6, CRATER_LEAST_M = 350, CRATER_SPREAD = [0.65, 1.35];
/** A simple crater is a fifth as deep as it is wide (Pike 1977): its depth, in radii. */
const DEPTH_RADII = 0.4;
/** A body begins to fall every this many s on average (drawn from an exponential), but no sooner than the least. */
const EVERY_S = 0.42, EVERY_LEAST_S = 0.16;
/** A body falls for this many s, and up to this many more. */
const FALL_S = 1.1, FALL_MORE_S = 0.4;
/** The bodies of one shower come from one way on the screen (its radiant), each within this many radians of it. */
const RADIANT_SPREAD = 0.35;
/** Where the view is narrower than the brush, this share of the bodies fall within the view (most of the shower is
 * seen wherever one looks); the rest anywhere under the brush. Tries at a place in the view before giving up. */
const IN_VIEW = 0.7, IN_VIEW_TRIES = 24;
/** A landing asks the world to settle at once (its craters built, its fire lit) when this long passed since the last
 * that did, s: often enough that the world's own fire runs with the shower, seldom enough for the core to keep up. */
const SETTLE_EVERY_S = 1.5;
/** Where the core has not answered yet, a place is taken as standing liquid where the open low ground lies within this
 * many m of it (`Probe.low`), or its cell holds less than this share of land. */
const WET_NEAR_M = 80, WET_LAND_SHARE = 0.15;
/** The waves a body raises in the liquid run out to the shores for this long, s; the stroke waits this much longer
 * before it settles, so the last shore they reach has its flood sent (god-wave.ts `onShore`, at a frame). */
const WAVE_TRAVEL_S = 2.4, SHORE_WAIT_S = 0.3;
/** What a landing's blast leaves in the air (its cloud of dust and soot, its steam) lasts while the shower's stroke has
 * not settled, then fades over this long, s. */
export const SHOWER_FADE_S = 14;
/** A landing in liquid flashes this share of a landing on land. */
const FLASH_WET = 0.5;
/** The most landings the shower keeps count of: the newest (a long hold leaves many). */
const HITS_MOST = 48;
/** The most places a burn of the map grows from (burns.ts `SEEDS`). */
const LIT_MOST = 8;
/** The streams of a shower's draws: its radiant, the gap before a body, and what each body draws. */
const SHOWER_RADIANT_STREAM = 0x7ad1, SHOWER_GAP_STREAM = 0x6a9;

export class Shower {
  /** The bodies in the air (each lands when its fall ends), those that landed (oldest first), and those whose impact the core has not answered. */
  private air = new Airborne<Meteor>();
  private hits: Meteor[] = [];
  private asked: Meteor[] = [];
  private held = false;
  /** The stroke the shower is of, its seed, the bodies begun (their draws' numbers), the last time it was ticked (s), the
   * time the next body begins to fall, the shower's way on the screen (radians), when a landing last asked the world to
   * settle, and when the places a burn grows from were last asked for (s). */
  private stroke = 0;
  private seed = 0;
  private begun = 0;
  private nowS = 0;
  private next = 0;
  private radiant = 0;
  private settledAt = 0;
  private sitesFrom = 0;

  constructor(private hooks: ShowerHooks, private events: ToolEvents) {}

  /** The brush of stroke `stroke` (seed `seed`) is held at `nowS`: bodies begin to fall under it, the first at once. */
  begin(stroke: number, seed: number, nowS: number): void {
    this.held = true; this.stroke = stroke; this.seed = seed; this.begun = 0;
    this.nowS = nowS; this.next = nowS; this.settledAt = nowS;
    this.radiant = 2 * Math.PI * unit(seed, SHOWER_RADIANT_STREAM);
  }

  /** The brush is let go: no more fall; those in the air land. */
  release(): void { this.held = false; }

  /** Whether a body is in the air, or its waves on their way to the shores. */
  inAir(): boolean { return this.air.inAir() || this.hits.some(h => this.flooding(h)); }

  /** Every body in the air lands now and the stroke waits for no wave (it settles at once). */
  flush(): void {
    this.held = false;
    this.air.flush(this.nowS, (m, t) => this.land(m, t));
    for (const h of this.hits) if (this.flooding(h)) h.splashed = -1;
  }

  /** The core's answer to the oldest impact not answered: whether it struck standing liquid. */
  afloat(wet: boolean): void {
    const m = this.asked.shift();
    if (!m) return;
    m.wet = wet;
    if (m.impact) m.impact.e.a = wet ? 1 : 0;
    if (wet) this.splash(m);
  }

  /** The places of the landings on land since this was last asked, m, for the burn the map plays (`LIT_MOST`, the
   * newest): the burn grows from them; and the largest of their craters' radii, m: the ground is hot that far about
   * them (front.ts `burnt`). */
  sites(): { lit: [number, number][]; hotM: number } {
    const m = this.hooks.squareM(), from = this.sitesFrom;
    this.sitesFrom = this.nowS;
    const landed = this.hits.filter(h => !h.wet && h.hit > from).slice(-LIT_MOST);
    return { lit: landed.map(h => [h.at[0] * m, h.at[1] * m]), hotM: Math.max(0, ...landed.map(h => h.craterM)) };
  }

  /** The stroke settled: what the landings left in the air fades. */
  fade(): void {
    for (const h of this.hits) if (h.impact && h.impact.e.endS === Infinity) this.events.end(h.impact.id, this.nowS);
  }

  /** Nothing of the shower stays in it (a new world, god mode closed): its events are cleared by their owner. */
  clear(): void { this.held = false; this.air.clear(); this.hits = []; this.asked = []; }

  /** A moment of the shower at `nowS` (s): bodies begin to fall while held, those due land, and the waves that reached
   * the shores are done with. */
  tick(nowS: number): void {
    this.nowS = nowS;
    const at = this.hooks.where();
    while (this.held && at && nowS >= this.next) {
      const m = this.spawn(at, this.next);
      this.air.launch(m, m.rock.t0S + m.rock.lifeS);
      this.next += Math.max(EVERY_LEAST_S, -Math.log(1 - unit(seedOf(this.seed, this.begun), SHOWER_GAP_STREAM)) * EVERY_S);
    }
    if (!this.held || !at) this.next = Math.max(this.next, nowS);
    this.air.tick(nowS, (m, t) => this.land(m, t));
    for (const h of this.hits) if (this.flooding(h) && nowS >= h.splashed + WAVE_TRAVEL_S + SHORE_WAIT_S) h.splashed = -1;
    // (What faded is dropped, and the oldest past the most kept.)
    this.hits = this.hits.filter(h => this.flooding(h) || (h.impact !== null && nowS < stopS(h.impact.e))).slice(-HITS_MOST);
  }

  /** Whether the waves of landing `h` are on their way to the shores. */
  private flooding(h: Meteor): boolean { return h.splashed > 0; }

  /** A body that begins to fall at `born` (s) at a place drawn evenly over the brush about `at` (squares); the core is
   * asked what lies there while it falls. */
  private spawn(at: Point, born: number): Meteor {
    const draw = seedOf(this.seed, this.begun++);
    let n = 0;
    const r = (): number => unit(draw, n++);
    const rad = this.hooks.radiusM(), sq = this.hooks.squareM(), place = this.place(at, rad / sq, r);
    const craterM = Math.max(CRATER_SHARE * rad, CRATER_LEAST_M) * (CRATER_SPREAD[0] + (CRATER_SPREAD[1] - CRATER_SPREAD[0]) * r());
    const fallS = FALL_S + FALL_MORE_S * r(), way = this.radiant + RADIANT_SPREAD * (2 * r() - 1);
    const rock: ToolEvent = { kind: 'rock', stroke: this.stroke, at: place, t0S: born, lifeS: fallS, size: craterM, seed: draw, a: way, b: 0 };
    this.events.add(rock);
    const m: Meteor = { at: place, craterM, depthM: DEPTH_RADII * craterM, seed: draw, hit: 0, wet: null, splashed: 0, rock, impact: null };
    this.hooks.probe(m.at, p => {
      if (m.wet !== null) return;
      const [x0, y0, x1, y1] = p.bounds, cell = (x1 - x0) * (y1 - y0) * sq * sq;
      m.wet = (p.low !== null && Math.hypot(p.low[0], p.low[1]) * sq < WET_NEAR_M) || p.land < WET_LAND_SHARE * cell;
    });
    return m;
  }

  /** A place drawn evenly over the brush about `at` of radius `rad` (squares) by the draws `r`; where the view is
   * narrower than the brush, mostly within the view (`IN_VIEW`). */
  private place(at: Point, rad: number, r: () => number): Point {
    const draw = (): Point => {
      const d = rad * Math.sqrt(r()), a = r() * 2 * Math.PI;
      return [at[0] + d * Math.cos(a), at[1] + d * Math.sin(a)];
    };
    const v = this.hooks.view();
    if (!v || (v[2] - v[0]) * (v[3] - v[1]) >= Math.PI * rad * rad || r() > IN_VIEW) return draw();
    // (Drawn evenly over the part of the view the brush's box covers, kept where it lies in the brush.)
    const [x0, y0, x1, y1] = [Math.max(v[0], at[0] - rad), Math.max(v[1], at[1] - rad), Math.min(v[2], at[0] + rad), Math.min(v[3], at[1] + rad)];
    for (let k = 0; k < IN_VIEW_TRIES && x1 > x0 && y1 > y0; k++) {
      const p: Point = [x0 + (x1 - x0) * r(), y0 + (y1 - y0) * r()];
      if (Math.hypot(p[0] - at[0], p[1] - at[1]) <= rad) return p;
    }
    return draw();
  }

  /** Body `m` lands at `t` (s): its impact goes to the core (asking the world to settle after it, every `SETTLE_EVERY_S`),
   * and it shows what it left (an `impact` event, open till the stroke settles); in the liquid it raises its waves. */
  private land(m: Meteor, t: number): void {
    m.hit = t;
    m.rock.lifeS = Math.min(m.rock.lifeS, t - m.rock.t0S);
    const e: ToolEvent = { kind: 'impact', stroke: this.stroke, at: m.at, t0S: t, lifeS: SHOWER_FADE_S, size: m.craterM, seed: m.seed, a: m.wet ? 1 : 0, b: blastOf(m.craterM) * (m.wet ? FLASH_WET : 1), endS: Infinity };
    m.impact = { id: this.events.add(e), e };
    this.hits.push(m);
    this.asked.push(m);
    const settle = t - this.settledAt >= SETTLE_EVERY_S;
    if (settle) this.settledAt = t;
    this.hooks.impact(m, settle);
    if (m.wet) this.splash(m);
  }

  /** Landing `m` struck standing liquid: its waves run out (once). */
  private splash(m: Meteor): void {
    if (m.splashed || !m.hit) return;
    m.splashed = this.nowS;
    this.hooks.waves(m, WAVE_TRAVEL_S);
  }
}
