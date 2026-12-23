// Tsunami's waves over the map (god-tools.ts, drawn by air-wave.ts and shaders/wave.wgsl).
// Each wave rolls in from the sea for the interval between requests (`WavesRun.every`), then breaks on the coast
// the core found and subsides into the sea. The water that
// runs up the land from there is the flood's, played from the core's course (flood-course.ts). A wave is one `front` event
// (tool-events.ts), which shakes the map as it breaks (jolt.ts). Its time is the scene clock's (scene-clock.ts): a wave
// runs faster at the faster gears.
import type { ToolEvents } from './tool-events';

/** Where a wave comes ashore, by the core's rule (wasm/src/edit/reads.rs `run_up`): the place (`at`, squares), the unit vector from
 * there toward the open liquid (`seaward`, east and south) and the height the core gives the wave (`heightM`, m: no higher
 * than the liquid it rises from holds). How far it does run up the land is the flood's (flood-course.ts). */
export interface RunUp { heightM: number; at: [number, number]; seaward: [number, number] }
/** What the aim is told of a wave before it is pressed (`aim_wave`): its `RunUp` on the ground as it stands, and about how
 * far it may run inland there: of its middle (`inlandM`, m) and where each line across its breadth ends (`inland`,
 * squares). */
export interface WaveAim extends RunUp { inlandM: number; inland: [number, number][] }

/** A wave as the GPU draws it: where it breaks, m from the map's corner; the way it comes from (a unit vector, toward
 * the open low ground; none, [0, 0]: a ring that runs out from there); the brush's radius, m; how far out it starts (of a
 * ring: how far out it breaks), m; its age and the time it rolls in, s. */
export interface Wave { at: [number, number]; from: [number, number]; radiusM: number; startM: number; age: number; travel: number }
/** What the waves show now: the waves under way, the oldest first. */
export interface WaveSpec { waves: Wave[] }

/** A wave to launch: a straight front that rolls in from the sea to break where the core's run-up `run` says it comes
 * ashore, its breadth `radiusM` m; or a ring that runs out from `at` (squares) over `reachM` m, its breadth `radiusM` m.
 * A ring tells where it meets land through `landAt` (a square: whether it is land), if the caller can say; it comes
 * ashore once, at the nearest land, for the whole of its shore within `reachM` (the core's `Source::Ring`). */
export type WaveShape =
  | { kind: 'front'; radiusM: number; run: RunUp }
  | { kind: 'ring'; at: [number, number]; reachM: number; radiusM: number; landAt?: (at: [number, number]) => boolean };
/** Where a wave comes ashore: the place (squares), the breadth of the wave there (m), its height (m: the core's, no
 * higher than the liquid it rises from holds) and when (the scene clock, ms: its launch and its roll-in, not when the
 * page looked). */
export interface Shore { at: [number, number]; radiusM: number; heightM: number; ms: number }

/** A front starts this many radii out at sea. */
export const FRONT_START_RADII = 3;
/** A ring's breadth is this share of the reach it runs out to; it starts at that reach. */
export const RING_SHARE = 0.2;
/** Past the brush's centre a wave stands and subsides for this long, s (wave.wgsl `RUN_S` and `DRAIN_S`). */
export const FRONT_AFTER_S = 3.6;

/** How far from its middle the nearest land lies along `RING_WAYS` ways of the ring `ring`, m (null: none within its
 * reach), by `landAt` a quarter of a square at a time. */
function nearestLand(ring: { at: [number, number]; reachM: number }, squareM: number, landAt: (at: [number, number]) => boolean): number | null {
  const step = 0.25 * squareM;
  let nearest: number | null = null;
  for (let k = 0; k < RING_WAYS; k++) {
    const dx = Math.cos(2 * Math.PI * k / RING_WAYS), dy = Math.sin(2 * Math.PI * k / RING_WAYS);
    for (let d = step; d <= Math.min(ring.reachM, nearest ?? Infinity); d += step) {
      if (landAt([ring.at[0] + dx * d / squareM, ring.at[1] + dy * d / squareM])) { nearest = d; break; }
    }
  }
  return nearest;
}

/** A ring looks for the nearest land along this many ways from its middle (it comes ashore there first). */
const RING_WAYS = 16;
/** A wave launched: when (ms), where it breaks (squares), the way it comes from, the brush's radius (m), its start (m
 * out) and height (m), and where and when it comes ashore. A ring asks the core for its
 * run-up once (`asked`) and comes ashore only after the core answered (`answered`). */
