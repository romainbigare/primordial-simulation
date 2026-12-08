// The takers' table the page hands the GPU (web/src/herds.ts) and the shader that reads it (web/shaders/lib/herd_marks.wgsl): the
// numbers both write must agree. Run after `npx tsc -p .` (`npm run build` deletes the compiled modules): `node --test test/herds.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain, ANIMALS } from './kit.mjs';

const shader = ['herd_marks', 'herd_walks'].map(f => readFileSync(new URL(`../shaders/lib/${f}.wgsl`, import.meta.url), 'utf8')).join('\n');
/** The integer a WGSL `const NAME = <integer>;` declares. */
const wgsl = name => {
  const m = shader.match(new RegExp(`^const ${name} = (\\d+);`, 'm'));
  assert.ok(m, `lib/herd_marks.wgsl and herd_walks.wgsl declare no integer const ${name}`);
  return +m[1];
};
const walkers = readFileSync(new URL('../shaders/members.wgsl', import.meta.url), 'utf8');
const walkersConst = name => +walkers.match(new RegExp(`^const ${name} = (\\d+);`, 'm'))[1];
const herds = new Function('ANIMALS', `${['data', 'fields', 'earth', 'between', 'animal-form', 'kills', 'herd-ground', 'herd-way', 'herds'].map(plain).join('\n')}\nreturn { WINDOW, SLOTS, SLOT_TEXELS, SITES_SIDE, WALKERS_MOST, KILLS_MOST, HERDS_LISTED, assignKills, WALKER_SQUARE_BITS, WALKER_SLOT_BITS, edgeCode, readTakers, slotTable, windowOf };`)(ANIMALS);

test('the squares, slots and texels of the table are the shader\'s', () => {
  assert.equal(herds.WINDOW, wgsl('WINDOW'));
  assert.equal(herds.SLOTS, wgsl('SLOTS'));
  assert.equal(herds.SLOT_TEXELS, wgsl('SLOT_TEXELS'));
});

test('the kills\' list is the shader\'s', () => {
  assert.equal(herds.KILLS_MOST, wgsl('KILLS_MOST'));
  assert.ok(herds.WINDOW * herds.WINDOW * (herds.KILLS_MOST / herds.WINDOW ** 2 | 0) <= herds.KILLS_MOST);
  assert.match(shader, new RegExp(`items: array<vec4u, KILLS_MOST>`));
});

test('the uniform of the takers\' table fits the 16 KB every WebGL2 card holds', () => {
  assert.ok(herds.WINDOW * herds.WINDOW * herds.SLOTS * herds.SLOT_TEXELS * 16 + 5 * 16 <= 16384);
});

test('the herds\' list is the shader\'s and fits the 16 KB every WebGL2 card holds', () => {
  assert.equal(herds.HERDS_LISTED, wgsl('HERDS_LISTED'));
  assert.ok(2 * 16 + herds.WINDOW * herds.WINDOW * herds.SLOTS * 16 + 2 * 4 * herds.HERDS_LISTED <= 16384);
});

test('the walkers\' word and list are the shader\'s', () => {
  assert.equal(herds.WALKERS_MOST, walkersConst('WALKERS_MOST'));
  assert.equal(herds.WALKER_SQUARE_BITS, walkersConst('WALKER_SQUARE_BITS'));
  assert.equal(herds.WALKER_SLOT_BITS, walkersConst('WALKER_SLOT_BITS'));
  assert.ok(herds.WINDOW * herds.WINDOW <= 1 << herds.WALKER_SQUARE_BITS && herds.SLOTS <= 1 << herds.WALKER_SLOT_BITS);
  assert.match(walkers, new RegExp(`array<vec4u, ${herds.WALKERS_MOST / 4}>`));
});

test('the list reads a slot\'s strength and the kills after the lots', () => {
  const words = { cell_words: 6, slot_words: 21, flow_words: 5, kill_words: 4, slots: 8 };
  const out = new DataView(new ArrayBuffer(4 * (1 + 6 + 21 + 1 + 5 + 1 + 4)));
  let at = 0;
  const u = v => out.setUint32(4 * at++, v, true), f = v => out.setFloat32(4 * at++, v, true);
  u(1); u(9); [1, 2, 3, 4].forEach(f); u(1);
  u(3); u(5); [10, 2, 30, 0.5].forEach(f); [0.1, 311, 0.4, -9, 1.5, 2900, 0.98, 0.2, 2.1, 1.1, 0.4, 0.3, 0.5, 900].forEach(f); u(7);
  u(1); [9, 3, 8, 3].forEach(u); f(1.5);
  u(1); [9, 3, 2].forEach(u); f(2.25);
  const t = herds.readTakers(new Uint8Array(out.buffer), words);
  assert.equal(t.cells[0].slots[0].genes.strength, 1.5);
  const s = t.cells[0].slots[0];
  assert.deepEqual([s.cell, s.roamM, s.walkMs, s.forageMs, s.runMs, s.standM, s.perMJ, s.work, s.drinksPerDay, s.restW, s.drinkFrom],
    [9, 2900, 0.98, 0.2, 2.1, 1.1, 0.4, 0.3, 0.5, 900, 7].map((v, i) => i === 0 || i === 10 ? v : Math.fround(v)));
  assert.deepEqual(t.flows.length, 1);
  assert.deepEqual(t.kills, [{ cell: 9, preyGroup: 3, eaterGroup: 2, members: 2.25 }]);
});

