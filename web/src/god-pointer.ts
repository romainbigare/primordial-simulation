// The place under the cursor of god mode (god.ts): where it is (squares) and what the core says lies there (`Probe`), asked
// of the core at most once every `PROBE_MS` and one question at a time; and, for a tool whose wave is aimed, where that
// wave would come ashore (`WaveAim`), asked anew when the place, the brush, the wave or the ground changes.
import type { Projection } from './map-surface';
import type { Editor, Probe } from './god-types';
import type { WaveAim } from './god-wave';

/** Least time between two questions about the place under the cursor, ms. */
const PROBE_MS = 80;

/** What the pointer asks of god mode: the live world's editor, whether the brush stands at the sight (a phone), where the
 * map was last drawn (its corner and the pixels a square takes), whether a tool is on, the map drawn anew, and the core's
 * answer `p` after the answer `was` before it (`Pointer.probe`). */
export interface PointerHost {
  editor(): Editor | null;
  aiming(): boolean;
  drawnAt(): [number, number, number, Projection | null] | null;
  toolOn(): boolean;
  redraw(): void;
  answered(was: Probe | null, p: Probe): void;
}

export class Pointer {
  /** The place under the cursor (squares), and the probe of the place last answered. */
  at: [number, number] | null = null;
  probe: Probe | null = null;
  /** Whether a question is out, and when the last was asked (ms). */
  private asking = false;
  private asked = 0;
  /** The timer of the question waiting for `PROBE_MS` to pass (0: none). */
  private timer = 0;
  /** The last answer about a wave's shore, what it was asked of, and whether a question about one is out. */
  private landing: WaveAim | null = null;
  private landingOf = '';
  private sounding = false;

  constructor(private host: PointerHost) {}

  /** Follow the pointer on `cv`: the place under it is asked of the core. */
  listen(cv: HTMLCanvasElement): void {
    const h = this.host;
    const follow = (e: PointerEvent) => {
      const v = h.drawnAt();
      if (!v || h.aiming()) return;
      this.at = [(e.offsetX - v[0]) / v[2], ((v[3]?.planY(e.offsetX, e.offsetY) ?? e.offsetY) - v[1]) / v[2]];
      this.ask();
      if (h.toolOn()) h.redraw();
    };
    cv.addEventListener('pointermove', follow);
    cv.addEventListener('pointerdown', follow);
    cv.addEventListener('pointerleave', () => { if (h.aiming()) return; this.at = null; if (h.toolOn()) h.redraw(); });
  }

  /** Ask the core about the place under the cursor, at most once every `PROBE_MS` and one question at a time. */
  ask(): void {
    if (!this.at || this.asking) return;
    const wait = this.asked + PROBE_MS - performance.now();
    if (wait > 0) { this.timer ||= window.setTimeout(() => { this.timer = 0; this.ask(); }, wait); return; }
    this.asking = true; this.asked = performance.now();
    this.host.editor()?.probe(...this.at, p => this.answer(p));
  }

  /** Where a wave `heightM` m high of the tool of code `code`, its brush `radiusM` m at the place under the cursor, would
   * come ashore on the ground of version `ground` (null: nowhere in reach, or not answered yet). It asks the core where
   * that changed, one question at a time, and draws the map anew as the answer comes. */
  shore(code: number, radiusM: number, heightM: number, ground: number): WaveAim | null {
    const of = this.at ? [code, radiusM, heightM, ground, ...this.at.map(v => v.toFixed(1))].join() : '';
    if (of !== this.landingOf && !this.sounding && this.at) {
      this.sounding = true;
      this.host.editor()?.aimWave(...this.at, radiusM, heightM, code, r => { this.sounding = false; this.landingOf = of; this.landing = r; this.host.redraw(); });
    }
    return this.landing;
  }

  /** Forget the place asked about: a new world, or god mode closed. */
  forget(): void { this.probe = null; this.asking = false; this.landing = null; this.landingOf = ''; this.sounding = false; }

  /** The core's answer about a place. */
  private answer(p: Probe): void {
    this.asking = false;
    const was = this.probe;
    this.probe = p;
    this.host.answered(was, p);
  }
}
