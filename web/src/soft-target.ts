// The one soft picture of what has no fine edge (the smoke of the fires, the clouds of the meteors and of the storm):
// each draws over its own box into a texture at a quarter of the screen's width and height (coarser where the card is short
// of time: frame-budget.ts), and the whole is laid over
// the screen once through a smooth filter (web/shaders/soft.wgsl): a sixteenth of the pixels for the costly programs,
// and one cheap read a screen pixel. What is drawn under it reads it (lib/soft_cover.wgsl) to keep the ground seen.
import { Gpu, Pass, Texture, notMade } from './gpu';
import type { Draw } from './gpu';
import { BIND, SOFT_SIDE_PX } from './layout';

export class SoftTarget {
  private tex: Texture | null = null;
  private blank: Texture | null = null;
  private readonly asked: { name: string; rect: number[]; binds: Draw['binds'] }[] = [];
  /** The composite of the picture drawn last (null: none is held). */
  private laid: Draw | null = null;

  /** The screen's pixels a side of one of the target's. */
  px = SOFT_SIDE_PX;

  /** The most the whole picture may cover a pixel of the screen this frame. */
  private most = 1;

  /** A frame begins, a pixel of its target `px` of the screen's a side: nothing is drawn into it yet. */
  clear(px = this.px): void { this.px = px; this.asked.length = 0; this.laid = null; this.most = 1; }

  /** Draw program `name` over `rect` (screen px x, y, w, h) into the target; `v.uv` of it is the screen's pixel. The
   * whole picture then covers no pixel more than `most`. */
  add(name: string, rect: number[], binds: Draw['binds'], most = 1): void { this.asked.push({ name, rect, binds }); this.most = Math.min(this.most, most); }

  /** Draw what was asked, over one another in the order asked, into the target of a `w` x `h` px screen. A program that
   * is not made draws nothing (its name told in `waiting`). */
  render(gpu: Gpu, w: number, h: number, waiting: string[]): void {
    if (!this.asked.length) return;
    const missing = notMade(gpu, ['soft', ...this.asked.map(a => a.name)]);
    waiting.push(...missing);
    const ready = this.asked.filter(a => !missing.includes(a.name));
    if (missing.includes('soft') || !ready.length) return;
    const [tw, th] = [Math.ceil(w / this.px), Math.ceil(h / this.px)];
    if (this.tex?.w !== tw || this.tex.h !== th) {
      if (this.tex) gpu.drop(this.tex);
      this.tex = gpu.texture('soft', tw, th, 'rgba8unorm', 1, 1, true);
    }
    const p = gpu.pass(this.tex, [0, 0, 0, 0]);
    let [x0, y0, x1, y1] = [tw, th, 0, 0];
    for (const { name, rect, binds } of ready) {
      const x = Math.floor(rect[0] / this.px), y = Math.floor(rect[1] / this.px);
      const rw = Math.ceil((rect[0] + rect[2]) / this.px) - x, rh = Math.ceil((rect[1] + rect[3]) / this.px) - y;
      p.draw(name, { rect: [x, y, rw, rh], src: [x, y, x + rw, y + rh].map(v => v * this.px), binds }, true);
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + rw), Math.max(y1, y + rh)];
    }
    p.end();
    const rect = [x0, y0, x1 - x0, y1 - y0].map(v => v * this.px);
    const src = [x0 / tw, y0 / th, x1 / tw, y1 / th];
    this.laid = { rect, src, alpha: this.most, binds: { [BIND.softTex]: this.tex, [BIND.softSampler]: 'smooth' } };
  }

  /** Project the soft picture's rectangle from the plan onto the sky plane.
   * The source coordinates stay in the original quarter-resolution texture. */
  over(p: Pass, pitch = 1, offset = 0): void {
    if (!this.laid) return;
    if (pitch === 1 && !offset) return p.draw('soft', this.laid, true);
    const [x, y, w, h] = this.laid.rect;
    p.draw('soft', { ...this.laid, rect: [x, y * pitch + offset, w, h * pitch] }, true);
  }

  /** The bindings a draw under the picture reads it by (a texel of nothing where none is laid). */
  binds(gpu: Gpu): Draw['binds'] {
    if (this.laid) return this.laid.binds;
    if (!this.blank) { this.blank = gpu.texture('soft', 1, 1, 'rgba8unorm'); gpu.write(this.blank, new Uint8Array(4)); }
    return { [BIND.softTex]: this.blank, [BIND.softSampler]: 'smooth' };
  }

  /** The textures it holds are gone (a lost context): it makes them anew. */
  lost(): void { this.tex = null; this.blank = null; this.clear(); }
}
