import type { Box, Format, Gpu, Texture } from './gpu';

type Values = Uint16Array | Float32Array;
/** Bound changed texels in each plane separately. The returned y includes the plane offset. */
export function changedBoxes(before: Values, after: Values, width: number, height: number, planes = 2, channels = 4): Box[] {
  const boxes: Box[] = [];
  for (let plane = 0; plane < planes; plane++) {
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const k = channels * ((plane * height + y) * width + x);
      if (before[k] === after[k] && before[k + 1] === after[k + 1]
        && (channels === 2 || (before[k + 2] === after[k + 2] && before[k + 3] === after[k + 3]))) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 >= 0) boxes.push([x0, plane * height + y0, x1 - x0 + 1, y1 - y0 + 1]);
  }
  return boxes;
}

/** Above this share of the array, one contiguous transfer costs less than
 * packing rows and issuing a separate call for each layer. */
const WHOLE_SHARE = 0.5;

/** Only the retired version of a field may be updated. The array retained for
 * context restoration is also its comparison source. No active version changes. */
export class FieldUploads {
  private spare: Texture | null = null;
  private readonly copies = new WeakMap<Texture, Values>();

  constructor(private label: string, private format: Format) {}

  write(gpu: Gpu, w: number, h: number, source: Values | null, layers = 1, planes = layers): Texture {
    const spare = this.spare;
    this.spare = null;
    const previous = spare && this.copies.get(spare);
    if (!spare || !source || !previous || spare.w !== w || spare.h !== h || spare.layers !== layers) {
      if (spare) gpu.drop(spare);
      const t = gpu.texture(this.label, w, h, this.format, layers);
      if (source) {
        const copy = source.slice();
        this.copies.set(t, copy);
        gpu.write(t, copy);
      }
      return t;
    }
    const channels = this.format === 'rg16float' ? 2 : 4;
    const boxes = changedBoxes(previous, source, w, h * layers / planes, planes, channels);
    if (!boxes.length) return spare;
    previous.set(source);
    if (boxes.reduce((n, b) => n + b[2] * b[3], 0) >= WHOLE_SHARE * w * h * layers) {
      gpu.write(spare, previous);
    } else if (layers === 1) {
      for (const box of boxes) gpu.writeBox(spare, previous, box);
    } else {
      // Array uploads take tightly packed rows. The original full copy above
      // remains the source the GPU replays after context loss.
      for (const [x, y, width, height] of boxes) {
        const packed = new Uint16Array(channels * width * height);
        for (let r = 0; r < height; r++) {
          const start = channels * ((y + r) * w + x);
          packed.set(previous.subarray(start, start + width * channels), r * width * channels);
        }
        gpu.writeBox(spare, packed, [x, y % h, width, height], 0, Math.floor(y / h));
      }
    }
    return spare;
  }

  retire(gpu: Gpu, texture: Texture): void {
    if (this.spare) gpu.drop(this.spare);
    this.spare = texture;
  }

  /** With two active versions or no world, nothing else may stay allocated. */
  trim(gpu: Gpu, held: number): void {
    if (this.spare && held !== 1) { gpu.drop(this.spare); this.spare = null; }
  }
}
