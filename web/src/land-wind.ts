// The wind of the world's squares as the GPU reads it (lib/motion.wgsl `wind_in`): the latest frame's over the frame
// before's. A generation of the month (land.ts `Land.adopt`) holds the texture of the wind it was made with.
import { World, decode } from './data';
import { half } from './canopy';

export class LandWind {
  /** The wind of the world's squares (m/s east, south; a half float each) as the GPU reads it, the latest frame's over
   * the frame before's. */
  private data: Uint16Array | null = null;
  /** The wind of frame 0 of world `w`: the latest frame's squares over the frame before's (the latest as it was where a
   * frame arrived since, `turn`), calm where the world holds no wind. */
  set(w: World, turn: boolean): void {
    const n = w.meta.w * w.meta.h, out = new Uint16Array(4 * n), was = this.data;
    if (w.index.has('gust_east') && w.index.has('gust_south')) {
      const u = decode(w, 0, 'gust_east'), v = decode(w, 0, 'gust_south');
      for (let i = 0; i < n; i++) { out[2 * i] = half(u[i]); out[2 * i + 1] = half(v[i]); }
    }
    out.set(was?.length === out.length ? was.subarray(turn ? 0 : 2 * n, turn ? 2 * n : 4 * n) : out.subarray(0, 2 * n), 2 * n);
    this.data = out;
  }

  /** The wind the map draws with now (`set`'s numbers; null before any came): a picture keeps it beside its moving water
   * (beat.ts `Motion.wind`). */
  now(): Uint16Array | null { return this.data; }
}

/** The wind at the start of a stroke, east and south in m/s. Record it with the event so the cloud and its
 * lightning keep moving together even if the world advances while the storm is still on screen. */
export function windAt(w: World | null, frame: number, [x, y]: [number, number]): [number, number] {
  if (!w || !w.index.has('gust_east') || !w.index.has('gust_south')) return [0, 0];
  const { w: width, h: height } = w.meta;
  const i = Math.min(height - 1, Math.max(0, Math.floor(y))) * width + Math.min(width - 1, Math.max(0, Math.floor(x)));
  return [decode(w, frame, 'gust_east')[i] || 0, decode(w, frame, 'gust_south')[i] || 0];
}
