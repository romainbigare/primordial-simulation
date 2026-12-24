// A texture of the terrain's samples that holds two frames, the latest and under it the frame before, made again only
// where it is due (land-flows.ts): the map of samples is cut into blocks, and what changed marks the blocks it lies in.
import type { Box, Gpu, Texture } from './gpu';

/** The side of a block of samples: small beside the map, large beside the reach about a sample (land-near.ts). */
const BLOCK = 16;

/** A set of blocks of a map of samples `across` x `down`. */
export class Blocks {
  private readonly wide: number;
  private readonly marks: Uint8Array;
  private count = 0;

  constructor(private readonly across: number, private readonly down: number) {
    this.wide = Math.ceil(across / BLOCK);
    this.marks = new Uint8Array(this.wide * Math.ceil(down / BLOCK));
  }

  private mark(b: number): void {
    if (this.marks[b]) return;
    this.marks[b] = 1;
    this.count++;
  }

  /** Mark the block of sample `k` (none outside the map). */
  add(k: number): void {
    if (k < this.across * this.down) this.mark(Math.floor(k / this.across / BLOCK) * this.wide + Math.floor((k % this.across) / BLOCK));
  }

  /** Mark the blocks of box `box` (null: none). */
  addBox(box: Box | null): void {
    if (!box || !box[2] || !box[3]) return;
    const [x, y, w, h] = box;
    for (let j = Math.floor(y / BLOCK); j <= Math.floor((y + h - 1) / BLOCK); j++) {
      for (let i = Math.floor(x / BLOCK); i <= Math.floor((x + w - 1) / BLOCK); i++) this.mark(j * this.wide + i);
    }
  }

  addAll(): void { this.addBox([0, 0, this.across, this.down]); }

  clear(): void { this.marks.fill(0); this.count = 0; }

  /** The marked blocks as boxes of samples that do not lie over one another: each run of them along a row of blocks,
   * joined with the same run of the rows above (the whole map marked is one box). */
  boxes(): Box[] {
    const out: Box[] = [];
    if (!this.count) return out;
    const open = new Map<string, Box>();
    for (let j = 0; j * BLOCK < this.down; j++) for (let i = 0; i < this.wide; i++) {
      if (!this.marks[j * this.wide + i]) continue;
      let end = i + 1;
      while (end < this.wide && this.marks[j * this.wide + end]) end++;
      const x = i * BLOCK, y = j * BLOCK, w = Math.min(end * BLOCK, this.across) - x, h = Math.min(BLOCK, this.down - y);
      const key = `${x},${w}`, above = open.get(key);
      if (above && above[1] + above[3] === y) above[3] += h;
      else { const box: Box = [x, y, w, h]; open.set(key, box); out.push(box); }
      i = end;
    }
    return out;
  }
}

/** The bounds of the texels written in one frame since they were last sent. */
class Bounds {
  private x0 = Infinity; private y0 = Infinity; private x1 = -1; private y1 = -1;

  add(x: number, y: number): void {
    if (x < this.x0) this.x0 = x;
    if (x > this.x1) this.x1 = x;
    if (y < this.y0) this.y0 = y;
    if (y > this.y1) this.y1 = y;
  }

  /** The box of them, `down` rows further down (null: none), and none from now. */
  take(down: number): Box | null {
    if (this.x1 < 0) return null;
    const box: Box = [this.x0, this.y0 + down, this.x1 - this.x0 + 1, this.y1 - this.y0 + 1];
    this.x0 = this.y0 = Infinity; this.x1 = this.y1 = -1;
    return box;
  }
}

/** Four 16-bit floats a sample, the latest frame and under it the frame before, as the card holds them (`texture`). */
export class Frames {
  readonly data: Uint16Array;
  private readonly words: Uint32Array;
  /** The blocks whose latest texels are to be made again. */
  readonly due: Blocks;
  /** The blocks where the latest frame may differ from the frame before: what a turn brings down. */
  private readonly ahead: Blocks;
  private readonly sent = [new Bounds(), new Bounds()];
  private texture: Texture | null = null;
  private turnDue = false;
  /** How many texels of either frame hold anything. */
  held = 0;
  /** How many times the texture was sent to. */
  written = 0;

  constructor(private readonly across: number, private readonly down: number) {
    this.data = new Uint16Array(8 * across * down);
    this.words = new Uint32Array(this.data.buffer);
    this.due = new Blocks(across, down);
    this.ahead = new Blocks(across, down);
    this.due.addAll();
  }

  /** A frame arrived: the latest becomes the frame before when the texture is next made. */
  turn(): void { this.turnDue = true; }

  /** Set the texel at `at` (its first number's place) to `r`, `g`, `b`, `a`. Whether it changed. */
  private set(at: number, r: number, g: number, b: number, a: number): boolean {
    const d = this.data;
    if (d[at] === r && d[at + 1] === g && d[at + 2] === b && d[at + 3] === a) return false;
    this.held += +((r | g | b | a) !== 0) - +((d[at] | d[at + 1] | d[at + 2] | d[at + 3]) !== 0);
    d[at] = r; d[at + 1] = g; d[at + 2] = b; d[at + 3] = a;
    return true;
  }

  /** The latest texel of sample `k` is `r`, `g`, `b`, `a` now. */
  put(k: number, r: number, g: number, b: number, a: number): void {
    if (!this.set(4 * k, r, g, b, a)) return;
    this.ahead.add(k);
    this.sent[0].add(k % this.across, Math.floor(k / this.across));
  }

  /** The frame before takes the latest where they may differ; the boxes it looked at. (A texel is two words.) */
  private bringDown(): Box[] {
    const { across, down, words } = this, under = 2 * across * down, boxes = this.ahead.boxes();
    for (const [x, y, w, h] of boxes) for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) {
      const at = 2 * (r * across + c), a = words[at], b = words[at + 1], was = words[under + at], then = words[under + at + 1];
      if (a === was && b === then) continue;
      this.held += +((a | b) !== 0) - +((was | then) !== 0);
      words[under + at] = a; words[under + at + 1] = b;
      this.sent[1].add(c, r);
    }
    this.ahead.clear();
    return boxes;
  }

  /** The texture on `gpu`: the frames turned where one arrived, the latest texels of the due blocks made (`make` puts
   * those of a box), and what differs sent. `follows` is told the boxes where the frame before took the latest and then
   * those where the latest was made, for what is kept of each frame beside it. */
  upload(gpu: Gpu, make: (box: Box) => void, follows?: { turn(boxes: Box[]): void; make(boxes: Box[]): void }): Texture {
    const first = !this.texture, texture = this.texture ??= gpu.texture('land', this.across, 2 * this.down, 'rgba16float');
    if (this.turnDue) {
      const turned = this.bringDown();
      if (turned.length) follows?.turn(turned);
      this.turnDue = false;
    }
    const due = this.due.boxes();
    this.due.clear();
    due.forEach(make);
    if (due.length) follows?.make(due);
    // (There is no frame before the first: it is the first.)
    if (first) {
      this.bringDown();
      follows?.turn(due);
    }
    const boxes = [this.sent[0].take(0), this.sent[1].take(this.down)];
    if (first) { gpu.write(texture, this.data); this.written++; return texture; }
    for (const box of boxes) if (box) { gpu.writeBox(texture, this.data, box); this.written++; }
    return texture;
  }

  stop(gpu: Gpu): void { if (this.texture) gpu.drop(this.texture); }
}
