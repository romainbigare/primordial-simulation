// The two small tools of god mode, Stomp and Flick (god-tools.ts, god-run.ts `blowRun`): a giant's boot comes down where the player
// taps, a giant's fingertip sweeps along the way the player swipes. This holds each blow's own moment and writes it as events
// (tool-events.ts): a `boot` that falls fast, presses and lifts; a `gust` along the strip the fingertip sweeps (the finger itself
// is never drawn); `clods` of soil thrown up that rain down. When the hand lets go it names the blow's mark (`BlowPorts.name`: its shape is known then, and the map shows it from the contact), asks for the trees a flick will
// throw, and asks the page's census who will stand under the shape at the moment of contact (`BlowPorts.reach`, once for the blow), takes those members as dead from then, makes the others run, and at contact lays their bodies (crushed under a boot; thrown, each along its own
// arc to a place in a fan, by a flick), and asks the core to lay the print or the scrape and kill the takers (`BlowAsk`). Every
// draw is from the stroke's seed (seed.ts), so the same stroke looks the same. What is in the air lands through `Airborne`, as the
// meteors of the shower do, and the stroke settles once all has.
import { Airborne } from './airborne';
import type { BlowAsk, BlowBody, BlowPorts, MarkAsk, Shape, TreeStand, Victim } from './blow-types';
import { flightOf, landingOf, lightnessOf, TURNS_ANIMAL, TURNS_TREE } from './blow-flight';
import { SURFACE_M } from './layout';
import { seedOf, unit } from './seed';
import type { Point } from './stroke';
import { throwOf } from './swipe';
import { GUST_LEAD_S, type ToolEvents } from './tool-events';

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
/** The wind runs along the strip in the `GUST_WAVE_S` after the fingertip meets it (`GUST_LEAD_S`, tool-events.ts); the soil it throws and the dust it raises show for `GUST_LIFE_S`. */
const GUST_WAVE_S = 0.3, GUST_LIFE_S = 3.2;
/** A flick scrapes the ground this deep, m. */
const SCRAPE_DEPTH_M = 0.4;
/** Soil thrown up shows for this long, s, and a little longer for a larger blow, by this many s for each m of the shape's length. */
const CLODS_BASE_S = 2.5, CLODS_PER_M_S = 0.04;
/** A body that lands raises a small puff of dust and soil, drawn for this long, s; at most this many of the largest bodies do, and
 * none of one smaller than this, m. */
const THUD_LIFE_S = 2.2, THUDS_MOST = 12, THUD_LEAST_M = 0.6;
/** The streams of a blow's draws: the way the toe points, and what each victim draws. */
const BOOT_YAW_STREAM = 0x5b01, VICTIM_STREAM = 0x5b02;

/** The turn of the boot stroke seed `seed` brings (radians clockwise from east, the sole's long axis toward the toe): the boot is always seen from
 * the side, its toe east (0) or west (pi), the seed picking which. The aim shows it before the stroke begins. */
export function bootTurn(seed: number): number { return unit(seed, BOOT_YAW_STREAM) < 0.5 ? 0 : Math.PI; }

/** What the blow asks of god mode: the squares' side (m), the page's census and bodies, the core's blow, and whether a square is
 * land. */
export interface BlowHooks {
  squareM(): number;
  ports(): BlowPorts;
  strike(stroke: number, ask: BlowAsk): void;
  landAt(at: Point): boolean;
}

/** What is in the air: a boot that comes down to press, a fingertip that comes to the first of its strip, a body that lands. */
type Moment =
  | { is: 'press'; stroke: number; seed: number; mark: MarkAsk; shape: Shape; victims: Victim[] }
  | { is: 'finger'; stroke: number; seed: number; at: Point; way: Point; throwM: number; mark: MarkAsk; shape: Shape; victims: Victim[]; trees: Promise<TreeStand[]> }
  | { is: 'thud'; stroke: number; seed: number; at: Point; sizeM: number; wet: boolean };

