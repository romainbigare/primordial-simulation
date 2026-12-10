// The place under the cursor of god mode (god.ts): where it is (squares) and what the core says lies there (`Probe`), asked
// of the core at most once every `PROBE_MS` and one question at a time.
import type { Editor, Probe } from './god-types';

/** Least time between two questions about the place under the cursor, ms. */
const PROBE_MS = 80;

/** What the pointer asks of god mode: the live world's editor, whether the brush stands at the sight (a phone), where the
 * map was last drawn (its corner and the pixels a square takes), whether a tool is on, the map drawn anew, and the core's
 * answer `p` after the answer `was` before it (`Pointer.probe`). */
export interface PointerHost {
  editor(): Editor | null;
  aiming(): boolean;
  drawnAt(): [number, number, number] | null;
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

  constructor(private host: PointerHost) {}

  /** Follow the pointer on `cv`: the place under it is asked of the core. */
  listen(cv: HTMLCanvasElement): void {
    const h = this.host;
    const follow = (e: PointerEvent) => {
      const v = h.drawnAt();
      if (!v || h.aiming()) return;
      this.at = [(e.offsetX - v[0]) / v[2], (e.offsetY - v[1]) / v[2]];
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

  /** Forget the place asked about: a new world, or god mode closed. */
  forget(): void { this.probe = null; this.asking = false; }

  /** The core's answer about a place. */
  private answer(p: Probe): void {
    this.asking = false;
    const was = this.probe;
    this.probe = p;
    this.host.answered(was, p);
  }
}
