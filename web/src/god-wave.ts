// Tsunami's waves over the map while its stroke is held (god-tools.ts, drawn by brush-wave.ts and shaders/wave.wgsl):
// each wave is launched far out on the side of the open low ground as one paint lands the one before it, rolls in for
// the time between two paints (`GodTool.every`), so it breaks over the brush as the core lays its liquid there, runs
// up past it and drains away. The map shakes as each one breaks.

/** A wave as the GPU draws it: where it breaks, m from the map's corner; the way it comes from (a unit vector, toward
 * the open low ground); the brush's radius, m; how far out it starts, m; its age and the time it rolls in, s. */
export interface Wave { at: [number, number]; from: [number, number]; radiusM: number; startM: number; age: number; travel: number }
/** What the waves show now: the waves under way, the oldest first. */
export interface WaveSpec { waves: Wave[] }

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

/** A wave launched: when (ms), where it breaks (squares), the way it comes from, the brush's radius (m) and its start
 * (m out), and whether its break has rumbled. */
interface Launched { t0: number; at: [number, number]; from: [number, number]; radiusM: number; startM: number; rumbled: boolean }

export class WaveRun {
  private launched: Launched[] = [];

  /** `travel`: the time a wave rolls in, s. */
  constructor(private travel: number) {}

  /** A wave launched at `now` (ms) toward `at` (squares) of a brush of `radiusM` m, on a map of `w` x `h` squares of
   * `squareM` m, the open low ground lying `low` (squares east and south; null: none) from it. */
  launch(now: number, at: [number, number], radiusM: number, low: [number, number] | null, map: [number, number], squareM: number): void {
    const lowM = low ? Math.hypot(low[0], low[1]) * squareM : 0;
    let from: [number, number];
    if (low && lowM >= LOW_LEAST * radiusM) from = [low[0] * squareM / lowM, low[1] * squareM / lowM];
    else {
      const out = [at[0] - map[0] / 2, at[1] - map[1] / 2], d = Math.hypot(out[0], out[1]);
      from = d > 0 ? [out[0] / d, out[1] / d] : [-1, 0];
    }
    const startM = Math.min(Math.max(lowM + PAST_SHORE * radiusM, START_LEAST * radiusM), START_MOST * radiusM);
    this.launched.push({ t0: now, at, from, radiusM, startM, rumbled: false });
  }

  /** A ring of a wave launched at `now` (ms) from `at` (squares), running out `reachM` m in its travel, of a wave of
   * radius `radiusM` m (wave.wgsl: a ring has no way it comes from). */
  ring(now: number, at: [number, number], reachM: number, radiusM: number): void {
    this.launched.push({ t0: now, at, from: [0, 0], radiusM, startM: reachM, rumbled: false });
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
    for (const l of this.launched) if (!l.rumbled && (now - l.t0) / 1000 >= this.travel) { l.rumbled = true; navigator.vibrate?.(RUMBLE_MS); }
    return {
      waves: this.launched.map(l => ({ at: [l.at[0] * squareM, l.at[1] * squareM], from: l.from, radiusM: l.radiusM, startM: l.startM, age: (now - l.t0) / 1000, travel: this.travel })),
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