export class Blow {
  private air = new Airborne<Moment>();
  /** How many times all was cleared: an answer asked for before a clearing is let go. */
  private cleared = 0;

  constructor(private hooks: BlowHooks, private events: ToolEvents) {}

  /** Whether a boot, a fingertip or a body is in the air. */
  inAir(): boolean { return this.air.inAir(); }

  /** How many boots have yet to meet the ground. */
  falling(): number { return this.air.count(m => m.is === 'press'); }

  /** Nothing of the blow stays (a new world, an undo): its events are cleared by their owner. */
  clear(): void { this.air.clear(); this.cleared++; }

  /** A moment of the blow at `nowS` (s): what is due lands. */
  tick(nowS: number): void { this.air.tick(nowS, (m, t) => this.land(m, t)); }

  /** A boot of sole `sizeM` m long comes down at `at` (squares) from `nowS` (s), the turn of stroke seed `seed`: the members near
   * run from it at once. */
  stomp(stroke: number, seed: number, nowS: number, at: Point, sizeM: number): void {
    const turn = bootTurn(seed), sq = this.hooks.squareM();
    const lifeS = BOOT_FALL_S + BOOT_REST_S + BOOT_LIFT_S;
    this.events.add({ kind: 'boot', stroke, at, t0S: nowS, lifeS, size: sizeM, seed, a: turn, b: 0, c: BOOT_FALL_S });
    const lengthM = sizeM, widthM = SOLE_WIDTH_SHARE * sizeM, contactS = nowS + BOOT_FALL_S;
    const shape: Shape = { x: at[0] * sq, y: at[1] * sq, turn, lengthM, widthM };
    const mark: MarkAsk = { kind: 'stomp', at, turn, lengthM, widthM, depthM: PRINT_DEPTH_SHARE * lengthM, seed };
    this.hooks.ports().name(stroke, mark, contactS);
    const victims = this.claim(shape, stroke, contactS, [at[0] * sq, at[1] * sq], FLEE_SOLES * sizeM, nowS);
    this.air.launch({ is: 'press', stroke, seed, mark, shape, victims }, contactS);
  }

  /** A fingertip sweeps from `at` (squares) along `way` (a unit vector, east and south) when the swipe is let go at `nowS` (s); the
   * swipe's speed on the ground, m a second, says how far it throws. */
  flick(stroke: number, seed: number, nowS: number, at: Point, way: Point, mPerS: number): void {
    const throwM = throwOf(mPerS), sweepM = SWEEP_SHARE * throwM, sq = this.hooks.squareM();
    this.events.add({ kind: 'gust', stroke, at, t0S: nowS, lifeS: GUST_LIFE_S, size: FINGER_M, seed, a: Math.atan2(way[1], way[0]), b: sweepM, c: throwM });
    const from: Point = [at[0] * sq, at[1] * sq], mid: Point = [from[0] + (way[0] * sweepM) / 2, from[1] + (way[1] * sweepM) / 2];
    const shape: Shape = { x: mid[0], y: mid[1], turn: Math.atan2(way[1], way[0]), lengthM: sweepM + FINGER_M, widthM: FINGER_M };
    const ports = this.hooks.ports(), contactS = nowS + GUST_LEAD_S;
    // (The trees are asked for of the map as it shows now, before the mark is on it.)
    const trees = ports.trees(shape);
    const mark: MarkAsk = { kind: 'flick', at: [shape.x / sq, shape.y / sq], turn: shape.turn, lengthM: shape.lengthM, widthM: FINGER_M, depthM: SCRAPE_DEPTH_M, seed };
    ports.name(stroke, mark, contactS);
    const victims = this.claim(shape, stroke, contactS, mid, sweepM / 2 + FLEE_FINGER_M, nowS);
    this.air.launch({ is: 'finger', stroke, seed, at, way, throwM, mark, shape, victims, trees }, contactS);
  }

