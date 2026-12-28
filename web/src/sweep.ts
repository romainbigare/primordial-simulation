// One stroke of Flick (blow.ts): a giant's fingertip that sweeps the ground where the player's finger goes, while it goes there.
// The finger's way comes in short legs (finger.ts), and each leg acts at once: the animals it meets are thrown its way, as far
// as the finger is fast, the trees on it as soon as the card has said which they are; a `gust` throws soil, dust and leaves along
// it; and the stroke's one mark grows by it (`BlowPorts.name`), so the ground is scraped along the whole path. When the finger
// lifts, the core is asked once for all of it: the whole path, who died and where each lies, and where the torn plants land.
import { pathBox } from './path';
import type { BlowBody, BlowHooks, MarkAsk, Shape, TreeStand, Victim } from './blow-types';
import { flightOf, landingOf, lightnessOf, REACH_SHARE, TURNS_ANIMAL, TURNS_TREE } from './blow-flight';
import { Finger, throwOf, type Leg } from './finger';
import { SURFACE_M } from './layout';
import { seedOf, unit } from './seed';
import type { Point } from './stroke';
import type { ToolEvents } from './tool-events';

/** A fingertip is this wide, m, and scrapes the ground this deep, m. */
export const FINGER_M = 7;
const SCRAPE_DEPTH_M = 0.4;
/** A longer leg than this, m, acts as its two halves (the trees on so much are one question to the card, trees-query.ts). */
const LEG_MOST_M = 150;
/** The soil a leg throws and the dust it raises show for this long, s; a leg of this length, m, or longer throws all a gust holds. */
const GUST_LIFE_S = 3.2, GUST_FULL_M = 12;
/** While the fingertip moves it is heard and felt anew each time this long, s, has passed, and the animals within this many m of it run from it. */
const SWISH_S = 0.35, SWISH_LIFE_S = 1.4, FLEE_FINGER_M = 40;
/** At most this many of the largest bodies of a leg raise dust where they land, and none of one smaller than this, m. */
const THUDS_MOST = 4, THUD_LEAST_M = 0.6;
/** The stream of what each thing thrown draws. */
const VICTIM_STREAM = 0x5b02;

export class Sweep {
  private finger: Finger;
  /** The places its legs joined so far, m, and the last of them. */
  private path: Point[] = [];
  private last: Leg | null = null;
  /** Who it threw, each with where it lies, m, how many things it threw, and the trees among them by their draw. */
  private dead: { victim: Victim; lies: Point }[] = [];
  private thrown = 0;
  private readonly trees = new Set<number>();
  private swishedS = -Infinity;

  /** The fingertip of stroke `stroke` comes down at `at` (squares) at `ms`; `thud`: a body will land; `nowS`: the page's time. */
  constructor(private stroke: number, private seed: number, at: Point, ms: number, private hooks: BlowHooks, private events: ToolEvents, private thud: (b: BlowBody, atS: number) => void, private nowS: () => number) {
    this.finger = new Finger(this.metres(at), ms);
  }

  /** The finger is at `at` (squares) at `ms`, a px of the screen being `mPerPx` m. */
  move(at: Point, ms: number, mPerPx: number): void { this.act(this.finger.move(this.metres(at), ms, mPerPx)); }

  /** A frame of the page while the finger is down. */
  frame(): void { this.act(this.finger.frame()); }

  /** The finger is lifted: the core is asked for all the stroke did. False: the finger never moved, and nothing was done. */
  lift(): boolean {
    this.act(this.finger.lift());
    if (!this.last) return false;
    const sq = this.hooks.squareM(), { to, way, speed } = this.last, far = throwOf(speed) * (REACH_SHARE[0] + REACH_SHARE[1]) / 2;
    const victims = this.dead.map(({ victim: v, lies }) => ({ at: [v.sx + 0.5, v.sy + 0.5] as Point, group: v.group, members: 1, lies: [lies[0] / sq, lies[1] / sq] as Point }));
    // (The tall plants it tore up are carried to where the last leg throws; the core lays a heap there only where it killed some.)
    this.hooks.strike(this.stroke, { ...this.mark(), victims, to: [(to[0] + way[0] * far) / sq, (to[1] + way[1] * far) / sq] });
    return true;
  }

  private metres(at: Point): Point { const sq = this.hooks.squareM(); return [at[0] * sq, at[1] * sq]; }

  /** The stroke's mark: the whole path so far. */
  private mark(): MarkAsk {
    const sq = this.hooks.squareM();
    return { kind: 'flick', path: this.path.map(p => [p[0] / sq, p[1] / sq]), widthM: FINGER_M, depthM: SCRAPE_DEPTH_M, seed: this.seed };
  }

