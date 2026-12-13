// The two small tools of god mode, Stomp and Flick (god-tools.ts, god-run.ts `blowRun`): a giant's boot comes down where the player
// taps, a giant's fingertip sweeps along the way the player swipes. This holds each blow's own moment and writes it as events
// (tool-events.ts): a `boot` that falls fast, presses and lifts; a `gust` along the strip the fingertip sweeps (the finger itself
// is never drawn); `clods` of soil thrown up that rain down. At the moment of contact it asks the page's census who stands under
// the shape (`BlowPorts.reach`), takes those members as dead, lays their bodies (crushed under a boot; thrown, each along its own
// arc to a place in a fan, by a flick), and asks the core to lay the print or the scrape and kill the takers (`BlowAsk`). Every
// draw is from the stroke's seed (seed.ts), so the same stroke looks the same. What is in the air lands through `Airborne`, as the
// meteors of the shower do, and the stroke settles once all has.
import { Airborne } from './airborne';
import type { BlowAsk, BlowBody, BlowPorts, Shape, Victim } from './blow-types';
import { flightOf, landingOf, lightnessOf, TURNS_ANIMAL, TURNS_TREE } from './blow-flight';
import { seedOf, unit } from './seed';
import type { Point } from './stroke';
import { throwOf } from './swipe';
import type { ToolEvents } from './tool-events';

/** The poses the boot is baked in (web/textures/boot.json, written by web/textures/bake/boot.py, injected by build.mjs): the way
 * the toe points as a compass heading (degrees clockwise from north) and where the pose lies in the atlas. */
declare const BOOT: { mpp: number; solemetres: number; poses: { yaw: number; box: number[]; anchor: number[] }[] };

/** The sole of a boot is this share as wide as it is long (a hiking boot: 11 m by 30 m). */
export const SOLE_WIDTH_SHARE = 11 / 30;
/** A boot falls for this long, s (a fast slam), presses the ground, and lifts away over the last. */
export const BOOT_FALL_S = 0.32, BOOT_REST_S = 0.22, BOOT_LIFT_S = 0.9;
/** The members within this many sole lengths of a boot's middle run from it from the moment it comes into the sky, and the
 * members within this many m of a flick's strip run from the fingertip. */
const FLEE_SOLES = 2.5, FLEE_FINGER_M = 40;
/** A boot presses the ground this share of its length deep (the core clamps it to what the ground can hold). */
const PRINT_DEPTH_SHARE = 0.012;
/** A fingertip is this wide, m, and sweeps a strip of this share of the throw's reach (a faster hand sweeps farther). */
export const FINGER_M = 7, SWEEP_SHARE = 0.4;
/** The fingertip meets the first of the strip this long after the swipe is let go, s, and the wind runs along the strip in the
 * next `GUST_WAVE_S`; the soil it throws and the dust it raises show for `GUST_LIFE_S`. */
export const GUST_LEAD_S = 0.16;
const GUST_WAVE_S = 0.3, GUST_LIFE_S = 3.2;
/** A flick scrapes the ground this deep, m. */
const SCRAPE_DEPTH_M = 0.4;
/** Soil thrown up shows for this long, s, and a little longer for a larger blow, by this many s for each m of the shape's length. */
const CLODS_BASE_S = 2.5, CLODS_PER_M_S = 0.04;
/** A body that lands raises a small puff of dust and soil, drawn for this long, s; at most this many of the largest bodies do, and
 * none of one smaller than this, m. */
const THUD_LIFE_S = 2.2, THUDS_MOST = 12, THUD_LEAST_M = 0.6;
/** A thing thrown into water is tried again at this share of its reach, at most this many times. */
const LAND_BACK = 0.7, LAND_TRIES = 5;
/** The streams of a blow's draws: the way the toe points, and what each victim draws. */
const BOOT_YAW_STREAM = 0x5b01, VICTIM_STREAM = 0x5b02;

/** The turn of the boot stroke seed `seed` brings (radians clockwise from east, the sole's long axis toward the toe): one of the
 * poses the boot is baked in, drawn from the seed. The aim shows it before the stroke begins. */
export function bootTurn(seed: number): number {
  const yaw = BOOT.poses[Math.floor(unit(seed, BOOT_YAW_STREAM) * BOOT.poses.length)].yaw;
  return ((yaw - 90) * Math.PI) / 180;
}

/** What the blow asks of god mode: the squares' side (m), the page's census and bodies, the core's blow, and whether a square is
 * land. */
export interface BlowHooks {
  squareM(): number;
  ports(): BlowPorts;
  strike(ask: BlowAsk): void;
  landAt(at: Point): boolean;
}

/** What is in the air: a boot that comes down to press, a fingertip that comes to the first of its strip, a body that lands. */
type Moment =
  | { is: 'press'; stroke: number; seed: number; at: Point; sizeM: number; turn: number }
  | { is: 'finger'; stroke: number; seed: number; at: Point; way: Point; throwM: number }
  | { is: 'thud'; stroke: number; seed: number; at: Point; sizeM: number };

