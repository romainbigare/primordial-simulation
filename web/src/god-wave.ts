// Tsunami's waves over the map while its stroke is held (god-tools.ts, drawn by brush-wave.ts and shaders/wave.wgsl):
// each wave is launched out at sea as one paint lands the one before it, rolls in for the time between two paints
// (`GodTool.every`), so it breaks on the coast the core says it comes ashore at, runs up past it as far as the core's
// run-up goes and drains away. The map shakes as each one breaks.

/** How far a wave runs up the land, by the core's rule (wasm/src/edit.rs `run_up`, the surge it lays, `Act::Surge`):
 * where it comes ashore (`at`, squares) and the unit vector from there toward the open liquid (`seaward`, east and
 * south); the terrain's samples a row and a square's side (`across`, `per`), and of each sample the surge reaches or
 * comes beside (`k`, by the samples' order) the level its surface stands at over 0 m (`level`, m) and how far that
 * stands over the sample's ground (`over`, m: over none, it does not flood it; its edge lies where the level meets the
 * ground); and the height the core gives the wave (`heightM`, m: no higher than the liquid it rises from holds). */
export interface RunUp { heightM: number; at: [number, number]; seaward: [number, number]; across: number; per: number; k: Uint32Array; level: Float32Array; over: Float32Array }

/** A wave as the GPU draws it: where it breaks, m from the map's corner; the way it comes from (a unit vector, toward
 * the open low ground; none, [0, 0]: a ring that runs out from there); the brush's radius, m; how far out it starts (of a
 * ring: how far out it breaks), m; its age and the time it rolls in, s; its height, m; how far past where it breaks it
 * runs inland along its way, m, and the run-ups it stands at (both the core's: `RunUp`; 0 and none till it answers). */
export interface Wave { at: [number, number]; from: [number, number]; radiusM: number; startM: number; age: number; travel: number; heightM: number; inlandM: number; reach: RunUp[] }
/** What the waves show now: the waves under way, the oldest first. */
export interface WaveSpec { waves: Wave[] }

/** A wave to launch: a straight front that rolls in from the sea to break where the core's run-up `run` says it comes
 * ashore, its breadth `radiusM` m; or a ring that runs out from `at` (squares) over `reachM` m, its breadth `radiusM` m.
 * A ring tells where it meets land through `landAt` (a square: whether it is land), if the caller can say; it comes
 * ashore once, at the nearest land, for the whole of its shore within `reachM` (the core's `Source::Ring`). */
export type WaveShape =
  | { kind: 'front'; radiusM: number; run: RunUp }
  | { kind: 'ring'; at: [number, number]; reachM: number; radiusM: number; landAt?: (at: [number, number]) => boolean };
/** Where a wave comes ashore: the place (squares), the breadth of the wave there (m) and its height (m: the core's, no
 * higher than the liquid it rises from holds). */
export interface Shore { at: [number, number]; radiusM: number; heightM: number }

/** A front starts this many radii out at sea. */
const START_RADII = 3;
/** Past the brush's centre a wave runs up, slows and drains away for this long, s (wave.wgsl `RUN_S` and `DRAIN_S`). */
const AFTER_S = 4.5;
/** The map shakes as a wave breaks: by this many css pixels at most for a brush of `SHAKE_RADIUS_M` (more for a wider
 * one, up to twice), dying away over `SHAKE_S`, at `SHAKE_HZ`. A phone also rumbles for `RUMBLE_MS`. */
const SHAKE_PX = 9, SHAKE_RADIUS_M = 1000, SHAKE_S = 0.6, SHAKE_HZ = 17, RUMBLE_MS = 220;

/** The farthest inland the run-up `r` floods (a sample it stands over) along the way of wave `l` past where it breaks, m
 * (wave.wgsl `place`: a front's way is back from `from`; a ring's out past the reach it breaks at), on a map of squares
 * `squareM` m. */
function inland(l: Launched, r: RunUp, squareM: number): number {
  const side = squareM / r.per, [cx, cy] = [l.at[0] * squareM, l.at[1] * squareM];
  let most = 0;
  for (let i = 0; i < r.k.length; i++) {
    if (r.over[i] <= 0) continue;
    const dx = ((r.k[i] % r.across) + 0.5) * side - cx, dy = (Math.floor(r.k[i] / r.across) + 0.5) * side - cy;
    const ring = l.from[0] === 0 && l.from[1] === 0;
    most = Math.max(most, ring ? Math.hypot(dx, dy) - l.startM : -(dx * l.from[0] + dy * l.from[1]));
  }
  return most;
}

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
 * out) and height (m), whether its break has rumbled, and where and when it comes ashore. A ring asks the core for its
 * run-up once (`asked`) and comes ashore only after the core answered (`answered`). */
interface Launched {
  t0: number; at: [number, number]; from: [number, number]; radiusM: number; startM: number; heightM: number; rumbled: boolean;
  asked: boolean; answered: boolean;
  /** The core's run-up at each place it comes ashore, as answered, and the farthest the flood they hold lies inland
   * along its way, m (`inland`). */
  reach: RunUp[]; inlandM: number;
  ashore: { ms: number; shore: Shore; done: boolean }[]; onShore?: (shore: Shore) => void;
}

