// The two small tools of god mode, Stomp and Flick (god-tools.ts, god-run.ts `blowRun`): a giant's boot comes down where the player
// taps, a giant's fingertip sweeps where the player's finger goes, while it goes there (sweep.ts). This holds each blow's own moment and writes it as events
// (tool-events.ts): a `boot` that falls fast, presses and lifts; a `gust` along each leg of the fingertip's way (the finger itself
// is never drawn); `clods` of soil thrown up that rain down. A blow names its mark (`BlowPorts.name`), and asks the page's census who stands under its shape
// at the moment of contact (`BlowPorts.reach`), takes those members as dead from then, makes the others run, lays their bodies (crushed under a boot; thrown, each along its own
// arc to a place in a fan, by a flick), and asks the core to lay the print or the scrape and kill the takers (`BlowAsk`). Every
// draw is from the stroke's seed (seed.ts), so the same stroke looks the same. What is in the air lands through `Airborne`, as the
// meteors of the shower do, and the stroke settles once all has.
import { Airborne } from './airborne';
import type { BlowBody, BlowHooks, MarkAsk, Shape, Victim } from './blow-types';
import { seedOf, unit } from './seed';
import type { Point } from './stroke';
import { Sweep } from './sweep';
import type { ToolEvents } from './tool-events';

/** The poses the boot is baked in (web/textures/boot.json, written by web/textures/bake/boot.py, injected by build.mjs): the way
 * the toe points as a compass heading (degrees clockwise from north) and where the pose lies in the atlas. */
declare const BOOT: { mpp: number; solemetres: number; poses: { yaw: number; box: number[]; anchor: number[] }[] };

/** The sole of a boot is this share as wide as it is long (a hiking boot: 11 m by 30 m). */
export const SOLE_WIDTH_SHARE = 11 / 30;
/** A boot falls for this long, s (a fast slam), presses the ground, and lifts away over the last. */
export const BOOT_FALL_S = 0.32, BOOT_REST_S = 0.22, BOOT_LIFT_S = 0.9;
/** The members within this many sole lengths of a boot's middle run from it from the moment it comes into the sky. */
const FLEE_SOLES = 2.5;
/** A boot presses the ground this share of its length deep (the core clamps it to what the ground can hold). */
const PRINT_DEPTH_SHARE = 0.012;
/** Soil thrown up shows for this long, s, and a little longer for a larger blow, by this many s for each m of the shape's length. */
const CLODS_BASE_S = 2.5, CLODS_PER_M_S = 0.04;
/** A body that lands raises a small puff of dust and soil, drawn for this long, s. */
const THUD_LIFE_S = 2.2;
/** The stream of a boot's draw: the way the toe points. */
const BOOT_YAW_STREAM = 0x5b01;

/** The turn of the boot stroke seed `seed` brings (radians clockwise from east, the sole's long axis toward the toe): the boot is always seen from
 * the side, its toe east (0) or west (pi), the seed picking which. The aim shows it before the stroke begins. */
export function bootTurn(seed: number): number { return unit(seed, BOOT_YAW_STREAM) < 0.5 ? 0 : Math.PI; }

/** What is in the air: a boot that comes down to press, a body that lands. */
type Moment =
  | { is: 'press'; stroke: number; seed: number; at: Point; sizeM: number; mark: MarkAsk; victims: Victim[] }
  | { is: 'thud'; stroke: number; seed: number; at: Point; sizeM: number; wet: boolean };

export class Blow {
  private air = new Airborne<Moment>();
  /** The fingertips that sweep, by stroke, and the page's time as last told, s. */
  private sweeps = new Map<number, Sweep>();
  private nowS = 0;

  constructor(private hooks: BlowHooks, private events: ToolEvents) {}

  /** Whether a boot or a body is in the air. */
  inAir(): boolean { return this.air.inAir(); }

  /** How many boots have yet to meet the ground. */
  falling(): number { return this.air.count(m => m.is === 'press'); }

  /** Nothing of the blow stays (a new world, an undo): its events are cleared by their owner. */
  clear(): void { this.air.clear(); this.sweeps.clear(); }

  /** A moment of the blow at `nowS` (s): what is due lands. */
  tick(nowS: number): void { this.nowS = nowS; this.air.tick(nowS, (m, t) => (m.is === 'press' ? this.press(m, t) : this.landed(m, t))); }

  /** The page's time is `ms` at least (a point of the hand may be older than the last frame). */
  private now(ms: number): void { this.nowS = Math.max(this.nowS, ms / 1000); }