export class Blow {
  private air = new Airborne<Moment>();
  /** The last time the blow was ticked (s): what lands at once lands then. */
  private nowS = 0;

  constructor(private hooks: BlowHooks, private events: ToolEvents) {}

  /** Whether a boot, a fingertip or a body is in the air. */
  inAir(): boolean { return this.air.inAir(); }

  /** Everything in the air comes to the ground now (the stroke settles at once). */
  flush(): void { this.air.flush(this.nowS, (m, t) => this.land(m, t)); }

  /** Nothing of the blow stays (a new world, god mode closed): its events are cleared by their owner. */
  clear(): void { this.air.clear(); }

  /** A moment of the blow at `nowS` (s): what is due lands. */
  tick(nowS: number): void { this.nowS = nowS; this.air.tick(nowS, (m, t) => this.land(m, t)); }

  /** A boot of sole `sizeM` m long comes down at `at` (squares) from `nowS` (s), the turn of stroke seed `seed`: the members near
   * run from it at once. */
  stomp(stroke: number, seed: number, nowS: number, at: Point, sizeM: number): void {
    const turn = bootTurn(seed), sq = this.hooks.squareM();
    const lifeS = BOOT_FALL_S + BOOT_REST_S + BOOT_LIFT_S;
    this.events.add({ kind: 'boot', stroke, at, t0S: nowS, lifeS, size: sizeM, seed, a: turn, b: 0, c: BOOT_FALL_S });
    this.hooks.ports().flee([at[0] * sq, at[1] * sq], FLEE_SOLES * sizeM, nowS);
    this.air.launch({ is: 'press', stroke, seed, at, sizeM, turn }, nowS + BOOT_FALL_S);
  }

  /** A fingertip sweeps from `at` (squares) along `way` (a unit vector, east and south) when the swipe is let go at `nowS` (s); the
   * swipe's speed, css px a second, says how far it throws. */
  flick(stroke: number, seed: number, nowS: number, at: Point, way: Point, pxPerS: number): void {
    const throwM = throwOf(pxPerS), sweepM = SWEEP_SHARE * throwM, sq = this.hooks.squareM();
    this.events.add({ kind: 'gust', stroke, at, t0S: nowS, lifeS: GUST_LIFE_S, size: FINGER_M, seed, a: Math.atan2(way[1], way[0]), b: sweepM, c: throwM });
    this.hooks.ports().flee([at[0] * sq + (way[0] * sweepM) / 2, at[1] * sq + (way[1] * sweepM) / 2], sweepM / 2 + FLEE_FINGER_M, nowS);
    this.air.launch({ is: 'finger', stroke, seed, at, way, throwM }, nowS + GUST_LEAD_S);
  }

  /** A moment of the blow comes at `t` (s). */
  private land(m: Moment, t: number): void {
    if (m.is === 'press') this.press(m, t);
    else if (m.is === 'finger') this.sweep(m, t);
    else this.thud(m, t);
  }

  /** The boot meets the ground at `t`: those it stands on are crushed, the core lays the print, soil rains. */
  private press(m: Extract<Moment, { is: 'press' }>, t: number): void {
    const sq = this.hooks.squareM(), lengthM = m.sizeM, widthM = SOLE_WIDTH_SHARE * m.sizeM;
    const shape: Shape = { x: m.at[0] * sq, y: m.at[1] * sq, turn: m.turn, lengthM, widthM };
    const ports = this.hooks.ports(), victims = ports.reach(shape, t);
    ports.slay(victims, t);
    ports.lay(victims.map((v, i) => this.crushed(v, m.stroke, seedOf(m.seed, i))));
    this.hooks.strike({ kind: 'stomp', at: m.at, turn: m.turn, lengthM, widthM, depthM: PRINT_DEPTH_SHARE * lengthM, seed: m.seed, victims: victims.map(v => ({ cell: v.cell, group: v.group, members: 1, lies: null })), to: null });
    this.events.add({ kind: 'clods', stroke: m.stroke, at: m.at, t0S: t, lifeS: CLODS_BASE_S + CLODS_PER_M_S * lengthM, size: widthM / 2, seed: m.seed, a: m.turn, b: lengthM / 2, c: 0 });
  }

  /** A body crushed where it stood. */
  private crushed(v: Victim, stroke: number, seed: number): BlowBody {
    return { cell: v.cell, group: v.group, root: v.root, x: v.x, y: v.y, ent: v.ent, len: v.len, angle: v.heading, cause: 'crushed', stroke, seed, flight: null, look: 'animal' };
  }

