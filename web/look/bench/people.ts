// The made-up month's people use the page's ordinary live sprite rows.
import { AnimalView } from '../../src/animal-view';
import { PeopleSource } from '../../src/source-people';
import { animalIndex } from './herds';
import { BenchLayer } from './layers';
import { Members } from './members';
import type { PeopleScene } from './scene';

/** The phone scene's regularly spaced crowd and the people explicitly in its plan. */
export function peopleOf(plan: PeopleScene): PeopleScene['people'] {
  const crowd: PeopleScene['people'] = Array.from({ length: plan.crowd ?? 0 }, (_, i) => ({
    id: 1000 + i, lengthM: 1.62, acts: [{ name: 'stand', animal: 'human-woman', startS: 0, at: [(i % 20 - 10) * 3, (Math.floor(i / 20) - 5) * 3], velocity: [0, 0], heading: 0, stride: 1, phase: 0 }],
  }));
  return [...plan.people, ...crowd];
}

export const people: BenchLayer = {
  name: 'people', programs: ['members'],
  fill(scene, ctx) {
    if (!scene.people) return null;
    const plan = scene.people, view = new AnimalView();
    view.watch(plan.fast ?? false, scene.squares ?? 4, ctx.clockS);
    return new Members(ctx, [new PeopleSource({
      people: peopleOf(plan).map(p => ({ ...p, acts: p.acts.map(a => ({ ...a, animal: animalIndex(a.animal) })) })),
      parts: plan.parts.map(p => ({ ...p, animal: animalIndex(p.animal) })),
    }, ctx.origin, ctx.map.cell_m, ctx.clockS, view)], null);
  },
};
