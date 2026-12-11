// The signs' layer of the bench (signs.wgsl): the page's own `Signs` layer (src/signs.ts), laid out by the page's own rule (herd-layout.ts)
// from the scene's herds, and drawn over the still ground at the real time the bench holds the page's clock at. A scene's signs of style
// badge and ring are made-up herds (a ring's has a stub in place of a group); a rider is put as it is (`Signs.setRiders`).
import type { Herd } from '../../src/herd-places';
import type { LiveFrame } from '../../src/live-pass';
import { SIGN_RIDER } from '../../src/layout';
import type { Pass } from '../../src/gpu';
import { Signs } from '../../src/signs';
import type { WalkGroup } from '../../src/walk/walk-group';
import { animalIndex } from './herds';
import type { BenchCtx, BenchLayer, BenchLive } from './layers';
import type { Scene, SignScene } from './scene';

/** A badge's herd is a body this long, m (shorter than a pixel at every view the bench shows), and a ring's herd has a group (a stub: the layout only asks whether there is one). */
const HERD_LENGTH_M = 0.001;

/** The signs layer: the page's `Signs`, given the scene's herds once and its riders. */
class BenchSigns implements BenchLive {
  constructor(private signs: Signs) {}
  prepare(f: LiveFrame): void { this.signs.prepare(f); }
  draw(p: Pass): void { this.signs.draw(p); }
  moving(): number | null { return null; }
  ready(): boolean { return this.signs.laid(); }
}

/** The signs of `scene`, in metres from the map's corner: `signsUnit` px puts them where the camera's middle and `mpp` say. */
function placesOf(scene: Scene, ctx: BenchCtx): { s: SignScene; at: [number, number]; radius: number }[] {
  const k = scene.signsUnit === 'px' ? scene.camera.mpp : 1;
  return (scene.signs ?? []).map(s => ({ s, at: [ctx.origin[0] + s.at[0] * k, ctx.origin[1] + s.at[1] * k], radius: (s.radius ?? 0) * k }));
}

export const signs: BenchLayer = {
  name: 'signs',
  programs: ['signs'],
  fill(scene, ctx) {
    if (!scene.signs?.length) return null;
    const layer = new Signs(() => {}, () => false), cellM = ctx.map.cell_m, places = placesOf(scene, ctx);
    const herds: Herd[] = places.filter(p => p.s.style !== 'rider').map(({ s, at, radius }) => ({
      sx: 0, sy: 0, members: s.members, animal: animalIndex(s.animal), length: HERD_LENGTH_M, home: at, radius, ways: { range: radius },
      group: s.style === 'ring' ? ({} as WalkGroup) : null,
    }));
    layer.chosen = scene.chosen ? animalIndex(scene.chosen) : -1;
    layer.setHerds(herds, cellM, d => d.home);
    layer.setRiders(places.filter(p => p.s.style === 'rider').map(({ s, at }) => ({ animal: animalIndex(s.animal), style: SIGN_RIDER, members: s.members, x: at[0], y: at[1], radius: 0, lead: null as unknown as Herd })));
    return new BenchSigns(layer);
  },
};