  /** The members the blow will reach at its contact, `contactS` (s), by where each will stand then, are named dead from then (`slay`), and the others within `radiusM` m of `at` run
   * from `nowS` (s), those named spared: one reach for the blow. */
  private claim(shape: Shape, stroke: number, contactS: number, at: Point, radiusM: number, nowS: number): Victim[] {
    const ports = this.hooks.ports(), victims = ports.reach(shape, contactS);
    ports.slay(victims, contactS, stroke);
    ports.flee(at, radiusM, nowS, victims);
    return victims;
  }

  /** A moment of the blow comes at `t` (s). */
  private land(m: Moment, t: number): void {
    if (m.is === 'press') this.press(m, t);
    else if (m.is === 'finger') this.sweep(m, t);
    else this.thud(m, t);
  }

  /** The boot meets the ground at `t`: those it stands on are crushed, the core lays the print, soil rains. */
  private press(m: Extract<Moment, { is: 'press' }>, t: number): void {
    const { lengthM, widthM } = m.shape, ports = this.hooks.ports(), victims = m.victims;
    ports.lay(victims.map((v, i) => this.crushed(v, m.stroke, seedOf(m.seed, i))));
    this.hooks.strike(m.stroke, { ...m.mark, victims: victims.map(v => ({ cell: v.cell, group: v.group, members: 1, lies: null })), to: null });
    this.events.add({ kind: 'clods', stroke: m.stroke, at: m.mark.at, t0S: t, lifeS: CLODS_BASE_S + CLODS_PER_M_S * lengthM, size: widthM / 2, seed: m.seed, a: m.mark.turn, b: lengthM / 2, c: 0 });
  }

  /** A body crushed where it stood. */
  private crushed(v: Victim, stroke: number, seed: number): BlowBody {
    return { cell: v.cell, group: v.group, root: v.root, x: v.x, y: v.y, ent: v.ent, len: v.len, angle: v.heading, cause: 'crushed', sinks: false, leaf: [0, 0, 0], stroke, seed, flight: null, look: 'animal' };
  }

  /** The fingertip meets the strip at `t`: its members and trees are thrown, each in the fan, the core scrapes the ground and kills
   * the takers, soil flies along the strip. The trees are thrown as soon as the card has answered which they are. */
  private sweep(m: Extract<Moment, { is: 'finger' }>, t: number): void {
    const sq = this.hooks.squareM(), sweepM = SWEEP_SHARE * m.throwM, { shape, victims } = m;
    const from: Point = [m.at[0] * sq, m.at[1] * sq];
    const dead = victims.map((v, i) => this.thrown(m, t, v.x, v.y, v.len, i));
    const bodies: BlowBody[] = victims.map((v, i): BlowBody => ({
      cell: v.cell, group: v.group, root: v.root, x: dead[i].to[0], y: dead[i].to[1], ent: v.ent, len: v.len, angle: 2 * Math.PI * unit(dead[i].draw, 3), cause: 'broken', sinks: dead[i].wet, leaf: [0, 0, 0], stroke: m.stroke, seed: dead[i].draw,
      flight: flightOf([v.x, v.y], dead[i].to, dead[i].leaves, TURNS_ANIMAL), look: 'animal',
    }));
    this.hooks.ports().lay(bodies);
    this.thuds(m, bodies);
    // (The tall plants it tears up are carried to the heap; the core lays one only where it killed some.)
    const heap: Point = [(from[0] + m.way[0] * m.throwM * 0.78) / sq, (from[1] + m.way[1] * m.throwM * 0.78) / sq];
    this.hooks.strike(m.stroke, { ...m.mark, victims: victims.map((v, i) => ({ cell: v.cell, group: v.group, members: 1, lies: [dead[i].to[0] / sq, dead[i].to[1] / sq] as Point })), to: heap });
    this.events.add({ kind: 'clods', stroke: m.stroke, at: m.mark.at, t0S: t, lifeS: GUST_LIFE_S, size: FINGER_M / 2, seed: m.seed, a: shape.turn, b: sweepM / 2, c: m.throwM });
    const cleared = this.cleared;
    void m.trees.then(trees => { if (cleared === this.cleared) this.fell(m, t, trees); });
  }

