// The takers' reader (web/src/herds.ts) and the kills' list the shader reads (web/shaders/lib/herd_walks.wgsl): the numbers both write must
// agree. Run after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/herds.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain, ANIMALS } from './kit.mjs';

const shader = readFileSync(new URL('../shaders/lib/herd_walks.wgsl', import.meta.url), 'utf8');
const herds = new Function('ANIMALS', `${['data', 'fields', 'earth', 'between', 'animal-form', 'kills', 'herds'].map(plain).join('\n')}\nreturn { KILLS_MOST, assignKills, readTakers };`)(ANIMALS);

test('the kills\' list is the shader\'s', () => {
  assert.equal(herds.KILLS_MOST, +shader.match(/^const KILLS_MOST = (\d+);/m)[1]);
});

test('the list reads a slot\'s strength and the kills after the lots', () => {
  const words = { cell_words: 6, slot_words: 23, flow_words: 5, kill_words: 4, slots: 8 };
  const out = new DataView(new ArrayBuffer(4 * (1 + 6 + 23 + 1 + 5 + 1 + 4)));
  let at = 0;
  const u = v => out.setUint32(4 * at++, v, true), f = v => out.setFloat32(4 * at++, v, true);
  u(1); u(9); [1, 2, 3, 4].forEach(f); u(1);
  u(3); u(5); [10, 2, 30, 0.5].forEach(f); [0.1, 311, 0.4, -9, 1.5, 2900, 0.98, 0.2, 2.1, 1.1, 0.4, 0.3, 0.5, 900].forEach(f); u(7); f(15.2); f(1.25);
  u(1); [9, 3, 8, 3].forEach(u); f(1.5);
  u(1); [9, 3, 2].forEach(u); f(2.25);
  const t = herds.readTakers(new Uint8Array(out.buffer), words);
  assert.equal(t.cells[0].slots[0].genes.strength, 1.5);
  const s = t.cells[0].slots[0];
  assert.deepEqual([s.cell, s.roamM, s.walkMs, s.forageMs, s.runMs, s.standM, s.perMJ, s.work, s.drinksPerDay, s.restW, s.drinkFrom, s.sprintMs, s.warmMs],
    [9, 2900, 0.98, 0.2, 2.1, 1.1, 0.4, 0.3, 0.5, 900, 7, 15.2, 1.25].map((v, i) => i === 0 || i === 10 ? v : Math.fround(v)));
  assert.deepEqual(t.flows.length, 1);
  assert.deepEqual(t.kills, [{ cell: 9, preyGroup: 3, eaterGroup: 2, members: 2.25 }]);
});

/** A prey slot and an eater slot of one cell of `q` squares (slot rows 1 and 2), the prey that held `was` and holds `is` members, `out` of those
 * that vanish walking away; the hunters stand throughout. */
const killers = (q, [was, is, out], hunters) => [{ row: 1, slot: 1, was, is, out }, { row: 2, slot: 2, was: hunters, is: hunters, out: 0 }];
/** The slots a cell holds and so the group a slot's young start at. */
const GROUPS = 8;
const record = (members, preyGroup = 1) => [{ cell: 9, preyGroup, eaterGroup: 2, members }];

test('the members killed are the first that vanish by no walk, each with a hunter of the same square, never rounded up', () => {
  // 12 prey in 3 squares fell to 4: 8 vanish, 2 of them walked away; 6 hunters (2 in each square) stand.
  const slots = killers(3, [12, 4, 2], 6);
  const at = herds.assignKills(9, 3, record(3.0), slots, 0, 99, GROUPS);
  assert.equal(at.pairs.length, 3);
  // 4 prey stood in each square: ranks 0 and 1 of the first square stay, rank 0 of the others, and rank 1 of the others walked away, so the
  // killed are ranks 2 and 3 of each square.
  for (const k of at.pairs) {
    assert.ok(k.preyRank >= 2 && k.preyRank < 4, `prey rank ${k.preyRank} of square ${k.square}`);
    assert.ok(k.hunterRank < 2, 'a hunter of the square');
  }
  const ranks = new Set(at.pairs.map(k => `${k.square}:${k.preyRank}`));
  assert.equal(ranks.size, at.pairs.length, 'no prey is killed twice');
  // Never more than the members of the record, and a fraction is drawn: over many months its mean is the fraction.
  let sum = 0;
  for (let month = 0; month < 400; month++) sum += herds.assignKills(9, 3, record(0.3), slots, month, 99, GROUPS).pairs.length;
  assert.ok(Math.abs(sum / 400 - 0.3) < 0.08, `a mean of ${sum / 400} kills for 0.3`);
  assert.equal(herds.assignKills(9, 3, record(3.0), slots, 0, 2, GROUPS).pairs.length, 2, 'no more than the most');
});

test('young prey are killed before adults and the killed young are the first killed', () => {
  const slots = killers(3, [12, 4, 2], 6);
  const records = [...record(2.0, 1), ...record(2.0, 1 + GROUPS)];
  const at = herds.assignKills(9, 3, records, slots, 0, 99, GROUPS);
  assert.equal(at.pairs.length, 4);
  assert.equal(at.pairs.filter(k => k.young).length, 2, 'the young kill of the record of the young');
  // In each square the young killed take the first killed ranks: the count of young killed is what the table says.
  for (let j = 0; j < 3; j++) {
    const ofSquare = at.pairs.filter(k => k.square === j).sort((a, b) => a.preyRank - b.preyRank);
    const young = at.killedYoung.get(1)[j];
    assert.deepEqual(ofSquare.map(k => k.young), ofSquare.map((_, r) => r < young), `square ${j}: the young are the first ranks`);
  }
});

test('no more kills than prey that vanish or hunters that stand', () => {
  assert.equal(herds.assignKills(9, 3, record(50), killers(3, [12, 4, 2], 6), 0, 99, GROUPS).pairs.length, 6, 'six of the eight that vanish: two walked');
  assert.equal(herds.assignKills(9, 3, record(50), killers(3, [12, 4, 2], 1), 0, 99, GROUPS).pairs.length, 1, 'one hunter');
  assert.equal(herds.assignKills(9, 3, record(5), killers(3, [4, 12, 0], 6), 0, 99, GROUPS).pairs.length, 0, 'the slot grew: none vanish');
});
