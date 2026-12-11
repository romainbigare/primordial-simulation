// The layout of the signs (web/src/herd-layout.ts) and the list they are shown from (web/src/sign-list.ts). Run after `npx tsc -p .` (`npm run build`
// deletes the compiled modules): `node --test test/signs.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const kit = new Function(`${['layout', 'herd-colours', 'herd-layout', 'sign-list'].map(plain).join('\n')}\nreturn { Layouter, apartFor, SIGNS_ON_SCREEN, SignList, glyphsOf, GLYPH_CHARS, moveShare, SEEN_FROM_PX, SIGN_GLYPHS, SIGN_GLYPHS_MOST, SIGN_FADE_S, SIGN_MOVE_S };`)();
const CELL_M = 2000, LEVEL = 5, S = 2 ** LEVEL, APART_PX = 44;
const GROUP = {};
/** A herd of `members` of `animal` in square (sx, sy) at `home` m, `length` m long; `group`: it has one (its animals are drawn when long enough). */
const herd = (animal, members, sx, sy, home = [1000, 1000], length = 1, group = null) => ({ sx, sy, members, animal, length, home, radius: 0, ways: { range: 0 }, group });
const at = d => [d.sx * CELL_M + d.home[0], d.sy * CELL_M + d.home[1]];
/** The layout of `herds`, made as the layouter makes it: slice by slice. */
const laid = (herds, chosen = -1, level = LEVEL, apart = APART_PX) => { const l = new kit.Layouter(); let out; do out = l.next(level, CELL_M, herds, chosen, at, apart); while (l.building); return out; };
/** Herds of four animals scattered over a map of 16 x 16 squares: a seeded scatter, many of each. */
const crowd = () => Array.from({ length: 400 }, (_, i) => herd(i % 4, 1 + ((i * 37) % 90), (i * 7) % 16, (i * 11) % 16, [(i * 331) % 2000, (i * 577) % 2000]));

test('no two badges stand closer than the least distance, whatever the animals', () => {
  const lay = laid(crowd());
  assert.ok(lay.badges.length > 4);
  for (const a of lay.badges) for (const b of lay.badges) {
    if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) * S >= APART_PX - 1e-6);
  }
});

test('the largest herd of each animal has a badge, and no member is lost to the layout', () => {
  const herds = crowd(), lay = laid(herds);
  for (const animal of [0, 1, 2, 3]) {
    const gathered = lay.badges.filter(b => b.animal === animal);
    assert.ok(gathered.length > 0, `animal ${animal}`);
    const most = Math.max(...herds.filter(d => d.animal === animal).map(d => d.members));
    assert.ok(Math.max(...gathered.map(b => b.members)) >= most, `animal ${animal}`);
  }
});

test('on a phone screen only a few badges show, and a badge counts only members of its own animal', () => {
  const herds = crowd(), apart = kit.apartFor(390, 800), lay = laid(herds, -1, 3, apart);
  assert.ok(apart > APART_PX);
  assert.ok(lay.badges.length <= 2 * kit.SIGNS_ON_SCREEN, `${lay.badges.length} badges`);
  assert.ok(lay.badges.length > 0);
  for (const b of lay.badges) assert.ok(b.members <= herds.filter(d => d.animal === b.animal).reduce((n, d) => n + d.members, 0) && b.members >= b.lead.members);
  assert.ok(lay.badges.every(b => b.lead.animal === b.animal));
});

test('the animal chosen keeps its badge when the badges are few', () => {
  const lay = laid(crowd(), 2, 3, kit.apartFor(390, 800));
  assert.ok(lay.badges.some(b => b.animal === 2));
});

test('the same herds give the same layout', () => {
  const a = laid(crowd()), b = laid(crowd());
  assert.deepEqual(a.badges.map(g => [g.animal, g.members, g.x, g.y]), b.badges.map(g => [g.animal, g.members, g.x, g.y]));
});

// A herd of a group whose animals are long enough to be seen is drawn as them, not badged; one of no group (its square's groups are not made) keeps its badge.
test('a herd gives way to its animals only where it has a group', () => {
  const long = ((kit.SEEN_FROM_PX + 1) * CELL_M) / S;
  const lay = laid([herd(0, 50, 1, 1, [100, 100], long, GROUP), herd(1, 60, 3, 3, [100, 100], long, null)]);
  assert.deepEqual(lay.badges.map(b => b.animal), [1]);
  assert.equal(lay.ringed.length, 0);
});