/** A cell of takers: one slot of `adults` members of the starting kind `slot`. */
const cell = (id, [west, north, east, south], slots) => ({ cell: id, west, north, east, south, slots: slots.map(([slot, adults]) => ({ slot, root: slot, adults, young: 0, adultKg: 30, youngKg: 0, genes: { reach: 0, keep: 311, coat: 0.5, enzyme: -7, strength: -0.5 }, roamM: 10 ** 2.9, walkMs: 1 })) });
const W = 4, H = 4, SLOTS = 8;
/** The texel `t` of the slot `slot` of the square (x, y) of a table. */
const texel = (table, x, y, slot, t) => [...table.subarray((((y * SLOTS + slot) * W + x) * herds.SLOT_TEXELS + t) * 4, (((y * SLOTS + slot) * W + x) * herds.SLOT_TEXELS + t + 1) * 4)];

test('members that walked over an edge are the first born where they came and the first to die where they left', () => {
  // Cell 1 (square 1,0) lost 4 of 10 members and cell 2 (square 1,1), south of it, gained 5 of 3 to 8; 3.7 landed.
  const a = cell(1, [1, 0, 2, 1], [[2, 10]]), b = cell(2, [1, 1, 2, 2], [[2, 3]]);
  const table = herds.slotTable([a, b], { cells: [cell(1, [1, 0, 2, 1], [[2, 6]]), cell(2, [1, 1, 2, 2], [[2, 8]])], flows: [{ from: 1, fromSlot: 2, to: 2, toSlot: 2, members: 3.7 }], kills: [] }, W, H, SLOTS, 0, 2000).table;
  // North cell: 4 died, 3 of them walked south, by the cell's south edge: code 3 + 4 x its row 1.
  assert.deepEqual(texel(table, 1, 0, 2, 0), [10, 6, 0, 0]);
  assert.deepEqual(texel(table, 1, 0, 2, 3), [0, 3, 0, 7]);
  // South cell: 5 were born, the 3 landed came, by its north edge: code 1 + 4 x its row 1.
  assert.deepEqual(texel(table, 1, 1, 2, 0), [3, 8, 0, 0]);
  assert.deepEqual(texel(table, 1, 1, 2, 3), [3, 0, 5, 0]);
});

test('no member walks where the world is shown at once, or where the slot did not grow and shrink by the lot', () => {
  const after = { cells: [cell(1, [1, 0, 2, 1], [[2, 6]]), cell(2, [1, 1, 2, 2], [[2, 8]])], flows: [{ from: 1, fromSlot: 2, to: 2, toSlot: 2, members: 3.7 }], kills: [] };
  assert.deepEqual(texel(herds.slotTable(null, after, W, H, SLOTS, 0, 2000).table, 1, 1, 2, 3), [0, 0, 0, 0]);
  // The lot is larger than the members the slot gained: only those it gained came.
  const small = herds.slotTable([cell(1, [1, 0, 2, 1], [[2, 10]]), cell(2, [1, 1, 2, 2], [[2, 7]])], after, W, H, SLOTS, 0, 2000).table;
  assert.deepEqual(texel(small, 1, 1, 2, 3), [1, 0, 5, 0]);
  assert.deepEqual(texel(small, 1, 0, 2, 3), [0, 3, 0, 7]);
});

test('a slot that did not exist before, or does not after, walks too: all its members came, or all went', () => {
  const a = cell(1, [1, 0, 2, 1], [[2, 5]]), b = cell(2, [1, 1, 2, 2], [[4, 1]]);
  const table = herds.slotTable([a, b], { cells: [cell(1, [1, 0, 2, 1], []), cell(2, [1, 1, 2, 2], [[4, 1], [3, 5]])], flows: [{ from: 1, fromSlot: 2, to: 2, toSlot: 3, members: 5 }], kills: [] }, W, H, SLOTS, 0, 2000).table;
  assert.deepEqual(texel(table, 1, 0, 2, 3), [0, 5, 0, 7]);
  assert.deepEqual(texel(table, 1, 1, 3, 3), [5, 0, 5, 0]);
});

