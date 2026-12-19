// Where the camera is going: the one reading of its motion. The camera is sampled once a frame (`note`), whoever moved it (a pointer, a wheel, a flight), and its
// motion is read from the samples of the last `MOTION_WINDOW_MS`; `ahead` is the camera `LOOKAHEAD_MS` on at that motion, `pace` how fast it moves. Pure: no DOM.
import type { Camera, Point } from './gesture';

/** The motion is read from the camera's samples of this long, ms: a touch's last frames, not its whole stroke. */
export const MOTION_WINDOW_MS = 100;
/** How far ahead the camera is predicted, ms: about the time a screenful of plates takes the phone to draw, so what is drawn first is what the screen then shows. */
export const LOOKAHEAD_MS = 400;
/** A zoom out faster than this, octaves a second, passes through its levels: it asks for the parents of the level it is at and the level it settles at (`fastZoom`). */
export const FAST_ZOOM_OCTAVES_S = 1;
/** A zoom of this many octaves a second, and a pan of this many screens a second, each takes a job's target (`pace`) most of the way, 63%, from the target at rest to the target while the view moves. */
export const PACE_ZOOM_OCTAVES_S = 0.1;
export const PACE_PAN_SCREENS_S = 0.1;
/** The farthest the camera is predicted to move, in screens: a jump (a fit, a flight's first frame) is one sample of a huge speed, not a gesture. */
const AHEAD_SCREENS_MOST = 1;
/** A fast pinch may skip a level on the way to its destination and parent. */
const AHEAD_ZOOM_OCTAVES_MOST = 3;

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

  /** What the camera moved over the samples held: its middle (squares), its scale (log2) and the ms they span; null where there is no motion to read. */
  private change(): { dx: number; dy: number; dz: number; ms: number } | null {
    const first = this.samples[0], last = this.samples[this.samples.length - 1];
    if (!first || last === first || last.t <= first.t) return null;
    return { dx: last.x - first.x, dy: last.y - first.y, dz: last.z - first.z, ms: last.t - first.t };
  }

  /** The camera `LOOKAHEAD_MS` on, if it goes on at the speed of the last `MOTION_WINDOW_MS` (`cam` of a screen `w` by `h`). Zoom prediction is bounded to avoid asking for unbounded detail. */
  ahead(cam: Camera, w: number, h: number, focal: Point | null = null): Camera {
    const c = this.change();
    if (!c || (c.dx === 0 && c.dy === 0 && c.dz === 0)) return cam;
    const k = LOOKAHEAD_MS / c.ms, most = AHEAD_SCREENS_MOST;
    const dz = Math.min(c.dz * k, AHEAD_ZOOM_OCTAVES_MOST);
    // Scaling around a fixed focal point moves the centre geometrically.
    const sampledZoom = 2 ** c.dz - 1;
    const travel = c.dz > 1e-6 ? (1 - 2 ** (-dz)) / sampledZoom : k;
    const focalX = focal ? (focal.x - w / 2) / cam.s : 0, focalY = focal ? (focal.y - h / 2) / cam.s : 0;
    const zoomTravel = 1 - 2 ** (-dz);
    const dx = within(focal && c.dz > 0 ? focalX * zoomTravel + (c.dx - focalX * sampledZoom) * k : c.dx * travel, (most * w) / cam.s);
    const dy = within(focal && c.dz > 0 ? focalY * zoomTravel + (c.dy - focalY * sampledZoom) * k : c.dy * travel, (most * h) / cam.s);
    const s = cam.s * 2 ** dz, cx = (w / 2 - cam.ox) / cam.s + dx, cy = (h / 2 - cam.oy) / cam.s + dy;
    return { s, ox: w / 2 - cx * s, oy: h / 2 - cy * s };
  }

  /** How far the camera's speed takes a job's target from the target at rest (0) to the target while the view moves (1), at time `now`, ms, for a screen `w` by `h` css px: one minus e to the speed in units of `PACE_ZOOM_OCTAVES_S` and
   * `PACE_PAN_SCREENS_S` (the zoom's and the pan's added), from the same samples as `ahead`. A camera not sampled for `MOTION_WINDOW_MS` is at rest. */
  pace(now: number, w: number, h: number): number {
    const c = this.change(), last = this.samples[this.samples.length - 1];
    if (!c || now - last.t > MOTION_WINDOW_MS) return 0;
    const perS = 1000 / c.ms, s = 2 ** last.z;
    return 1 - Math.exp(-(Math.abs(c.dz) * perS / PACE_ZOOM_OCTAVES_S + Math.hypot((c.dx * s) / w, (c.dy * s) / h) * perS / PACE_PAN_SCREENS_S));
  }
}

/** `v` within `±most`. */
function within(v: number, most: number): number { return Math.min(Math.max(v, -most), most); }

/** Whether the camera `cam` is predicted to be at `then` by a zoom out faster than `FAST_ZOOM_OCTAVES_S`. */
export function fastZoom(cam: Camera, then: Camera): boolean { return Math.log2(cam.s / then.s) > (FAST_ZOOM_OCTAVES_S * LOOKAHEAD_MS) / 1000; }
