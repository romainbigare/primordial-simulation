// The wind of the world's squares as the GPU reads it (lib/motion.wgsl `wind_in`): the latest frame's over the frame
// before's, and the winds of frames before for the pictures whose moving water was drawn with them (land.ts).
import { Gpu, Texture } from './gpu';
import { World, decode } from './data';
import { half } from './canopy';

/** The most winds of frames before that are kept on the GPU (`LandWind.past`): one to each picture that may be shown with
 * its moving water (the pictures drawn whole and the sharp ones, each in turn, map-state.ts `PICTURE_TURNS`). */
const PAST_WINDS = 6;

export class LandWind {
  /** The wind of the world's squares (m/s east, south; a half float each) as the GPU reads it, the latest frame's over
   * the frame before's, the texture, and whether it is to be sent. */
  private data: Uint16Array | null = null;
  private tex: Texture | null = null;
  private due = false;
  /** The winds of frames before, each in a texture of its own, the latest last: a picture's moving water is lit by the
   * wind it was drawn with (`texture`). */
  private past: { data: Uint16Array; t: Texture }[] = [];
  /** How many times the wind was sent to the GPU. */
  written = 0;

  /** `map`: the world's squares across and down. */
  constructor(private readonly map: { w: number; h: number }) {}

  /** The wind of frame 0 of world `w`: the latest frame's squares over the frame before's (the latest as it was where a
   * frame arrived since, `turn`), calm where the world holds no wind. */
  set(w: World, turn: boolean): void {
    const n = w.meta.w * w.meta.h, out = new Uint16Array(4 * n), was = this.data;
    if (w.index.has('wind_u') && w.index.has('wind_v')) {
      const u = decode(w, 0, 'wind_u'), v = decode(w, 0, 'wind_v');
      for (let i = 0; i < n; i++) { out[2 * i] = half(u[i]); out[2 * i + 1] = half(v[i]); }
    }
    out.set(was?.length === out.length ? was.subarray(turn ? 0 : 2 * n, turn ? 2 * n : 4 * n) : out.subarray(0, 2 * n), 2 * n);
    this.data = out;
    this.due = true;
  }

  /** The wind the map draws with now (`set`'s numbers; null before any came): a picture keeps it beside its moving water
   * (beat.ts `Motion.wind`). */
  now(): Uint16Array | null { return this.data; }

  /** The texture of the wind a picture was drawn with, `wind` (`now` as it was; null: the wind now). */
  texture(gpu: Gpu, wind: Uint16Array | null): Texture {
    return wind && wind !== this.data ? this.pastOf(gpu, wind) : this.current(gpu);
  }

  /** The texture of the wind of a frame before, `data` (`now` as it was), made where none holds it; the oldest let go
   * past `PAST_WINDS`. */
  private pastOf(gpu: Gpu, data: Uint16Array): Texture {
    const found = this.past.find(p => p.data === data);
    if (found) return found.t;
    const w = this.map.w, t = gpu.texture('land', w, data.length / (2 * w), 'rg16float');
    gpu.write(t, data);
    this.past.push({ data, t });
    if (this.past.length > PAST_WINDS) gpu.drop(this.past.shift()!.t);
    return t;
  }

  /** The wind's texture on `gpu` (a calm 1 x 2 texel one before any came), sent where it is new. */
  current(gpu: Gpu): Texture {
    const m = this.map;
    if (this.tex && this.data && this.tex.h !== 2 * m.h) { gpu.drop(this.tex); this.tex = null; this.due = true; }
    this.tex ??= gpu.texture('land', this.data ? m.w : 1, this.data ? 2 * m.h : 2, 'rg16float');
    if (this.due && this.data) { gpu.write(this.tex, this.data); this.due = false; this.written++; }
    return this.tex;
  }

  stop(gpu: Gpu): void {
    for (const t of [this.tex, ...this.past.map(p => p.t)]) if (t) gpu.drop(t);
  }
}