test('a cell of several squares splits those that walked as it splits its members, square by square', () => {
  // A cell of 2 x 2 squares gains 6 of 4 to 10; 5 walked in: member r stands in square r mod 4.
  const big = cell(1, [0, 0, 2, 2], [[2, 4]]), far = cell(2, [2, 0, 3, 1], [[2, 9]]);
  const table = herds.slotTable([big, far], { cells: [cell(1, [0, 0, 2, 2], [[2, 10]]), cell(2, [2, 0, 3, 1], [[2, 9]])], flows: [{ from: 2, fromSlot: 2, to: 1, toSlot: 2, members: 5 }], kills: [] }, W, H, SLOTS, 0, 2000).table;
  const came = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => texel(table, x, y, 2, 3)[0]);
  assert.deepEqual(came, [2, 1, 1, 1]);
  assert.equal(came.reduce((s, n) => s + n, 0), 5);
  // The edge is the east side, 2 columns from the west.
  assert.equal(texel(table, 0, 0, 2, 3)[2], 2 + 4 * 2);
});

test('the walkers of a window are listed square by square, as many as the list holds, and the rest are left to be born', () => {
  const a = cell(1, [1, 1, 2, 2], [[2, 9000]]), b = cell(2, [1, 2, 2, 3], [[2, 0]]);
  const table = herds.slotTable([a, b], { cells: [cell(1, [1, 1, 2, 2], [[2, 0]]), cell(2, [1, 2, 2, 3], [[2, 9000]])], flows: [{ from: 1, fromSlot: 2, to: 2, toSlot: 2, members: 9000 }], kills: [] }, W, H, SLOTS, 0, 2000);
  const near = herds.windowOf(table, W, H, SLOTS, 0, 0, 3, 3);
  assert.equal(near.count, herds.WALKERS_MOST);
  const row = herds.SLOT_TEXELS * 4;
  // The square (1, 1) of the map is the window's (1, 1): its slot 2 lists all it holds, the square (1, 2) the rest.
  assert.equal(near.slots[((1 * herds.WINDOW + 1) * SLOTS + 2) * row + 3 * 4 + 1], herds.WALKERS_MOST);
  assert.equal(near.slots[((2 * herds.WINDOW + 1) * SLOTS + 2) * row + 3 * 4 + 0], 0);
  // The first word: square 1 + WINDOW, slot 2, went (bit 8), place 0.
  assert.equal(near.walkers[0], (1 + herds.WINDOW) | 2 << herds.WALKER_SQUARE_BITS | 1 << (herds.WALKER_SQUARE_BITS + herds.WALKER_SLOT_BITS));
  assert.equal(near.walkers[herds.WALKERS_MOST - 1] >>> (herds.WALKER_SQUARE_BITS + herds.WALKER_SLOT_BITS + 1), herds.WALKERS_MOST - 1);
});

/** `site_of` of lib/herd_marks.wgsl turned back, for the site cell (x, y) of square `sq`'s sites (`m` to a side): the slot and the herd's rank. */
function herdAt(h, m, local) {
  const stride = (h & 2047) * 2 + 1, start = (h >> 11) & 4095, g = (Math.imul(stride, local[0] + m * local[1]) + start) & (m * m - 1), each = m * m / herds.SLOTS;
  return { slot: Math.floor(g / each), rank: g % each };
}
/** `site_of` of the same file, step by step. */
function siteOf(h, m, slot, rank) {
  const stride = ((h & 2047) * 2 + 1) >>> 0, start = (h >> 11) & 4095;
  let inverse = stride;
  for (let k = 0; k < 5; k++) inverse = Math.imul(inverse, (2 - Math.imul(stride, inverse)) >>> 0) >>> 0;
  const at = Math.imul(inverse, (slot * (m * m / herds.SLOTS) + rank - start) >>> 0) & (m * m - 1);
  return [at % m, Math.floor(at / m)];
}

test('the site cell of a herd is found back from its square, slot and rank', () => {
  const m = herds.SITES_SIDE;
  for (const h of [0, 1, 12345, 0xdeadbeef, 0x7fffffff, 0x9e3779b1]) {
    for (let at = 0; at < m * m; at += 7) {
      const local = [at % m, Math.floor(at / m)], { slot, rank } = herdAt(h >>> 0, m, local);
      assert.deepEqual(siteOf(h >>> 0, m, slot, rank), local);
    }
  }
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