  /** The trees `trees` of the strip are thrown, as the fingertip met it at `t`. (Only the plants that stand tall fly whole; the lower ones are torn up with the ground, in the soil and leaves it throws, and the core's scrape takes them.) */
  private fell(m: Extract<Moment, { is: 'finger' }>, t: number, trees: TreeStand[]): void {
    const bodies = trees.filter(tr => tr.heightM > SURFACE_M).map((tr, i): BlowBody => {
      const f = this.thrown(m, t, tr.x, tr.y, tr.heightM, m.victims.length + i);
      return { cell: -1, group: -1, root: -1, x: f.to[0], y: f.to[1], ent: tr.sprite, len: tr.heightM, angle: 2 * Math.PI * unit(f.draw, 3), cause: 'broken', sinks: f.wet, stroke: m.stroke, seed: tr.seed, flight: flightOf([tr.x, tr.y], f.to, f.leaves, TURNS_TREE), look: 'tree', leaf: tr.leaf };
    });
    this.hooks.ports().lay(bodies);
    this.thuds(m, bodies);
  }

  /** The thing number `k` standing at (`x`, `y`) m, `lenM` long, is thrown by the sweep `m` that met its strip at `t`: where it lands, and when it leaves (the wind reaches it as it runs along the strip). */
  private thrown(m: Extract<Moment, { is: 'finger' }>, t: number, x: number, y: number, lenM: number, k: number): { draw: number; to: Point; leaves: number; wet: boolean } {
    const sq = this.hooks.squareM(), sweepM = SWEEP_SHARE * m.throwM;
    const along = Math.min(Math.max(((x - m.at[0] * sq) * m.way[0] + (y - m.at[1] * sq) * m.way[1]) / Math.max(sweepM, 1e-6), 0), 1);
    const draw = seedOf(m.seed, VICTIM_STREAM, k);
    const to = this.landing([x, y], m.way, m.throwM, lenM, draw);
    return { draw, to, leaves: t + GUST_WAVE_S * along, wet: !this.hooks.landAt([to[0] / sq, to[1] / sq]) };
  }

  /** The puffs where the largest of `bodies` come down. (A body that falls in water makes a splash, whatever its size; on land only the large ones thud.) */
  private thuds(m: Extract<Moment, { is: 'finger' }>, bodies: BlowBody[]): void {
    const sq = this.hooks.squareM();
    const falls = bodies.filter(b => b.flight && (b.sinks || b.len >= THUD_LEAST_M)).sort((a, b) => b.len - a.len).slice(0, THUDS_MOST);
    for (const b of falls) this.air.launch({ is: 'thud', stroke: m.stroke, seed: b.seed, at: [b.x / sq, b.y / sq], sizeM: b.len, wet: b.sinks }, b.flight!.t0 + b.flight!.seconds);
  }

  /** Where a thing at `from` (m) lands: in a fan along the swipe, wherever that is (in water it splashes). */
  private landing(from: Point, way: Point, throwM: number, lenM: number, draw: number): Point {
    return landingOf(from, way, throwM, unit(draw, 1), unit(draw, 2), lightnessOf(lenM));
  }

  /** A body lands at `t`: a puff of dust and soil where it fell. */
  private thud(m: Extract<Moment, { is: 'thud' }>, t: number): void {
    this.events.add({ kind: 'clods', stroke: m.stroke, at: m.at, t0S: t, lifeS: THUD_LIFE_S, size: Math.max(m.sizeM, 1) / 2, seed: m.seed, a: 0, b: 0, c: m.wet ? -1 : 0 });
  }
}
