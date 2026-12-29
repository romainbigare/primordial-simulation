// The made-up month's people use the page's ordinary live sprite rows.
import { AnimalView } from '../../src/animal-view';
import { PeopleSource } from '../../src/source-people';
import { animalIndex } from './herds';
import type { BenchCtx } from './layers';
import type { PeopleScene } from './scene';

/** The phone scene's regularly spaced crowd and the people explicitly in its plan. */
export function peopleOf(plan: PeopleScene): PeopleScene['people'] {
  const crowd: PeopleScene['people'] = Array.from({ length: plan.crowd ?? 0 }, (_, i) => ({
    id: 1000 + i, lengthM: 1.62, acts: [{ name: 'stand', animal: 'human-woman', startS: 0, at: [(i % 20 - 10) * 3, (Math.floor(i / 20) - 5) * 3], velocity: [0, 0], heading: 0, stride: 1, phase: 0 }],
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