  /** A fingertip comes down at `at` (squares) at `ms`: the sweep of stroke `stroke` begins. */
  touch(stroke: number, seed: number, at: Point, ms: number): void {
    this.now(ms);
    const sq = this.hooks.squareM(), thud = (b: BlowBody, atS: number) => this.air.launch({ is: 'thud', stroke, seed: b.seed, at: [b.x / sq, b.y / sq], sizeM: b.len, wet: b.sinks }, atS);
    this.sweeps.set(stroke, new Sweep(stroke, seed, at, ms, this.hooks, this.events, thud, () => this.nowS));
  }

  /** The fingertip of stroke `stroke` is at `at` (squares) at `ms`, a px of the screen being `mPerPx` m. */
  drag(stroke: number, at: Point, ms: number, mPerPx: number): void {
    this.now(ms);
    this.sweeps.get(stroke)?.move(at, ms, mPerPx);
  }

  /** A frame of the page at `ms` while the fingertip of stroke `stroke` is down. */
  hold(stroke: number, ms: number): void {
    this.now(ms);
    this.sweeps.get(stroke)?.frame();
  }

  /** The fingertip of stroke `stroke` lifts. False: it never moved, and did nothing. */
  lift(stroke: number): boolean {
    const sweep = this.sweeps.get(stroke);
    this.sweeps.delete(stroke);
    return sweep?.lift() ?? false;
  }

  /** A boot of sole `sizeM` m long comes down at `at` (squares) from `nowS` (s), the turn of stroke seed `seed`: the members near
   * run from it at once. */
  stomp(stroke: number, seed: number, nowS: number, at: Point, sizeM: number): void {
    const turn = bootTurn(seed), sq = this.hooks.squareM();
    const lifeS = BOOT_FALL_S + BOOT_REST_S + BOOT_LIFT_S;
    this.events.add({ kind: 'boot', stroke, at, t0S: nowS, lifeS, size: sizeM, seed, a: turn, b: 0, c: BOOT_FALL_S });
    const lengthM = sizeM, widthM = SOLE_WIDTH_SHARE * sizeM, contactS = nowS + BOOT_FALL_S, half = (lengthM - widthM) / 2;
    const mid: Point = [at[0] * sq, at[1] * sq], shape: Shape = { path: [-half, half].map((d): Point => [mid[0] + d * Math.cos(turn), mid[1] + d * Math.sin(turn)]), widthM };
    const mark: MarkAsk = { kind: 'stomp', path: shape.path.map((p): Point => [p[0] / sq, p[1] / sq]), widthM, depthM: PRINT_DEPTH_SHARE * lengthM, seed }, ports = this.hooks.ports();
    ports.name(stroke, mark, contactS);
    // (Who will stand under the sole at its contact is dead from then; the others near run from it at once.)
    const victims = ports.reach(shape, contactS);
    ports.slay(victims, contactS, stroke);
    ports.flee(mid, FLEE_SOLES * sizeM, nowS, victims);
    this.air.launch({ is: 'press', stroke, seed, at, sizeM, mark, victims }, contactS);
  }

  /** The boot meets the ground at `t`: those it stands on are crushed, the core lays the print, soil rains. */
  private press(m: Extract<Moment, { is: 'press' }>, t: number): void {
    const ports = this.hooks.ports(), victims = m.victims;
    ports.lay(victims.map((v, i) => this.crushed(v, m.stroke, seedOf(m.seed, i))));
    this.hooks.strike(m.stroke, { ...m.mark, victims: victims.map(v => ({ at: [v.sx + 0.5, v.sy + 0.5] as Point, group: v.group, members: 1, lies: null })), to: null });
    this.events.add({ kind: 'clods', stroke: m.stroke, at: m.at, t0S: t, lifeS: CLODS_BASE_S + CLODS_PER_M_S * m.sizeM, size: m.mark.widthM / 2, seed: m.seed, a: bootTurn(m.seed), b: m.sizeM / 2, c: 0 });
  }

  /** A body crushed where it stood. */
  private crushed(v: Victim, stroke: number, seed: number): BlowBody {
    return { cell: v.cell, group: v.group, root: v.root, x: v.x, y: v.y, ent: v.ent, len: v.len, angle: v.heading, cause: 'crushed', sinks: false, leaf: [0, 0, 0], stroke, seed, flight: null, look: 'animal' };
  }

  /** A body lands at `t`: a puff of dust and soil where it fell. */
  private landed(m: Extract<Moment, { is: 'thud' }>, t: number): void {
    this.events.add({ kind: 'clods', stroke: m.stroke, at: m.at, t0S: t, lifeS: THUD_LIFE_S, size: Math.max(m.sizeM, 1) / 2, seed: m.seed, a: 0, b: 0, c: m.wet ? -1 : 0 });
  }
}