  /** The leg `leg` of the finger's way (null: none yet) acts, now. */
  private act(leg: Leg | null): void {
    if (!leg) return;
    const lengthM = Math.hypot(leg.to[0] - leg.from[0], leg.to[1] - leg.from[1]);
    if (lengthM > LEG_MOST_M) {
      const mid: Point = [(leg.from[0] + leg.to[0]) / 2, (leg.from[1] + leg.to[1]) / 2], t = (leg.t0 + leg.t1) / 2;
      this.act({ ...leg, to: mid, t1: t });
      this.act({ ...leg, from: mid, t0: t });
      return;
    }
    const ports = this.hooks.ports(), shape: Shape = { path: [leg.from, leg.to], widthM: FINGER_M }, t = this.nowS(), throwM = throwOf(leg.speed);
    if (!this.last) this.path.push(leg.from);
    this.path.push(leg.to);
    this.last = leg;
    // (The trees are asked for of the map as it shows now, before the mark is on it.)
    const trees = ports.trees(shape), victims = ports.reach(shape, t);
    ports.name(this.stroke, this.mark(), t);
    ports.slay(victims, t, this.stroke);
    this.throwAnimals(leg, victims, t);
    const at: Point = [leg.from[0] / this.hooks.squareM(), leg.from[1] / this.hooks.squareM()];
    this.events.add({
      kind: 'gust', stroke: this.stroke, at, t0S: leg.t0 / 1000, lifeS: GUST_LIFE_S, size: FINGER_M, seed: seedOf(this.seed, this.path.length),
      a: Math.atan2(leg.way[1], leg.way[0]), b: lengthM, c: throwM, runS: (leg.t1 - leg.t0) / 1000, share: Math.min(lengthM / GUST_FULL_M, 1),
    });
    this.swish(shape, throwM, t, victims);
    void trees.then(stands => this.throwTrees(leg, stands));
  }

  /** The fingertip is heard and felt, and the animals about it run, but the `spared` (those it threw): at its first leg, and again as it goes on. */
  private swish(shape: Shape, throwM: number, t: number, spared: Victim[]): void {
    if (t - this.swishedS < SWISH_S) return;
    this.swishedS = t;
    const sq = this.hooks.squareM(), [west, north, east, south] = pathBox(shape.path, 0), at: Point = [(west + east) / 2, (north + south) / 2];
    this.events.add({ kind: 'swish', stroke: this.stroke, at: [at[0] / sq, at[1] / sq], t0S: t, lifeS: SWISH_LIFE_S, size: FINGER_M, seed: seedOf(this.seed, this.path.length), a: 0, b: 0, c: throwM });
    this.hooks.ports().flee(at, Math.hypot(east - west, south - north) / 2 + FLEE_FINGER_M, t, spared);
  }

  /** The animals `victims` of leg `leg` are thrown at `t`. */
  private throwAnimals(leg: Leg, victims: Victim[], t: number): void {
    this.lay(victims.map((v): BlowBody => {
      const f = this.flight(leg, [v.x, v.y], v.len, t, TURNS_ANIMAL);
      this.dead.push({ victim: v, lies: [f.x, f.y] });
      return { ...f, cell: v.cell, group: v.group, root: v.root, ent: v.ent, look: 'animal', leaf: [0, 0, 0] };
    }));
  }

  /** The trees `stands` of leg `leg` are thrown, once the card has said which they are. (Only the plants that stand tall fly whole; the lower ones are torn up with the ground, in the soil and leaves it throws, and the core's scrape takes them. A tree the leg before took is thrown already.) */
  private throwTrees(leg: Leg, stands: TreeStand[]): void {
    const tall = stands.filter(tr => tr.heightM > SURFACE_M && !this.trees.has(tr.seed)), t = this.nowS();
    this.lay(tall.map((tr): BlowBody => {
      this.trees.add(tr.seed);
      return { ...this.flight(leg, [tr.x, tr.y], tr.heightM, t, TURNS_TREE), seed: tr.seed, cell: -1, group: -1, root: -1, ent: tr.sprite, look: 'tree', leaf: tr.leaf };
    }));
  }

  /** The next thing thrown, by leg `leg` from (`from`) m at `t`, `len` m long: where it lies, and its way there, a fan along the leg's, wherever that is (in water it splashes). */
  private flight(leg: Leg, from: Point, len: number, t: number, turns: number): Omit<BlowBody, 'cell' | 'group' | 'root' | 'ent' | 'look' | 'leaf'> {
    const sq = this.hooks.squareM(), draw = seedOf(this.seed, VICTIM_STREAM, this.thrown++);
    const [x, y] = landingOf(from, leg.way, throwOf(leg.speed), unit(draw, 1), unit(draw, 2), lightnessOf(len));
    return { x, y, len, angle: 2 * Math.PI * unit(draw, 3), cause: 'broken', sinks: !this.hooks.landAt([x / sq, y / sq]), stroke: this.stroke, seed: draw, flight: flightOf(from, [x, y], t, turns) };
  }

  /** The bodies are laid, and the largest raise dust where they come down (one that falls in water makes a splash, whatever its size). */
  private lay(bodies: BlowBody[]): void {
    if (!bodies.length) return;
    this.hooks.ports().lay(bodies);
    const falls = bodies.filter(b => b.sinks || b.len >= THUD_LEAST_M).sort((a, b) => b.len - a.len).slice(0, THUDS_MOST);
    for (const b of falls) this.thud(b, b.flight!.t0 + b.flight!.seconds);
  }
}
