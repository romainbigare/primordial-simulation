import type { Box, Format, Gpu, Texture } from './gpu';

type Values = Uint16Array | Float32Array;
/** Integer views compare the representation, including float NaN payloads and signed zero. */
function words(values: Values): Uint16Array | Uint32Array {
  return values instanceof Float32Array
    ? new Uint32Array(values.buffer, values.byteOffset, values.length)
    : values;
}

function sameBytes(a: Values, b: Values): boolean {
  if (a.constructor !== b.constructor || a.length !== b.length) return false;
  const left = words(a), right = words(b);
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}
/** Bound changed texels in each plane separately. The returned y includes the plane offset. */
export function changedBoxes(before: Values, after: Values, width: number, height: number, planes = 2, channels = 4): Box[] {
  const boxes: Box[] = [];
  const oldWords = words(before), newWords = words(after);
  for (let plane = 0; plane < planes; plane++) {
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const k = channels * ((plane * height + y) * width + x);
      if (oldWords[k] === newWords[k] && oldWords[k + 1] === newWords[k + 1]
        && (channels === 2 || (oldWords[k + 2] === newWords[k + 2] && oldWords[k + 3] === newWords[k + 3]))) continue;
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
  private readonly active = new Map<Texture, { owners: number; planes: number }>();

  constructor(private label: string, private format: Format) {}

  write(gpu: Gpu, w: number, h: number, source: Values | null, layers = 1, planes = layers): Texture {
    if (source) for (const [texture, entry] of this.active) {
      const copy = this.copies.get(texture);
      if (texture.w === w && texture.h === h && texture.layers === layers && entry.planes === planes
        && copy && sameBytes(copy, source)) {
        entry.owners++;
        return texture;
      }
    }
    const spare = this.spare;
    this.spare = null;
    const previous = spare && this.copies.get(spare);
    if (!spare || !source || !previous || previous.constructor !== source.constructor || previous.length !== source.length
      || spare.w !== w || spare.h !== h || spare.layers !== layers) {
      if (spare) gpu.drop(spare);
      const t = gpu.texture(this.label, w, h, this.format, layers);
      if (source) {
        const copy = source.slice();
        this.copies.set(t, copy);
        gpu.write(t, copy);
      }
      this.active.set(t, { owners: 1, planes });
      return t;
    }
    this.active.set(spare, { owners: 1, planes });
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
        const packed = previous instanceof Float32Array
          ? new Float32Array(channels * width * height) : new Uint16Array(channels * width * height);
        for (let r = 0; r < height; r++) {
          const start = channels * ((y + r) * w + x);
          packed.set(previous.subarray(start, start + width * channels), r * width * channels);
        }
        gpu.writeBox(spare, packed, [x, y % h, width, height], 0, Math.floor(y / h));
      }
    }
    return spare;
  }

  /** The numbers the texture `texture` holds (null: it was made without any). */
  copyOf(texture: Texture): Values | null { return this.copies.get(texture) ?? null; }

  /** The same texture for one owner more: it is given up (`retire`) once for each. */
  share(texture: Texture): Texture {
    const entry = this.active.get(texture);
    if (!entry) throw new Error('Cannot share a texture without an active owner');
    entry.owners++;
    return texture;
  }

  retire(gpu: Gpu, texture: Texture): void {
    const entry = this.active.get(texture);
    if (!entry) throw new Error('Cannot retire a texture without an active owner');
    if (--entry.owners > 0) return;
    this.active.delete(texture);
    if (this.spare) gpu.drop(this.spare);
    this.spare = texture;
  }

  /** With two active versions or no world, nothing else may stay allocated. */
  trim(gpu: Gpu, held: number): void {
    if (this.spare && held !== 1) { gpu.drop(this.spare); this.spare = null; }
  }
}
