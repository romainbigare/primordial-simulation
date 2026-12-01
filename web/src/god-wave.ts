// Tsunami's waves over the map while its stroke is held (god-tools.ts, drawn by brush-wave.ts and shaders/wave.wgsl):
// each wave is launched far out on the side of the open low ground as one paint lands the one before it, rolls in for
// the time between two paints (`GodTool.every`), so it breaks over the brush as the core lays its liquid there, runs
// up past it and drains away. The map shakes as each one breaks.

/** How far a wave runs up the land, by the core's rule (wasm/src/edit.rs `run_up`, the surge it lays, `Act::Surge`):
 * the terrain's samples a row and a square's side (`across`, `per`), and of each sample the surge reaches or comes
 * beside (`k`, by the samples' order) the level its surface stands at over 0 m (`level`, m) and how far that stands
 * over the sample's ground (`over`, m: over none, it does not flood it; its edge lies where the level meets the ground). */
export interface RunUp { across: number; per: number; k: Uint32Array; level: Float32Array; over: Float32Array }

/** A wave as the GPU draws it: where it breaks, m from the map's corner; the way it comes from (a unit vector, toward
 * the open low ground; none, [0, 0]: a ring that runs out from there); the brush's radius, m; how far out it starts (of a
 * ring: how far out it breaks), m; its age and the time it rolls in, s; its height, m; how far past where it breaks it
 * runs inland along its way, m, and the run-ups it stands at (both the core's: `RunUp`; 0 and none till it answers). */
export interface Wave { at: [number, number]; from: [number, number]; radiusM: number; startM: number; age: number; travel: number; heightM: number; inlandM: number; reach: RunUp[] }
/** What the waves show now: the waves under way, the oldest first. */
export interface WaveSpec { waves: Wave[] }

/** A wave to launch: a straight front that rolls in toward `at` (squares) from the open low ground `low` (squares east and
 * south of `at`; null: none) over a map of `map` squares, its breadth `radiusM` m; or a ring that runs out from `at` over
 * `reachM` m, its breadth `radiusM` m. A ring tells where it meets land through `landAt` (a square: whether it is land), if
 * the caller can say. */
export type WaveShape =
  | { kind: 'front'; at: [number, number]; radiusM: number; low: [number, number] | null; map: [number, number] }
  | { kind: 'ring'; at: [number, number]; reachM: number; radiusM: number; landAt?: (at: [number, number]) => boolean };
/** Where a wave comes ashore: the place (squares), the breadth of the wave there (m) and its height (m). */
export interface Shore { at: [number, number]; radiusM: number; heightM: number }

/** A wave starts this many radii out at least, and at most (the open low ground farther away than that is not waited
 * for), and this many radii past the shore where the shore is nearer. */
const START_LEAST = 3, START_MOST = 6, PAST_SHORE = 1;
/** Past the brush's centre a wave runs up, slows and drains away for this long, s (wave.wgsl `RUN_S` and `DRAIN_S`). */
const AFTER_S = 4.5;
/** The open low ground counts as the way a wave comes from where it lies at least this many radii away; where it is
 * nearer (the brush stands on it or at its edge), a wave comes from outside the map's middle, the way to its edge. */
const LOW_LEAST = 0.5;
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

/** A ring looks for land along this many ways from its middle, each a shore of its own. */
const RING_WAYS = 16;
/** A wave launched: when (ms), where it breaks (squares), the way it comes from, the brush's radius (m), its start (m
 * out) and height (m), whether its break has rumbled, and where and when it comes ashore. */
interface Launched {
  t0: number; at: [number, number]; from: [number, number]; radiusM: number; startM: number; heightM: number; rumbled: boolean;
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
 * `launch` sets a wave going at `now` (ms): a straight front toward `at`, or a ring out from it, `heightM` m high (a
 * higher wave comes ashore with a taller wall and runs farther inland: exactly as far as the core's run-up floods). `onShore` is called once for each place it comes ashore (a front: where it breaks; a ring: each way
 * it meets land, where `landAt` says so, else once at its end): the caller then asks the core for `Act::Surge` there,
 * and the flood look (lib/flood.wgsl) takes the water over as the wave subsides. `runUp` asks the core, at launch, how
 * far the surge of each of those places will run up the land (`RunUp`): the wave runs inland exactly as far, and its
 * water stands at the core's level over the ground, so the water drawn ends where the flood does (handover.md 11.3).
 */
export class WaveRun {
  private launched: Launched[] = [];

  /** `travel`: the time a wave rolls in, s. */
  constructor(private travel: number) {}

  /** Launch a wave at `now` (ms): see the class. `squareM`: a square of the map, m. */
  launch(now: number, shape: WaveShape, heightM: number, squareM: number, onShore?: (shore: Shore) => void, runUp?: (shore: Shore, answer: (r: RunUp) => void) => void): void {
    const l: Launched = { t0: now, at: shape.at, from: [0, 0], radiusM: shape.radiusM, startM: 0, heightM, rumbled: false, ashore: [], onShore, reach: [], inlandM: 0 };
    if (shape.kind === 'front') {
      const lowM = shape.low ? Math.hypot(shape.low[0], shape.low[1]) * squareM : 0;
      if (shape.low && lowM >= LOW_LEAST * shape.radiusM) l.from = [shape.low[0] * squareM / lowM, shape.low[1] * squareM / lowM];
      else {
        const out = [shape.at[0] - shape.map[0] / 2, shape.at[1] - shape.map[1] / 2], d = Math.hypot(out[0], out[1]);
        l.from = d > 0 ? [out[0] / d, out[1] / d] : [-1, 0];
      }
      l.startM = Math.min(Math.max(lowM + PAST_SHORE * shape.radiusM, START_LEAST * shape.radiusM), START_MOST * shape.radiusM);
      l.ashore.push({ ms: now + this.travel * 1000, shore: { at: shape.at, radiusM: shape.radiusM, heightM }, done: false });
    } else {
      l.startM = shape.reachM;
      const step = 0.25 * squareM;
      for (let k = 0; k < RING_WAYS; k++) {
        const dx = Math.cos(2 * Math.PI * k / RING_WAYS), dy = Math.sin(2 * Math.PI * k / RING_WAYS);
        for (let d = step; shape.landAt && d <= shape.reachM; d += step) {
          const at: [number, number] = [shape.at[0] + dx * d / squareM, shape.at[1] + dy * d / squareM];
          if (shape.landAt(at)) { l.ashore.push({ ms: now + this.travel * 1000 * d / shape.reachM, shore: { at, radiusM: shape.radiusM, heightM }, done: false }); break; }
        }
      }
      if (!shape.landAt) l.ashore.push({ ms: now + this.travel * 1000, shore: { at: shape.at, radiusM: shape.radiusM, heightM }, done: false });
    }
    for (const a of l.ashore) runUp?.(a.shore, r => { l.reach = [...l.reach, r]; l.inlandM = Math.max(l.inlandM, inland(l, r, squareM)); });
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
      for (const a of l.ashore) if (!a.done && now >= a.ms) { a.done = true; l.onShore?.(a.shore); }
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
