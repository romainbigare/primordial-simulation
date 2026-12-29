// The made-up month's people use the page's ordinary live sprite rows.
import { PeopleSource } from '../../src/source-people';
import { animalIndex } from './herds';
import { BenchLayer } from './layers';
import { Members } from './members';

export const people: BenchLayer = {
  name: 'people', programs: ['members'],
  fill(scene, ctx) {
    if (!scene.people) return null;
    const plan = scene.people;
    return new Members(ctx, [new PeopleSource({
      people: plan.people.map(p => ({ ...p, acts: p.acts.map(a => ({ ...a, animal: animalIndex(a.animal) })) })),
      parts: plan.parts.map(p => ({ ...p, animal: animalIndex(p.animal) })),
    }, ctx.origin, ctx.map.cell_m, ctx.clockS)], null);
  },
};
