// Where the camera is going: the one reading of its motion. The camera is sampled once a frame (`note`), whoever moved it (a pointer, a wheel, a flight), and its
// motion is read from the samples of the last `MOTION_WINDOW_MS`; `ahead` is the camera `LOOKAHEAD_MS` on at that motion. Pure: no DOM.
import type { Camera } from './gesture';

/** The motion is read from the camera's samples of this long, ms: a touch's last frames, not its whole stroke. */
export const MOTION_WINDOW_MS = 100;
/** How far ahead the camera is predicted, ms: about the time a screenful of plates takes the phone to draw, so what is drawn first is what the screen then shows. */
export const LOOKAHEAD_MS = 400;
/** A zoom faster than this, octaves a second, passes through its levels: it asks for the parents of the level it is at and the level it settles at (`fastZoom`). */
export const FAST_ZOOM_OCTAVES_S = 1;
/** The farthest the camera is predicted to move, in screens: a jump (a fit, a flight's first frame) is one sample of a huge speed, not a gesture. */
const AHEAD_SCREENS_MOST = 1;

/** The screen's middle (squares) and its scale (log2 css px a square) at time `t`, ms. */
interface Sample { t: number; x: number; y: number; z: number }

export class CameraMotion {
  private samples: Sample[] = [];

  /** The camera `cam` of a screen `w` by `h` css px is seen at time `now`, ms; `wrap`: the squares across of a map that wraps (a globe), else 0 (the camera's corner jumps a map's width where the map repeats). */
  note(now: number, cam: Camera, w: number, h: number, wrap: number): void {
    const last = this.samples[this.samples.length - 1];
    let x = (w / 2 - cam.ox) / cam.s;
    if (last && wrap > 0) x += Math.round((last.x - x) / wrap) * wrap;
    this.samples.push({ t: now, x, y: (h / 2 - cam.oy) / cam.s, z: Math.log2(cam.s) });
    while (this.samples.length > 2 && this.samples[1].t <= now - MOTION_WINDOW_MS) this.samples.shift();
  }

  /** The camera `LOOKAHEAD_MS` on, if it goes on at the speed of the last `MOTION_WINDOW_MS` (`cam` of a screen `w` by `h`). */
  ahead(cam: Camera, w: number, h: number): Camera {
    const first = this.samples[0], last = this.samples[this.samples.length - 1];
    if (!first || last === first || last.t <= first.t) return cam;
    const k = LOOKAHEAD_MS / (last.t - first.t), most = AHEAD_SCREENS_MOST;
    const dx = within((last.x - first.x) * k, (most * w) / cam.s), dy = within((last.y - first.y) * k, (most * h) / cam.s);
    const s = cam.s * 2 ** ((last.z - first.z) * k), cx = (w / 2 - cam.ox) / cam.s + dx, cy = (h / 2 - cam.oy) / cam.s + dy;
    return { s, ox: w / 2 - cx * s, oy: h / 2 - cy * s };
  }
}

/** `v` within `±most`. */
function within(v: number, most: number): number { return Math.min(Math.max(v, -most), most); }

/** Whether the camera `cam` is predicted to be at `then` by a zoom faster than `FAST_ZOOM_OCTAVES_S`. */
export function fastZoom(cam: Camera, then: Camera): boolean { return Math.abs(Math.log2(then.s / cam.s)) > (FAST_ZOOM_OCTAVES_S * LOOKAHEAD_MS) / 1000; }