  /** The fingertip meets the strip at `t`: its members and trees are thrown, each in the fan, the core scrapes the ground and kills
   * the takers, soil flies along the strip. */
  private sweep(m: Extract<Moment, { is: 'finger' }>, t: number): void {
    const sq = this.hooks.squareM(), sweepM = SWEEP_SHARE * m.throwM;
    const from: Point = [m.at[0] * sq, m.at[1] * sq];
    const shape: Shape = { x: from[0] + (m.way[0] * sweepM) / 2, y: from[1] + (m.way[1] * sweepM) / 2, turn: Math.atan2(m.way[1], m.way[0]), lengthM: sweepM + FINGER_M, widthM: FINGER_M };
    const ports = this.hooks.ports(), victims = ports.reach(shape, t), trees = ports.trees(shape);
    ports.slay(victims, t);
    const along = (x: number, y: number) => Math.min(Math.max(((x - from[0]) * m.way[0] + (y - from[1]) * m.way[1]) / Math.max(sweepM, 1e-6), 0), 1);
    /** The thing number `k` standing at (`x`, `y`) m, `lenM` long, is thrown: where it lands, and when it leaves (the wind reaches it as it runs along the strip). */
    const thrown = (x: number, y: number, lenM: number, k: number): { draw: number; to: Point; leaves: number } => {
      const draw = seedOf(m.seed, VICTIM_STREAM, k);
      return { draw, to: this.landing([x, y], m.way, m.throwM, lenM, draw), leaves: t + GUST_WAVE_S * along(x, y) };
    };
    const dead = victims.map((v, i) => thrown(v.x, v.y, v.len, i));
    const bodies: BlowBody[] = victims.map((v, i): BlowBody => ({
      cell: v.cell, group: v.group, root: v.root, x: dead[i].to[0], y: dead[i].to[1], ent: v.ent, len: v.len, angle: 2 * Math.PI * unit(dead[i].draw, 3), cause: 'broken', stroke: m.stroke, seed: dead[i].draw,
      flight: flightOf([v.x, v.y], dead[i].to, dead[i].leaves, TURNS_ANIMAL), look: 'animal',
    }));
    trees.forEach((tr, i) => {
      const f = thrown(tr.x, tr.y, tr.heightM, victims.length + i);
      bodies.push({ cell: -1, group: -1, root: -1, x: f.to[0], y: f.to[1], ent: 0, len: tr.heightM, angle: 2 * Math.PI * unit(f.draw, 3), cause: 'broken', stroke: m.stroke, seed: tr.seed, flight: flightOf([tr.x, tr.y], f.to, f.leaves, TURNS_TREE), look: 'tree' });
    });
    ports.lay(bodies);
    const heap: Point = [(from[0] + m.way[0] * m.throwM * 0.78) / sq, (from[1] + m.way[1] * m.throwM * 0.78) / sq];
    this.hooks.strike({
      kind: 'flick', at: [shape.x / sq, shape.y / sq], turn: shape.turn, lengthM: shape.lengthM, widthM: FINGER_M, depthM: SCRAPE_DEPTH_M, seed: m.seed,
      victims: victims.map((v, i) => ({ cell: v.cell, group: v.group, members: 1, lies: [dead[i].to[0] / sq, dead[i].to[1] / sq] as Point })), to: trees.length ? heap : null,
    });
    this.events.add({ kind: 'clods', stroke: m.stroke, at: [shape.x / sq, shape.y / sq], t0S: t, lifeS: GUST_LIFE_S, size: FINGER_M / 2, seed: m.seed, a: shape.turn, b: sweepM / 2, c: m.throwM });
    const biggest = bodies.filter(b => b.flight && b.len >= THUD_LEAST_M).sort((a, b) => b.len - a.len).slice(0, THUDS_MOST);
    for (const b of biggest) this.air.launch({ is: 'thud', stroke: m.stroke, seed: b.seed, at: [b.x / sq, b.y / sq], sizeM: b.len }, b.flight!.t0 + b.flight!.seconds);
  }

  /** Where a thing at `from` (m) lands: in a fan along the swipe, and on land (a place in the water is drawn nearer: the body
   * lies at the last land it reaches, or where it stood). */
  private landing(from: Point, way: Point, throwM: number, lenM: number, draw: number): Point {
    const sq = this.hooks.squareM(), light = lightnessOf(lenM), near = unit(draw, 1), side = unit(draw, 2);
    for (let k = 0; k < LAND_TRIES; k++) {
      const to = landingOf(from, way, throwM * LAND_BACK ** k, near, side, light);
      if (this.hooks.landAt([to[0] / sq, to[1] / sq])) return to;
    }
    return from;
  }

  /** A body lands at `t`: a puff of dust and soil where it fell. */
  private thud(m: Extract<Moment, { is: 'thud' }>, t: number): void {
    this.events.add({ kind: 'clods', stroke: m.stroke, at: m.at, t0S: t, lifeS: THUD_LIFE_S, size: Math.max(m.sizeM, 1) / 2, seed: m.seed, a: 0, b: 0, c: 0 });
  }
}
