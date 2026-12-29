// The signs' layer of the bench (signs.wgsl): the page's own `Signs` layer (src/signs.ts), laid out by the page's own rule (herd-layout.ts)
// from the scene's herds, and drawn over the still ground at the real time the bench holds the page's clock at. A scene's signs of style
// badge and ring are made-up herds (a ring's has a stub in place of a group).
import type { Herd } from '../../src/herd-places';
import type { LiveFrame, LiveNeed } from '../../src/live-pass';
import type { Pass } from '../../src/gpu';
import { PEOPLE_MONTH_S } from '../../src/source-people';
import { Signs } from '../../src/signs';
import type { WalkGroup } from '../../src/walk/walk-group';
import { animalIndex } from './herds';
import { BenchCtx, BenchLayer, BenchLive, STEP_MS } from './layers';
import type { PeopleScene, Scene, SignScene } from './scene';

/** A badge's herd is a body this long, m (shorter than a pixel at every view the bench shows), and a ring's herd has a group (a stub: the layout only asks whether there is one). */
const HERD_LENGTH_M = 0.001;

/** The signs layer: the page's `Signs`, given the scene's herds once. */
class BenchSigns implements BenchLive {
  readonly name = 'signs' as const;
  private month = -1;
  constructor(private signs: Signs, private plan?: { people: PeopleScene['people']; herd: Herd; all: Herd[]; ctx: BenchCtx }) {}
  frame(f: LiveFrame): LiveNeed {
    if (this.plan) {
      const { people, herd, all, ctx } = this.plan;
      const month = Math.max(0, Math.floor((f.moment.ms / 1000 - ctx.clockS) / PEOPLE_MONTH_S));
      if (month !== this.month) {
        this.month = month;
        const members = people.filter(p => (p.startMonth ?? 0) <= month && month < (p.endMonth ?? Infinity)).length;
        this.signs.setHerds(members ? [...all, { ...herd, members }] : all, ctx.map.cell_m, d => d.home);
      }
    }
    return this.signs.frame(f);
  }
  above(p: Pass): void { this.signs.above(p); }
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
    const people = scene.people?.people;
    if (!scene.signs?.length && !people?.length) return null;
    const layer = new Signs(() => {}, () => STEP_MS), cellM = ctx.map.cell_m, places = placesOf(scene, ctx);
    if (people?.length) places.push({ s: { animal: 'human-woman', members: people.length, at: [0, 0] }, at: ctx.origin, radius: 0 });
    const herds: Herd[] = places.map(({ s, at, radius }, cell) => ({
      cell, sx: 0, sy: 0, members: s.members, animal: animalIndex(s.animal), length: HERD_LENGTH_M, home: at, radius, ways: { range: radius },
      group: s.style === 'ring' ? ({} as WalkGroup) : null,
    }));
    layer.chosen = scene.chosen ? animalIndex(scene.chosen) : -1;
    if (people?.length) {
      const herd = herds.pop()!;
      // Let the regular zoom layout fade the badge over the bodies. Fast gear keeps the badge.
      if (!scene.people?.fast) {
        herd.group = {} as WalkGroup;
        herd.length = Math.max(...people.map(p => p.lengthM));
      }
      return new BenchSigns(layer, { people, herd, all: herds, ctx });
    }
    layer.setHerds(herds, cellM, d => d.home);
    return new BenchSigns(layer);
  },
};
