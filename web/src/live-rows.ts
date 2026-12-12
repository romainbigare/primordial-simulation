// The live layer's one row table: a float texture made once at its full size, a stable slot for each entity id, and writes of
// the rows that changed alone, within a byte budget a frame (shaders/lib/rows.wgsl reads a row). A row is `texelsARow` texels of
// four floats; rows lie side by side across the texture, as many in a line as `ROW_LINE_TEXELS` holds.
import type { Gpu, Texture } from './gpu';

/** The texels a line of the table holds at most: the table's width is as many whole rows as fit. */
const ROW_LINE_TEXELS = 2048;
/** The floats of a texel, and the bytes of each. */
const TEXEL_FLOATS = 4, FLOAT_BYTES = 4;

/** The rows of the live layer by entity id. */
export interface RowStore {
  readonly texelsARow: number;
  readonly rowsMost: number;
  /** The slot of entity `id`: the one it has, or the next free one; -1 when the table is full. A slot stays with its id until `free`. */
  slotOf(id: number): number;
  /** Gives up the slot of `id` (its row reads zero from the next flush on). */
  free(id: number): void;
  /** The row of slot `slot` as a view in place of `texelsARow * 4` floats; call `touch` once it is written. */
  row(slot: number): Float32Array;
  touch(slot: number): void;
  /** Sends the touched rows, in slot order and in runs along a line of the table, up to `bytesMost` (at least one row if any
   * waits); the rest stay touched for the next call. Returns the bytes sent. */
  flush(gpu: Gpu, bytesMost: number): number;
  /** The context was lost: every row is sent again. */
  lost(): void;
  readonly texture: Texture;
  /** The slots in use. */
  readonly live: number;
  /** Every slot in use is below this one: the slots a draw may need to visit. */
  readonly reach: number;
}

class Rows implements RowStore {
  readonly texture: Texture;
  private readonly data: Float32Array;
  private readonly across: number;
  private readonly slots = new Map<number, number>();
  private readonly freed: number[] = [];
  private next = 0;
  private readonly views: (Float32Array | undefined)[];
  private readonly waits: Uint8Array;
  private waitLo = Infinity;
  private waitHi = -1;

  constructor(gpu: Gpu, readonly texelsARow: number, readonly rowsMost: number, label: string) {
    this.across = Math.max(1, Math.floor(ROW_LINE_TEXELS / texelsARow));
    const height = Math.ceil(rowsMost / this.across);
    this.data = new Float32Array(this.across * texelsARow * height * TEXEL_FLOATS);
    this.waits = new Uint8Array(rowsMost);
    this.views = new Array(rowsMost);
    this.texture = gpu.texture(label, this.across * texelsARow, height, 'rgba32float');
    gpu.write(this.texture, this.data);
  }

  get live(): number { return this.slots.size; }
  get reach(): number { return this.next; }

  slotOf(id: number): number {
    const had = this.slots.get(id);
    if (had !== undefined) return had;
    const slot = this.freed.pop() ?? (this.next < this.rowsMost ? this.next++ : -1);
    if (slot >= 0) this.slots.set(id, slot);
    return slot;
  }

  free(id: number): void {
    const slot = this.slots.get(id);
    if (slot === undefined) return;
    this.slots.delete(id);
    this.freed.push(slot);
    this.row(slot).fill(0);
    this.touch(slot);
  }

  row(slot: number): Float32Array {
    return (this.views[slot] ??= this.viewOf(slot));
  }

  private viewOf(slot: number): Float32Array {
    const floats = this.texelsARow * TEXEL_FLOATS, line = Math.floor(slot / this.across);
    const at = (line * this.across * this.texelsARow + (slot - line * this.across) * this.texelsARow) * TEXEL_FLOATS;
    return this.data.subarray(at, at + floats);
  }

  touch(slot: number): void {
    this.waits[slot] = 1;
    if (slot < this.waitLo) this.waitLo = slot;
    if (slot > this.waitHi) this.waitHi = slot;
  }

  flush(gpu: Gpu, bytesMost: number): number {
    const rowBytes = this.texelsARow * TEXEL_FLOATS * FLOAT_BYTES;
    let sent = 0, s = this.waitLo;
    while (s <= this.waitHi) {
      if (!this.waits[s]) { s++; continue; }
      const line = Math.floor(s / this.across), lineEnd = Math.min((line + 1) * this.across, this.waitHi + 1);
      let e = s;
      while (e < lineEnd && this.waits[e]) e++;
      const allowed = Math.max(sent === 0 ? 1 : 0, Math.floor((bytesMost - sent) / rowBytes));
      if (allowed === 0) break;
      e = Math.min(e, s + allowed);
      gpu.writeBox(this.texture, this.data, [(s - line * this.across) * this.texelsARow, line, (e - s) * this.texelsARow, 1]);
      this.waits.fill(0, s, e);
      sent += (e - s) * rowBytes;
      s = e;
    }
    this.waitLo = s;
    while (this.waitLo <= this.waitHi && !this.waits[this.waitLo]) this.waitLo++;
    if (this.waitLo > this.waitHi) { this.waitLo = Infinity; this.waitHi = -1; }
    return sent;
  }

  lost(): void {
    if (this.next === 0) return;
    this.waits.fill(1, 0, this.next);
    this.waitLo = 0;
    this.waitHi = this.next - 1;
  }
}

/** A table of `rowsMost` rows of `texelsARow` texels on `gpu`, written whole once (zero) and by rows after. `label` names its
 * texture in the cost line. */
export function rowStore(gpu: Gpu, texelsARow: number, rowsMost: number, label = 'live rows'): RowStore {
  return new Rows(gpu, texelsARow, rowsMost, label);
}
