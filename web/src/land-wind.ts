// The wind of the world's squares as the GPU reads it (lib/motion.wgsl `wind_in`): the latest frame's over the frame
// before's, and the winds of frames before for the pictures whose moving water was drawn with them and for the plates of
// the generation of a month that named them (land.ts): a texture is made once for each wind and found by it.
import { Gpu, Texture } from './gpu';
import { World, decode } from './data';
import { half } from './canopy';

/** The most winds that are kept on the GPU (`LandWind.past`): one to each version of plates that may be shown with its moving water, and to each generation of the month alive (map-version.ts). */
const PAST_WINDS = 6;

export class LandWind {
  /** The wind of the world's squares (m/s east, south; a half float each) as the GPU reads it, the latest frame's over
   * the frame before's. */
  private data: Uint16Array | null = null;
  /** The winds, each in a texture of its own, the latest last: a picture's moving water is lit by the wind it was drawn with, a plate's ground by that of its generation
   * (`texture`); and the calm texture of the time before any wind came. */
  private past: { data: Uint16Array; t: Texture }[] = [];
  private calm: Texture | null = null;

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
  }

  /** The wind the map draws with now (`set`'s numbers; null before any came): a picture keeps it beside its moving water
   * (beat.ts `Motion.wind`). */
  now(): Uint16Array | null { return this.data; }

  /** The texture of the wind `wind` (`now` as it was; null: the wind now), made where none holds it; the oldest let go past `PAST_WINDS`. A calm 1 x 2 texel one where no wind came. */
  texture(gpu: Gpu, wind: Uint16Array | null): Texture {
    const data = wind ?? this.data;
    if (!data) return (this.calm ??= gpu.texture('land', 1, 2, 'rg16float'));
    const found = this.past.find(p => p.data === data);
    if (found) return found.t;
    const w = this.map.w, t = gpu.texture('land', w, data.length / (2 * w), 'rg16float');
    gpu.write(t, data);
    this.past.push({ data, t });
    if (this.past.length > PAST_WINDS) gpu.drop(this.past.shift()!.t);
    return t;
  }

  stop(gpu: Gpu): void {
    for (const t of [this.calm, ...this.past.map(p => p.t)]) if (t) gpu.drop(t);
    this.calm = null; this.past = [];
  }
}