interface Launched {
  t0: number; at: [number, number]; from: [number, number]; radiusM: number; startM: number; heightM: number;
  asked: boolean; answered: boolean;
  ashore: { ms: number; shore: Omit<Shore, 'ms'>; done: boolean }[]; onShore?: (shore: Shore) => void;
}

/** The stroke a wave belongs to and the seed its details are drawn from. */
export interface WaveTag { stroke: number; seed: number }

/**
 * WAVE AT SEA, the one wave of every tool (docs/handover.md 11.3): a tool hands it a wave and gets it called back as it
 * comes ashore; the wave is an event in the list (tool-events.ts), never a reach into the drawing.
 *
 *     const run = new WaveRun(travelS, events);                   // each wave rolls in for `travelS` s
 *     run.launch(tag, now, shape, heightM, squareM, onShore);     // shape: a front (toward a coast) or a ring (from a point)
 *     run.live(now)                                                // the waves due ashore come ashore; whether any is under way
 *
 * `launch` sets a wave going at `now` (scene ms): a straight front from the sea to the coast the core's run-up names, or a ring out
 * from a point, `heightM` m high (no higher than the liquid it rises from holds: the core's `run_up` gives it). `onShore` is
 * called once when it comes ashore (a front: where it breaks; a ring: when it first meets land, where `landAt` says so,
 * else at its end): the caller then begins the flood's course there (flood-course.ts), and the live layer draws the
 * water that runs up the land as the wave subsides (flood-live.ts, shaders/moving_flood.wgsl). A ring asks the core once, at
 * launch, for the height its shore holds (`runUp`, `RunUp.heightM`).
 */
export class WaveRun {
  private launched: Launched[] = [];

  /** `travel`: the time a wave rolls in, s. */
  constructor(private travel: number, private events: ToolEvents) {}

  /** Launch a wave of stroke `tag` at `now` (scene ms): see the class. `squareM`: a square of the map, m. */
  launch(tag: WaveTag, now: number, shape: WaveShape, heightM: number, squareM: number, onShore?: (shore: Shore) => void, runUp?: (answer: (r: RunUp | null) => void) => void): void {
    const at = shape.kind === 'front' ? shape.run.at : shape.at;
    const l: Launched = { t0: now, at, from: [0, 0], radiusM: shape.radiusM, startM: 0, heightM, asked: false, answered: false, ashore: [], onShore };
    if (shape.kind === 'front') {
      l.from = shape.run.seaward;
      l.heightM = shape.run.heightM;
      l.startM = FRONT_START_RADII * shape.radiusM;
      l.ashore.push({ ms: now + this.travel * 1000, shore: { at, radiusM: shape.radiusM, heightM }, done: false });
    } else {
      l.startM = shape.reachM;
      const near = shape.landAt ? nearestLand(shape, squareM, shape.landAt) : shape.reachM;
      if (near !== null) l.ashore.push({ ms: now + this.travel * 1000 * near / shape.reachM, shore: { at: shape.at, radiusM: shape.reachM, heightM }, done: false });
      if (runUp) {
        l.asked = true;
        runUp(r => { l.answered = true; if (r) l.heightM = r.heightM; });
      }
    }
    this.launched.push(l);
    this.events.add({ kind: 'front', stroke: tag.stroke, at, t0S: now / 1000, lifeS: this.travel + FRONT_AFTER_S, size: l.radiusM, seed: tag.seed, a: l.from[0], b: l.from[1] });
  }

  /** Whether a wave has yet to come ashore (its `onShore` is still to be called). */
  comingAshore(): boolean { return this.launched.some(l => l.ashore.some(a => !a.done) || (l.asked && !l.answered)); }

  /** When the next wave to come ashore does (ms; Infinity: none is to come). */
  nextAshore(): number { return Math.min(...this.launched.flatMap(l => l.ashore.filter(a => !a.done).map(a => a.ms))); }

  /** Whether a wave is still under way at `now` (scene ms). Each wave due ashore by then comes ashore first, however late the
   * page asks (a slow frame never drops one); a wave waits for the core's answer before it is let go. */
  live(now: number): boolean {
    for (const l of this.launched) {
      for (const a of l.ashore) if (!a.done && now >= a.ms && (l.answered || !l.asked)) { a.done = true; l.onShore?.({ ...a.shore, heightM: l.heightM, ms: a.ms }); }
    }
    this.launched = this.launched.filter(l => (now - l.t0) / 1000 < this.travel + FRONT_AFTER_S || (l.asked && !l.answered));
    return this.launched.length > 0;
  }
}
