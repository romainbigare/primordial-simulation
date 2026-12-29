// The lines' layer of the bench (lines.wgsl): the page's own `Lines` layer (src/lines.ts) given the scene's lines, a made-up set put as it is, drawn over the still
// ground at the real time the bench holds the page's clock at. The animal view (animal-view.ts) is the page's own too, told play is fast with the squares in view
// the scene gives (a view of treks or of paths), long enough ago for its looks to have come in.
import { AnimalView } from '../../src/animal-view';
import { LINE_PATH, LINE_TREK } from '../../src/layout';
import type { Line } from '../../src/lines';
import { Lines } from '../../src/lines';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import type { Pass } from '../../src/gpu';
import { PEOPLE_MONTH_S } from '../../src/source-people';
import { liveS } from '../../src/live-time';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import type { Scene } from './scene';

/** The squares in view a scene of treks, and one of paths, stands at by default (animal-view.ts: the paths whole under 11). */
const TREKS_SQUARES = 60, PATHS_SQUARES = 4;
/** The animal view was told play is fast this long before the scene's real time starts, s. */
const LONG_AGO_S = 100;

/** The made-up lines of `scene`, in metres from the map's corner. */
function linesOf(scene: Scene, ctx: BenchCtx): Line[] {
  const k = scene.linesUnit === 'px' ? scene.camera.mpp : 1;
  return (scene.lines ?? []).map((l, i) => ({
    key: `line-${i}`, points: l.points.map(p => [ctx.origin[0] + p[0] * k, ctx.origin[1] + p[1] * k] as [number, number]),
    seed: l.seed ?? 0.2 * i, startS: liveS(ctx.clockS * 1000), used: l.used ?? 0, kind: l.kind === 'path' ? LINE_PATH : LINE_TREK,
  }));
}

interface Path { line: Line; month: number; endMonth?: number }

class BenchLines implements BenchLive {
  readonly name = 'lines' as const;
  private month = -1;
  constructor(private lines: Lines, private ctx: BenchCtx, private paths: Path[]) {}
  frame(f: LiveFrame): LiveNeed {
    const month = Math.max(0, Math.floor((f.moment.ms / 1000 - this.ctx.clockS) / PEOPLE_MONTH_S));
    if (this.paths.length && month !== this.month) {
      this.month = month;
      this.lines.put('people', this.paths.filter(p => p.month <= month && month < (p.endMonth ?? Infinity)).map(p => p.line));
    }
    return this.lines.frame(f);
  }
  above(p: Pass): void { this.lines.above(p); }
  drop(): void { this.lines.drop(this.ctx.gpu); }
}

export const lines: BenchLayer = {
  name: 'lines',
  programs: ['lines'],
  fill(scene, ctx) {
    const paths: Path[] = [];
    if (scene.people?.fast) for (const p of scene.people.parts) {
      if (p.animal !== 'human-path') continue;
      // A path tile runs across its local facing.
      const points = [-0.5, 0.5].map(k => [
        ctx.origin[0] + p.at[0] + k * p.lengthM * Math.sin(p.heading),
        ctx.origin[1] + p.at[1] - k * p.lengthM * Math.cos(p.heading),
      ] as [number, number]);
      const line = { key: `people-${p.id}`, points, seed: 0, startS: liveS((ctx.clockS + p.month * PEOPLE_MONTH_S) * 1000), used: 1, kind: LINE_PATH };
      paths.push({ line, month: p.month, endMonth: p.endMonth });
    }
    if (!scene.lines?.length && !paths.length) return null;
    const look = new AnimalView();
    look.watch(true, scene.squares ?? (scene.people?.fast || scene.lines?.[0].kind === 'path' ? PATHS_SQUARES : TREKS_SQUARES), scene.people?.fast ? ctx.clockS : ctx.clockS - LONG_AGO_S);
    const layer = new Lines(look, () => {});
    layer.put('bench', linesOf(scene, ctx));
    return new BenchLines(layer, ctx, paths);
  },
};