test('the herd chosen keeps a ring however near, and the others do not', () => {
  const long = ((kit.SEEN_FROM_PX + 1) * CELL_M) / S;
  const herds = [herd(0, 50, 1, 1, [100, 100], long, GROUP), herd(1, 60, 3, 3, [100, 100], long, GROUP)];
  assert.deepEqual(laid(herds, 0).ringed.map(d => d.animal), [0]);
  assert.equal(laid(herds, -1).ringed.length, 0);
});

test('a count packs in glyphs the card reads back, four at most', () => {
  const base = kit.SIGN_GLYPHS + 1, back = n => { const out = []; let p = kit.glyphsOf(n); for (let k = 0; k < kit.SIGN_GLYPHS_MOST; k++) { const c = p % base; p = Math.floor(p / base); if (c < kit.SIGN_GLYPHS) out.push(kit.GLYPH_CHARS[c]); } return out.join(''); };
  assert.deepEqual([7, 48, 1234, 15600, 3400000].map(back), ['7', '48', '1.2k', '16k', '3.4M']);
});

const APART_M = 100;
const plan = (animal, members, x, y, style = 0) => ({ animal, members, x, y, radius: 0, style, lead: null });

test('a new layout comes in over the old: signs that stay move, new ones come whole, left-out ones fade out', () => {
  const list = new kit.SignList();
  list.replace([plan(1, 10, 100, 100), plan(2, 20, 5000, 5000)], 10, CELL_M, 300, APART_M);
  assert.ok(list.signs.every(s => s.gone < 0));
  list.replace([plan(1, 12, 160, 100), plan(3, 5, 9000, 9000)], 20, CELL_M, 300, APART_M);
  const by = a => list.signs.find(s => s.animal === a);
  assert.deepEqual([by(1).fromX, by(1).fromY, by(1).movedAt], [-60, 0, 20]);
  assert.equal(by(3).gone, -1);
  assert.equal(by(2).gone, 20);
  assert.equal(list.signs.length, 3);
  assert.equal(list.shown, 2);
});

test('a sign that went is let go once it has faded, and the list holds the signs in numbers the card reads', () => {
  const list = new kit.SignList();
  list.replace([plan(1, 10, 100, 100)], 10, CELL_M, 300, APART_M);
  list.replace([], 20, CELL_M, 300, APART_M);
  assert.equal(list.signs.length, 1);
  list.replace([], 20 + kit.SIGN_FADE_S + 1, CELL_M, 300, APART_M);
  assert.equal(list.signs.length, 0);
  list.replace([plan(7, 1234, 2500, 4100, 2)], 50, CELL_M, 300, APART_M);
  const { rows } = list.fill();
  assert.equal(rows, 1);
  assert.deepEqual([...list.data.slice(0, 4)], [1, 2, 500, 100]);
  assert.equal(list.data[10], 7 + 256 * 2);
  assert.ok(list.data[7] < 0 && list.data[8] === 0);
});

test('the move is eased from 0 to 1 over its time', () => {
  assert.deepEqual([kit.moveShare(-1), kit.moveShare(0), kit.moveShare(kit.SIGN_MOVE_S / 2), kit.moveShare(kit.SIGN_MOVE_S), kit.moveShare(99)], [0, 0, 0.5, 1, 1]);
});

test('no two signs stand within the apart distance, a sign that goes included: one that goes where another comes is let go at once', () => {
  const list = new kit.SignList(), stands = () => list.signs.filter(s => s.style !== kit.SIGN_RIDER);
  list.replace([plan(1, 10, 1000, 1000), plan(2, 20, 5000, 5000)], 10, CELL_M, 300, APART_M);
  // (Animal 1 is left out; animal 3 comes 60 m from it; animal 2 is left out far from any that comes.)
  list.replace([plan(3, 30, 1060, 1000)], 20, CELL_M, 300, APART_M);
  assert.deepEqual(list.signs.map(s => [s.animal, s.gone < 0]).sort(), [[2, false], [3, true]]);
  // (A sign that went and still fades is let go too once another comes over it.)
  list.replace([plan(4, 5, 5040, 5000)], 20.2, CELL_M, 300, APART_M);
  const near = stands().flatMap((a, i) => stands().slice(i + 1).filter(b => Math.hypot(a.x - b.x, a.y - b.y) < APART_M));
  assert.equal(near.length, 0);
  assert.ok(!list.signs.some(s => s.animal === 2));
});
