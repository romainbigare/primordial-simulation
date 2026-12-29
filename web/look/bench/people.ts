// The made-up month's people use the page's ordinary live sprite rows.
import { AnimalView } from '../../src/animal-view';
import { PeopleSource } from '../../src/source-people';
import { animalIndex } from './herds';
import type { BenchCtx } from './layers';
import type { PeopleScene } from './scene';

/** The phone scene's regularly spaced crowd and the people explicitly in its plan. */
export function peopleOf(plan: PeopleScene): PeopleScene['people'] {
  const crowd: PeopleScene['people'] = Array.from({ length: plan.crowd ?? 0 }, (_, i) => ({
    id: 1000 + i, lengthM: 1.62, acts: [{
      name: 'walk', animal: 'human-woman', startS: 0, at: [(i % 20 - 10) * 1.75, (Math.floor(i / 20) - 5) * 2.6],
      velocity: [1.2, 0], heading: 0, stride: 1.62 * 0.9 / 1.75, phase: (i % 7) / 7,
    }],
  }));
  return [...plan.people, ...crowd];
}

/** The day and the animals share one sprite store, row table and pass. */
export function peopleSource(plan: PeopleScene, ctx: BenchCtx, squares: number): PeopleSource {
  const view = new AnimalView();
  view.watch(plan.fast ?? false, squares, ctx.clockS);
  return new PeopleSource({
    people: plan.people.map(p => ({ ...p, acts: p.acts.map(a => ({ ...a, animal: animalIndex(a.animal) })) })),
    parts: plan.parts.map(p => ({ ...p, animal: animalIndex(p.animal) })),
  }, ctx.origin, ctx.map.cell_m, ctx.clockS, view);
}
