// The layers drawn over the live map, one after the other in its pass (map.ts `GpuLayer`): the plants first, then what
// moves over them.
import type { Draw, Gpu, Pass } from './gpu';
import type { GpuLayer } from './map';
import { GAIT_HZ } from './creatures';

export class Layers implements GpuLayer {
  constructor(private parts: (GpuLayer & { wantsRedraw?(): boolean })[]) {}
  prepare(gpu: Gpu, ox: number, oy: number, s: number, d: number, seen: number, w: number, h: number, now: number, waiting: string[], clip?: number[]): void {
    for (const l of this.parts) l.prepare(gpu, ox, oy, s, d, seen, w, h, now, waiting, clip);
  }
  draw(p: Pass): void { for (const l of this.parts) l.draw(p); }
  under(gpu: Gpu, s: number, seen: number): Draw['binds'] { return Object.assign({}, ...this.parts.map(l => l.under(gpu, s, seen))); }
  /** The map's redraw hook as it stands (map.ts `layerSoon`): the gait's pace while some layer wants a redraw. */
  moving(): number | null { return this.parts.some(l => l.wantsRedraw?.()) ? 1000 / GAIT_HZ : null; }
}
