// The takers' reader (web/src/herds.ts) and the kills' list the walk plays (web/src/kills.ts). Run after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/herds.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, ANIMALS } from './kit.mjs';

const herds = new Function('ANIMALS', `${['layout', 'data', 'fields', 'earth', 'between', 'map-camera', 'live-lod', 'animal-form', 'seed', 'kills', 'herds'].map(plain).join('\n')}\nreturn { assignKills, readTakers, HERD_CELL, HERD_SLOT, HERD_FLOW, HERD_KILL, HERD_CELL_WORDS, HERD_SLOT_WORDS, HERD_FLOW_WORDS, HERD_KILL_WORDS };`)(ANIMALS);

test('the list reads a slot\'s strength and the kills after the lots', () => {
  // Each record's words are set by the names the core writes them under (the generated layout), so a swap of two words in the
  // layout would still be read as the page names them; the list's own order (counts between the records) is this test's.
  const { HERD_CELL: C, HERD_SLOT: S, HERD_FLOW: F, HERD_KILL: K } = herds;
  const out = new DataView(new ArrayBuffer(4 * (1 + herds.HERD_CELL_WORDS + herds.HERD_SLOT_WORDS + 1 + herds.HERD_FLOW_WORDS + 1 + herds.HERD_KILL_WORDS)));
  let at = 0;
  /** A record of `size` words at the list's place `at`, its words by place: [place, value, 'u' or 'f']. */
  const record = (size, words) => { for (const [place, v, kind] of words) (kind === 'u' ? out.setUint32 : out.setFloat32).call(out, 4 * (at + place), v, true); at += size; };
  const count = n => out.setUint32(4 * at++, n, true);
  count(1);
  record(herds.HERD_CELL_WORDS, [[C.cell, 9, 'u'], [C.west, 1, 'f'], [C.north, 2, 'f'], [C.east, 3, 'f'], [C.south, 4, 'f'], [C.slots, 1, 'u']]);
  record(herds.HERD_SLOT_WORDS, [[S.slot, 3, 'u'], [S.root, 5, 'u'], [S.adults, 10, 'f'], [S.young, 2, 'f'], [S.adultKg, 30, 'f'], [S.youngKg, 0.5, 'f'],
    [S.reach, 0.1, 'f'], [S.keep, 311, 'f'], [S.coat, 0.4, 'f'], [S.enzyme, -9, 'f'], [S.strength, 1.5, 'f'], [S.roamM, 2900, 'f'], [S.walkMs, 0.98, 'f'],
    [S.forageMs, 0.2, 'f'], [S.standM, 1.1, 'f'], [S.perMJ, 0.4, 'f'], [S.work, 0.3, 'f'], [S.drinksPerDay, 0.5, 'f'], [S.restW, 900, 'f'], [S.sprintMs, 15.2, 'f'], [S.warmMs, 1.25, 'f']]);
  count(1);
  record(herds.HERD_FLOW_WORDS, [[F.from, 9, 'u'], [F.fromSlot, 3, 'u'], [F.to, 8, 'u'], [F.toSlot, 3, 'u'], [F.members, 1.5, 'f']]);
  count(1);
  record(herds.HERD_KILL_WORDS, [[K.cell, 9, 'u'], [K.preyGroup, 3, 'u'], [K.eaterGroup, 2, 'u'], [K.members, 2.25, 'f']]);
  const t = herds.readTakers(new Uint8Array(out.buffer));
  assert.equal(t.cells[0].slots[0].genes.strength, 1.5);
  const s = t.cells[0].slots[0];
  assert.deepEqual([s.cell, s.roamM, s.walkMs, s.forageMs, s.standM, s.perMJ, s.work, s.drinksPerDay, s.restW, s.sprintMs, s.warmMs],
    [9, 2900, 0.98, 0.2, 1.1, 0.4, 0.3, 0.5, 900, 15.2, 1.25].map((v, i) => i === 0 ? v : Math.fround(v)));
  assert.deepEqual(t.flows.length, 1);
  assert.deepEqual(t.kills, [{ cell: 9, preyGroup: 3, eaterGroup: 2, members: 2.25 }]);
});

test('a list is read once, whoever asks for it', () => {
  const list = new Uint8Array(new Uint32Array([0]).buffer);
  assert.equal(herds.readTakers(list), herds.readTakers(list));
  assert.notEqual(herds.readTakers(list), herds.readTakers(new Uint8Array(list)));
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
  assert.equal(at.length, 3);
  // 4 prey stood in each square: ranks 0 and 1 of the first square stay, rank 0 of the others, and rank 1 of the others walked away, so the
  // killed are ranks 2 and 3 of each square.
  for (const k of at) {
    assert.ok(k.preyRank >= 2 && k.preyRank < 4, `prey rank ${k.preyRank} of square ${k.square}`);
    assert.ok(k.hunterRank < 2, 'a hunter of the square');
  }
  const ranks = new Set(at.map(k => `${k.square}:${k.preyRank}`));
  assert.equal(ranks.size, at.length, 'no prey is killed twice');
  // Never more than the members of the record, and a fraction is drawn: over many months its mean is the fraction.
  let sum = 0;
  for (let month = 0; month < 400; month++) sum += herds.assignKills(9, 3, record(0.3), slots, month, 99, GROUPS).length;
  assert.ok(Math.abs(sum / 400 - 0.3) < 0.08, `a mean of ${sum / 400} kills for 0.3`);
  assert.equal(herds.assignKills(9, 3, record(3.0), slots, 0, 2, GROUPS).length, 2, 'no more than the most');
});

test('no more kills than prey that vanish or hunters that stand', () => {
  assert.equal(herds.assignKills(9, 3, record(50), killers(3, [12, 4, 2], 6), 0, 99, GROUPS).length, 6, 'six of the eight that vanish: two walked');
  assert.equal(herds.assignKills(9, 3, record(50), killers(3, [12, 4, 2], 1), 0, 99, GROUPS).length, 1, 'one hunter');
  assert.equal(herds.assignKills(9, 3, record(5), killers(3, [4, 12, 0], 6), 0, 99, GROUPS).length, 0, 'the slot grew: none vanish');
});
