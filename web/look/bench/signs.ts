// The signs' layer of the bench (signs.wgsl): the page's own `Signs` layer (src/signs.ts), laid out by the page's own rule (herd-layout.ts)
// from the scene's herds, and drawn over the still ground at the real time the bench holds the page's clock at. A scene's signs of style
// badge and ring are made-up herds (a ring's has a stub in place of a group).
import type { Herd } from '../../src/herd-places';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import type { Pass } from '../../src/gpu';
import { Signs } from '../../src/signs';
import type { WalkGroup } from '../../src/walk/walk-group';
import { animalIndex } from './herds';
import { BenchCtx, BenchLayer, BenchLive, STEP_MS } from './layers';
import type { Scene, SignScene } from './scene';

/** A badge's herd is a body this long, m (shorter than a pixel at every view the bench shows), and a ring's herd has a group (a stub: the layout only asks whether there is one). */
const HERD_LENGTH_M = 0.001;

/** The signs layer: the page's `Signs`, given the scene's herds once. */
class BenchSigns implements BenchLive {
  constructor(private signs: Signs, private start?: { time: number; herds: Herd[]; cellM: number }) {}
  frame(f: LiveFrame): LiveNeed {
    if (this.start && f.moment.ms / 1000 >= this.start.time) {
      this.signs.setHerds(this.start.herds, this.start.cellM, d => d.home);
      this.start = undefined;
    }
    return this.signs.frame(f);
  }
  draw(p: Pass): void { this.signs.draw(p); }
  ready(): boolean { return !!this.start || this.signs.laid(); }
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
    if (!scene.signs?.length && !scene.people?.fast) return null;
    const layer = new Signs(() => {}, () => STEP_MS), cellM = ctx.map.cell_m, places = placesOf(scene, ctx);
    if (scene.people?.fast) places.push({ s: { animal: 'human-woman', members: scene.people.people.length + (scene.people.crowd ?? 0), at: [0, 0] }, at: ctx.origin, radius: 0 });
    const herds: Herd[] = places.map(({ s, at, radius }, cell) => ({
      cell, sx: 0, sy: 0, members: s.members, animal: animalIndex(s.animal), length: HERD_LENGTH_M, home: at, radius, ways: { range: radius },
      group: s.style === 'ring' ? ({} as WalkGroup) : null,
    }));
    layer.chosen = scene.chosen ? animalIndex(scene.chosen) : -1;
    if (scene.people?.fast) return new BenchSigns(layer, { time: ctx.clockS, herds, cellM });
    layer.setHerds(herds, cellM, d => d.home);
    return new BenchSigns(layer);
  },
};