/**
 * WAVE AT SEA, the one wave of every tool (docs/handover.md 11.3): a tool hands it a wave and gets it played over the sea
 * and called back as it comes ashore; it never reaches into the drawing (brush-wave.ts, shaders/wave.wgsl).
 *
 *     const run = new WaveRun(travelS);                           // each wave rolls in for `travelS` s
 *     run.launch(now, shape, heightM, squareM, onShore);          // shape: a front (toward a coast) or a ring (from a point)
 *     run.spec(now, squareM)                                       // what to draw now (null: nothing), once a frame
 *     run.shake(now)                                               // how far the map stands shaken now, css px
 *
 * `launch` sets a wave going at `now` (ms): a straight front from the sea to the coast the core's run-up names, or a ring out from a point, `heightM` m high (a
 * higher wave comes ashore with a taller wall and runs farther inland: exactly as far as the core's run-up floods). `onShore` is called once when it comes ashore (a front: where it breaks; a ring: when it first meets land,
 * where `landAt` says so, else at its end): the caller then asks the core for `Act::Surge` there (of a ring, one for
 * its whole shore), and the flood look (lib/flood.wgsl) takes the water over as the wave subsides. `runUp` asks the
 * core, at launch, how far the surge will run up the land (`RunUp`, once for a ring: all its shore): the wave runs
 * inland exactly as far at the height the core gives it, and its water stands at the core's level over the ground, so
 * the water drawn ends where the flood does (handover.md 11.3).
 */
export class WaveRun {
  private launched: Launched[] = [];

  /** `travel`: the time a wave rolls in, s. */
  constructor(private travel: number) {}

  /** Launch a wave at `now` (ms): see the class. `squareM`: a square of the map, m. */
  launch(now: number, shape: WaveShape, heightM: number, squareM: number, onShore?: (shore: Shore) => void, runUp?: (answer: (r: RunUp | null) => void) => void): void {
    const at = shape.kind === 'front' ? shape.run.at : shape.at;
    const l: Launched = { t0: now, at, from: [0, 0], radiusM: shape.radiusM, startM: 0, heightM, rumbled: false, asked: false, answered: false, ashore: [], onShore, reach: [], inlandM: 0 };
    if (shape.kind === 'front') {
      l.from = shape.run.seaward;
      l.heightM = shape.run.heightM;
      l.startM = START_RADII * shape.radiusM;
      l.reach = [shape.run];
      l.inlandM = inland(l, shape.run, squareM);
      l.ashore.push({ ms: now + this.travel * 1000, shore: { at, radiusM: shape.radiusM, heightM }, done: false });
    } else {
      l.startM = shape.reachM;
      const near = shape.landAt ? nearestLand(shape, squareM, shape.landAt) : shape.reachM;
      if (near !== null) l.ashore.push({ ms: now + this.travel * 1000 * near / shape.reachM, shore: { at: shape.at, radiusM: shape.reachM, heightM }, done: false });
      if (runUp) {
        l.asked = true;
        runUp(r => { l.answered = true; if (r) { l.heightM = r.heightM; l.reach = [r]; l.inlandM = inland(l, r, squareM); } });
      }
    }
    this.launched.push(l);
  }

  /** Whether a wave is still under way at `now` (ms). */
  live(now: number): boolean {
    this.launched = this.launched.filter(l => (now - l.t0) / 1000 < this.travel + AFTER_S);
    return this.launched.length > 0;
  }

  /** The waves at `now` (ms) on a map of squares `squareM` m (null: none under way); a wave that broke since the last
   * call rumbles a phone. */
  spec(now: number, squareM: number): WaveSpec | null {
    if (!this.live(now)) return null;
    for (const l of this.launched) {
      if (!l.rumbled && (now - l.t0) / 1000 >= this.travel) { l.rumbled = true; navigator.vibrate?.(RUMBLE_MS); }
      for (const a of l.ashore) if (!a.done && now >= a.ms && (l.answered || !l.asked)) { a.done = true; l.onShore?.({ ...a.shore, heightM: l.heightM }); }
    }
    return {
      waves: this.launched.map(l => ({ at: [l.at[0] * squareM, l.at[1] * squareM], from: l.from, radiusM: l.radiusM, startM: l.startM, age: (now - l.t0) / 1000, travel: this.travel, heightM: l.heightM, inlandM: l.inlandM, reach: l.reach })),
    };
  }

  /** How far the map stands shaken at `now` (ms), css px east and south. */
  shake(now: number): [number, number] {
    let x = 0, y = 0;
    for (const l of this.launched) {
      const since = (now - l.t0) / 1000 - this.travel;
      if (since < 0) continue;
      const a = SHAKE_PX * Math.min(Math.max(l.radiusM / SHAKE_RADIUS_M, 0.5), 2) * Math.exp(-since / SHAKE_S), p = 2 * Math.PI * SHAKE_HZ * since;
      x += a * Math.sin(p); y += a * 0.7 * Math.sin(1.37 * p + 1.1);
    }
    return [x, y];
  }
}
