// A kind too small to be seen on the map has no bodies (web/src/animal-form.ts `drawnKind`, herds.ts `slotTable`): no slot, no group, no
// kill's scene, no sign; it changes nothing of the others. Run after `npx tsc -p .`: `node --test test/drawn-kinds.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkOf } from './kit.mjs';

const walk = walkOf();
const CELL_M = 2000, NOW = 100;
/** A slot of takers of one cell: slot `n` of `adults` members of `kg` kg of strength `strength`. */
const slot = (n, adults, kg, strength = -0.5) => ({ cell: 0, slot: n, root: n, adults, young: 0, adultKg: kg, youngKg: kg / 2,
  genes: { reach: -0.5, keep: 311, coat: 0.5, enzyme: -6.5, strength }, roamM: 600, walkMs: 1.2, forageMs: 0.1, standM: 0.5, perMJ: 3, work: 0.08, drinksPerDay: 1, sprintMs: 9, restW: 50, warmMs: 1.2 });
const takers = (slots, kills = []) => ({ cells: [{ cell: 0, west: 0, north: 0, east: 1, south: 1, slots }], flows: [], kills });
const MICE = n => slot(0, n, 0.03), DEER = n => slot(1, n, 60), HUNTERS = n => slot(2, n, 60, 1.5);
const table = (before, after) => walk.drain(walk.slotTable(before && before.cells, after, 1, 8, 0, CELL_M, new walk.WayIndex(() => null), walk.holes, 0));

/** Every body of the view's groups of takers `t`, by its group's slot and place: its motion key at `NOW`. */
function bodies(t) {
  const made = walk.timetableFor(new Uint8Array(1), null, t, 1, 8, 0, CELL_M, walk.OPEN_NAV, NOW);
  const out = [];
  for (const g of made.look([0, 0, CELL_M, CELL_M], 0, Infinity, Infinity)) {
    assert.ok(g.settle(NOW));
    for (let rank = g.ranks[0]; rank < g.ranks[0] + g.census.most; rank++) out.push([g.slot, g.spec.index, rank, g.keyOf(rank, NOW)]);
  }
  return out;
}

test('a cell of mice and deer shows the same deer, body for body, as a cell of deer alone, and no mouse', () => {
  const both = bodies(takers([MICE(124000), DEER(435)])), alone = bodies(takers([DEER(435)]));
  assert.ok(alone.length === 435);
  assert.deepEqual(both, alone);
});

test('a kill of prey that is not drawn takes none of the places a cell has for shown kills', () => {
  const before = takers([MICE(5000), DEER(100), HUNTERS(40)]);
  const after = takers([MICE(1000), DEER(80), HUNTERS(40)], [{ cell: 0, preyGroup: 0, eaterGroup: 2, members: 100 }, { cell: 0, preyGroup: 1, eaterGroup: 2, members: 12 }]);
  const kills = table(before, after).kills;
  assert.equal(kills.length, 8);
  assert.ok(kills.every(k => k.preyRow === 1 && k.hunterRow === 2));
});

test('a hunter sizes its pack by all the prey of its cell, drawn or not', () => {
  const t = table(null, takers([MICE(5000), slot(1, 10, 2, 1)]));
  const [hunter] = t.slots;
  assert.equal(t.slots.length, 1);
  assert.equal(hunter.preyKg, 0.03);
});

test('a kind too small to be seen has no sign either', () => {
  const herds = walk.coarseHerds(takers([MICE(5000), DEER(100)]).cells, null, 1, CELL_M);
  assert.equal(herds.reduce((n, d) => n + d.members, 0), 100);
});
