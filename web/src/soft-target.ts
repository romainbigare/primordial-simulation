// A picture drawn soft: at a quarter of the screen's width and height, then laid over the screen through a smooth filter
// (web/shaders/soft.wgsl). For what has no fine edge (smoke): a sixteenth of the pixels for the costly program, and one
// cheap read a screen pixel.
import { Gpu, Pass, Texture, notMade } from './gpu';
import type { Draw } from './gpu';
import { BIND } from './layout';

/** The screen's pixels a side of one of the soft target's. */
const SOFT_PX = 4;

export class SoftTarget {
  private tex: Texture | null = null;
  /** The composite of the picture drawn last (null: none is held). */
  private laid: Draw | null = null;

  /** Draw program `name` over `rect` (screen px x, y, w, h) of a `w` x `h` px screen into the target, emptied first;
   * `v.uv` of it is the screen's pixel. False (the names told in `waiting`) while a program is not made. */
  draw(gpu: Gpu, name: string, w: number, h: number, rect: number[], binds: Draw['binds'], waiting: string[]): boolean {
    this.laid = null;
    const missing = notMade(gpu, [name, 'soft']);
    waiting.push(...missing);
    if (missing.length) return false;
    const [tw, th] = [Math.ceil(w / SOFT_PX), Math.ceil(h / SOFT_PX)];
    if (this.tex?.w !== tw || this.tex.h !== th) {
      if (this.tex) gpu.drop(this.tex);
      this.tex = gpu.texture('soft', tw, th, 'rgba8unorm', 1, 1, true);
    }
    const [x, y] = [Math.floor(rect[0] / SOFT_PX), Math.floor(rect[1] / SOFT_PX)];
    const [rw, rh] = [Math.ceil((rect[0] + rect[2]) / SOFT_PX) - x, Math.ceil((rect[1] + rect[3]) / SOFT_PX) - y];
    const p = gpu.pass(this.tex, [0, 0, 0, 0]);
    p.draw(name, { rect: [x, y, rw, rh], src: [x, y, x + rw, y + rh].map(v => v * SOFT_PX), binds }, false);
    p.end();
    const size = [tw * SOFT_PX, th * SOFT_PX];
    this.laid = { rect, src: [rect[0], rect[1], rect[0] + rect[2], rect[1] + rect[3]].map((v, i) => v / size[i & 1]), binds: { [BIND.softTex]: this.tex, [BIND.softSampler]: 'smooth' } };
    return true;
  }

  /** Lay the picture drawn last over the screen in `p`. */
  over(p: Pass): void { if (this.laid) p.draw('soft', this.laid, true); }

  /** Nothing is laid over the screen till the next `draw`. */
  clear(): void { this.laid = null; }

  /** The texture it holds is gone (a lost context): it makes it anew. */
  lost(): void { this.tex = null; this.laid = null; }
}
