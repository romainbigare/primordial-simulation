// The lines' layer of the bench (lines.wgsl): the page's own `Lines` layer (src/lines.ts) given the scene's lines, a made-up set put as it is, drawn over the still
// ground at the real time the bench holds the page's clock at. The animal view (animal-view.ts) is the page's own too, told play is fast with the squares in view
// the scene gives (a view of a way or a path), long enough ago for its looks to have come in.
import { AnimalView } from '../../src/animal-view';
import { LINE_PATH, LINE_WAY } from '../../src/layout';
import type { Line } from '../../src/lines';
import { Lines } from '../../src/lines';
import type { LiveFrame } from '../../src/live-pass';
import type { Pass } from '../../src/gpu';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import type { Scene } from './scene';

/** The squares in view a scene of long ways, and one of paths, stands at by default (animal-view.ts: the ways whole under 96, the paths under 11). */
const WAYS_SQUARES = 60, PATHS_SQUARES = 4;
/** The animal view was told play is fast this long before the scene's real time starts, s. */
const LONG_AGO_S = 100;

/** The made-up lines of `scene`, in metres from the map's corner. */
function linesOf(scene: Scene, ctx: BenchCtx): Line[] {
  const k = scene.linesUnit === 'px' ? scene.camera.mpp : 1;
  return (scene.lines ?? []).map((l, i) => ({
    key: `line-${i}`, points: l.points.map(p => [ctx.origin[0] + p[0] * k, ctx.origin[1] + p[1] * k] as [number, number]),
    seed: l.seed ?? 0.2 * i, used: l.used ?? 0, animal: 0, kind: l.kind === 'path' ? LINE_PATH : LINE_WAY, herd: null,
  }));
}

class BenchLines implements BenchLive {
  constructor(private lines: Lines, private ctx: BenchCtx) {}
  prepare(f: LiveFrame): void { this.lines.prepare(f); }
  draw(p: Pass): void { this.lines.draw(p); }
  moving(): number | null { return null; }
  drop(): void { this.lines.drop(this.ctx.gpu); }
}

export const lines: BenchLayer = {
  name: 'lines',
  programs: ['lines'],
  fill(scene, ctx) {
    if (!scene.lines?.length) return null;
    const look = new AnimalView(), set = linesOf(scene, ctx);
    look.watch(true, scene.squares ?? (scene.lines[0].kind === 'path' ? PATHS_SQUARES : WAYS_SQUARES), ctx.clockS - LONG_AGO_S);
    const layer = new Lines(look, () => {}, () => {}, () => []);
    layer.put('bench', set);
    layer.cover(new Set((scene.built ?? []).map(([x, y]) => `${x}:${y}`)));
    return new BenchLines(layer, ctx);
  },
};
