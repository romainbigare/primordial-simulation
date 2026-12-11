// The long ways of the bench: made-up ways of a few herds over a small map (the scene's `ways`), made into lines by the page's own joining and rounding
// (way-join.ts, through the point of each cell its signs stand at, herd-places.ts `cellPoint`), drawn by the page's own `Lines` layer and carried by the page's own
// riders (riders.ts) on the page's own `Signs` layer, at the real time the bench holds the page's clock at. The riders' places are written twice a second of that clock.
import { AnimalView } from '../../src/animal-view';
import { between } from '../../src/between';
import type { Pass } from '../../src/gpu';
import { cellPoint } from '../../src/herd-places';
import type { LiveFrame } from '../../src/live-pass';
import { Lines, PULSE_LONG, PULSE_SHORT } from '../../src/lines';
import { RIDER_STEP_MS, Riders } from '../../src/riders';
import { Signs } from '../../src/signs';
import { joinWays, chainLines } from '../../src/way-join';
import type { Way } from '../../src/ways';
import { animalIndex } from './herds';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';

/** The squares in view the animal view is told of: the long ways whole. */
const WAYS_SQUARES = 60;
/** The animal view was told play is fast this long before the scene's real time starts, s. */
const LONG_AGO_S = 100;

class BenchWays implements BenchLive {
  private step = -1;
  constructor(private lines: Lines, private signs: Signs, private riders: Riders, private ctx: BenchCtx) {}
  prepare(f: LiveFrame): void {
    this.lines.prepare(f);
    const step = Math.floor(between.live().ms / RIDER_STEP_MS);
    if (step !== this.step) { this.step = step; this.riders.write(); }
    this.signs.prepare(f);
  }
  draw(p: Pass): void { this.lines.draw(p); this.signs.draw(p); }
  moving(): number | null { return null; }
  ready(): boolean { return this.signs.laid(); }
  drop(): void { this.lines.drop(this.ctx.gpu); }
}

export const ways: BenchLayer = {
  name: 'ways',
  programs: ['lines', 'signs'],
  fill(scene, ctx) {
    const s = scene.ways;
    if (!s) return null;
    const list: Way[] = s.edges.map(([from, to, root, perYear]) => ({ from, to, root, perYear }));
    const boxes = new Map((s.cells ?? []).map(([cell, west, north, east, south]) => [cell, { cell, west, north, east, south }]));
    const place = (cell: number): [number, number] => {
      const box = boxes.get(cell) ?? { cell, west: cell % s.across, north: Math.floor(cell / s.across), east: (cell % s.across) + 1, south: Math.floor(cell / s.across) + 1 };
      const { at, home } = cellPoint(box, 0, null, s.across, s.cellM);
      return [ctx.origin[0] + s.at[0] + at[0] * s.cellM + home[0], ctx.origin[1] + s.at[1] + at[1] * s.cellM + home[1]];
    };
    const animal = (_cells: number[], root: number): number => animalIndex(s.animals[root]);
    const built = joinWays(list).flatMap(c => chainLines(c, place, animal));
    const look = new AnimalView();
    look.watch(true, scene.squares ?? WAYS_SQUARES, ctx.clockS - LONG_AGO_S);
    const lines = new Lines(look, () => {}), signs = new Signs(() => {});
    lines.pulse = scene.pulse === 'short' ? PULSE_SHORT : PULSE_LONG;
    lines.put('bench', built);
    signs.setHerds([], ctx.map.cell_m, d => d.home);
    const riders = new Riders(lines, plans => signs.setRiders(plans), look);
    return new BenchWays(lines, signs, riders, ctx);
  },
};
