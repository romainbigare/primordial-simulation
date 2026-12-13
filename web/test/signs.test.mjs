// The layout of the signs (web/src/herd-layout.ts) and the list they are shown from (web/src/sign-list.ts). Run after `npx tsc -p .` (`npm run build`
// deletes the compiled modules): `node --test test/signs.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const kit = new Function(`${['layout', 'live-time', 'live-rows', 'row-sync', 'herd-colours', 'month-stage', 'herd-layout', 'sign-list'].map(plain).join('\n')}\nreturn { drain, rowStore, RowSync, riderId, SIGN_RIDER, SIGN_TEXELS, Layouter, apartFor, badgesOverlap, BADGE_BOX_PX, SIGNS_ON_SCREEN, SignList, glyphsOf, GLYPH_CHARS, moveShare, SEEN_FROM_PX, SIGN_GLYPHS, SIGN_GLYPHS_MOST, SIGN_FADE_S, SIGN_MOVE_S };`)();
const CELL_M = 2000, LEVEL = 5, S = 2 ** LEVEL, APART_PX = 44;
const GROUP = {};
/** A herd of `members` of `animal` in square (sx, sy) at `home` m, `length` m long; `group`: it has one (its animals are drawn when long enough). */
const herd = (animal, members, sx, sy, home = [1000, 1000], length = 1, group = null) => ({ cell: sx + 100 * sy, sx, sy, members, animal, length, home, radius: 0, ways: { range: 0 }, group });
const at = d => [d.sx * CELL_M + d.home[0], d.sy * CELL_M + d.home[1]];
/** The layout of `herds`, made as the layouter makes it: slice by slice. */
const WHOLE = [0, 0, 100, 100];
/** The steps of a layout of `herds` run to their end: the steps made and the layout. */
const run = (herds, chosen, level, apart, view, layouter = new kit.Layouter()) => {
  let out, n = 0;
  const steps = layouter.steps({ level, chosen, apart, view }, CELL_M, herds, at, l => { out = l; });
  for (let r = steps.next(); ; r = steps.next()) { if (r.done) { r.value(); break; } n++; }
  return { n, out };
};
/** The layout of `herds`, made as the layouter makes it: step by step. */
const laid = (herds, chosen = -1, level = LEVEL, apart = APART_PX, view = WHOLE) => run(herds, chosen, level, apart, view).out;
/** Herds of four animals scattered over a map of 16 x 16 squares: a seeded scatter, many of each. */
const crowd = () => Array.from({ length: 400 }, (_, i) => herd(i % 4, 1 + ((i * 37) % 90), (i * 7) % 16, (i * 11) % 16, [(i * 331) % 2000, (i * 577) % 2000]));

test('no two badges stand closer than the least distance, whatever the animals', () => {
  const lay = laid(crowd());
  assert.ok(lay.badges.length > 4);
  for (const a of lay.badges) for (const b of lay.badges) {
    if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) * S >= APART_PX - 1e-6);
  }
});

/** No two badges of `lay`, a square being `s` css px, are closer than `apart` css px or have their boxes (icon and words) over each other. */
const clear = (lay, s, apart) => lay.badges.every((a, i) => lay.badges.every((b, j) => i === j || !kit.badgesOverlap((a.x - b.x) * s, (a.y - b.y) * s, apart)));

test('no two badges\' boxes, with their words, overlap at any zoom, even on the smallest screen', () => {
  for (const level of [1, 3, 5]) assert.ok(clear(laid(crowd(), -1, level), 2 ** level, APART_PX), `level ${level}`);
});

// A badge 30 css px east of another is farther than the least distance but its words would stand on the other's.
test('two badges of the least distance apart whose boxes overlap are kept apart', () => {
  const near = [herd(0, 10, 3, 3, [1000, 1000]), herd(1, 10, 3, 3, [1000 + (30 / S) * CELL_M, 1000])];
  assert.ok(Math.hypot(30, 0) < kit.BADGE_BOX_PX.w && 30 < APART_PX + 1);
  assert.equal(laid(near, -1, LEVEL, 20).badges.length, 1);
  assert.equal(laid(near, -1, LEVEL, APART_PX).badges.length, 1);
  assert.equal(laid([near[0], { ...near[1], home: [1000 + (kit.BADGE_BOX_PX.w / S) * CELL_M + 1, 1000] }], -1, LEVEL, 20).badges.length, 2);
});

// The layout on the screen was made for a nearer view: a zoom out of eight times merges its badges at once, cheaply, so none stands on another.
test('a layout coarsened for a zoom out of 8 times keeps no two badges close, and holds no member twice', () => {
  const l = new kit.Layouter(), herds = crowd(), near = laid(herds, -1, LEVEL), far = l.coarsened(near, LEVEL - 3, CELL_M, at, APART_PX);
  assert.equal(far.level, LEVEL - 3);
  assert.equal(far.rough, true);
  assert.equal(near.rough, false);
  assert.ok(far.badges.length > 0 && far.badges.length < near.badges.length, `${near.badges.length} -> ${far.badges.length}`);
  assert.ok(clear(far, 2 ** (LEVEL - 3), APART_PX));
  const members = lay => lay.badges.reduce((n, b) => n + b.members, 0);
  assert.ok(members(far) > 0 && members(far) <= members(near));
});

test('a ringed herd is badged once the zoom is out, and a coarsened layout is made again from the herds', () => {
  const group = {}, long = ((kit.SEEN_FROM_PX + 1) * CELL_M) / S, herds = [herd(0, 50, 1, 1, [100, 100], long, group)];
  const near = laid(herds, 0), l = new kit.Layouter();
  assert.equal(near.ringed.length, 1);
  const far = l.coarsened(near, LEVEL - 4, CELL_M, at, APART_PX);
  assert.deepEqual([far.ringed.length, far.badges.length], [0, 1]);
  assert.equal(l.layout, null);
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

// A cell's members are dealt over its squares one by one (herds.ts `slotTable`): a cell of 7 members over 16 squares holds a herd of 1 in each of
// its first 7 squares, groups or not, and its sign stands for the 7.
test('the herds of one animal of one cell, in any squares and groups or not, make one badge of all their members, at the largest share', () => {
  const GROUP2 = {}, cell = 7, of = (animal, members, sx, sy, group = null) => ({ ...herd(animal, members, sx, sy, [1000, 1000], 1, group), cell });
  const herds = [...Array.from({ length: 6 }, (_, i) => of(0, 1, i % 4, Math.floor(i / 4))), of(0, 1, 2, 1, GROUP2), of(1, 3, 3, 3), { ...of(0, 1, 5, 5), cell: 8 }];
  const lay = laid(herds, -1, 9, 20);
  const sums = Object.fromEntries(lay.badges.map(b => [`${b.animal}:${b.lead.cell}`, b.members]));
  assert.deepEqual(sums, { '0:7': 7, '1:7': 3, '0:8': 1 });
  assert.equal(lay.badges.find(b => b.animal === 0 && b.lead.cell === 7).lead.sx, 0);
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

const SCREEN = { perM: 1, apart: 100 };
const plan = (animal, members, x, y, style = 0) => ({ animal, members, x, y, radius: 0, style, lead: null });

test('a new layout comes in over the old: signs that stay move, new ones come whole, left-out ones fade out', () => {
  const list = new kit.SignList();
  list.replace([plan(1, 10, 100, 100), plan(2, 20, 5000, 5000)], 10, CELL_M, 300, SCREEN);
  assert.ok(list.signs.every(s => s.gone < 0));
  list.replace([plan(1, 12, 160, 100), plan(3, 5, 9000, 9000)], 20, CELL_M, 300, SCREEN);
  const by = a => list.signs.find(s => s.animal === a);
  assert.deepEqual([by(1).fromX, by(1).fromY, by(1).movedAt], [-60, 0, 20]);
  assert.equal(by(3).gone, -1);
  assert.equal(by(2).gone, 20);
  assert.equal(list.signs.length, 3);
  assert.equal(list.shown, 2);
});

/** A GPU that counts the boxes sent (west, north, width, height in texels). */
const fakeGpu = () => { const gpu = { boxes: [], texture: (label, w, h) => ({ label, w, h }), write() {}, writeBox(_t, _d, box) { gpu.boxes.push(box); } }; return gpu; };
/** The list's rows on a store of a fake card: the store, its sync and the card. */
const tableOf = () => { const gpu = fakeGpu(), store = kit.rowStore(gpu, kit.SIGN_TEXELS, 100); return { gpu, store, sync: new kit.RowSync(store) }; };

test('a sign that went is let go once it has faded, and the list holds the signs in rows the card reads', () => {
  const list = new kit.SignList();
  list.replace([plan(1, 10, 100, 100)], 10, CELL_M, 300, SCREEN);
  list.replace([], 20, CELL_M, 300, SCREEN);
  assert.equal(list.signs.length, 1);
  list.replace([], 20 + kit.SIGN_FADE_S + 1, CELL_M, 300, SCREEN);
  assert.equal(list.signs.length, 0);
  list.replace([plan(7, 1234, 2500, 4100, 2)], 50, CELL_M, 300, SCREEN);
  const { store, sync } = tableOf();
  list.sync(sync);
  const row = store.row(0);
  assert.deepEqual([...row.slice(0, 4)], [1, 2, 500, 100]);
  assert.equal(row[10], 7 + 256 * 2);
  assert.equal(row[11], 1, 'a row of a sign ends in one');
  assert.ok(row[7] < 0 && row[8] === 0);
  assert.equal(row[6], 50, 'the time it began to move is the real time of the layout');
  assert.equal(sync.top, 1);
});

test('only the rows that changed are sent: a new layout that leaves a sign alone does not touch its row', () => {
  const list = new kit.SignList(), { gpu, store, sync } = tableOf();
  list.replace([plan(1, 10, 100, 100), plan(2, 20, 5000, 5000)], 10, CELL_M, 300, SCREEN);
  list.sync(sync);
  assert.equal(store.flush(gpu, 1e6), 2 * 16 * kit.SIGN_TEXELS);
  list.replace([plan(1, 10, 100, 100), plan(2, 20, 5000, 5000)], 11, CELL_M, 300, SCREEN);
  list.sync(sync);
  assert.equal(store.flush(gpu, 1e6), 0, 'the same layout: nothing is sent');
  list.replace([plan(1, 10, 100, 100), plan(2, 21, 5000, 5000)], 12, CELL_M, 300, SCREEN);
  list.sync(sync);
  assert.equal(store.flush(gpu, 1e6), 16 * kit.SIGN_TEXELS, 'one sign changed its members: its row is sent alone');
});

test('a rider is a row for each leg of its way: where the leg starts, its velocity and when it starts, its seconds (below zero on the last leg) and when the trek set out', () => {
  const list = new kit.SignList(), { store, sync } = tableOf(), leg = (n, last) => ({ id: kit.riderId(3, n), animal: 5, x: 2500 + n, y: 100, vx: 2, vy: -1, t0: 100 + n * 10, secs: 10, last, start: 100, gone: 120 });
  list.cellM = CELL_M;
  list.ride([leg(0, false), leg(1, true)]);
  list.sync(sync);
  assert.deepEqual([...store.row(0).slice(0, 12)], [1, 0, 500, 100, 2, -1, 100, 120, 10, 100, 5 + 256 * kit.SIGN_RIDER, 1]);
  assert.equal(store.row(1)[8], -10);
  list.ride([]);
  list.sync(sync);
  assert.deepEqual([...store.row(0)].every(v => v === 0), true, 'a leg let go leaves a row of zeros');
});

// A leaving sign whose words would stand under the new one's is let go though it is farther than the least distance.
test('a sign that goes is let go where the box of a sign that comes would overlap it', () => {
  const list = new kit.SignList(), screen = { perM: 1, apart: 20 };
  list.replace([plan(1, 10, 1000, 1000)], 10, CELL_M, 300, screen);
  list.replace([plan(2, 30, 1030, 1000)], 20, CELL_M, 300, screen);
  assert.deepEqual(list.signs.map(s => s.animal), [2]);
});

test('the move is eased from 0 to 1 over its time', () => {
  assert.deepEqual([kit.moveShare(-1), kit.moveShare(0), kit.moveShare(kit.SIGN_MOVE_S / 2), kit.moveShare(kit.SIGN_MOVE_S), kit.moveShare(99)], [0, 0, 0.5, 1, 1]);
});

test('no two signs stand within the apart distance, a sign that goes included: one that goes where another comes is let go at once', () => {
  const list = new kit.SignList(), stands = () => list.signs;
  list.replace([plan(1, 10, 1000, 1000), plan(2, 20, 5000, 5000)], 10, CELL_M, 300, SCREEN);
  // (Animal 1 is left out; animal 3 comes 60 m from it; animal 2 is left out far from any that comes.)
  list.replace([plan(3, 30, 1060, 1000)], 20, CELL_M, 300, SCREEN);
  assert.deepEqual(list.signs.map(s => [s.animal, s.gone < 0]).sort(), [[2, false], [3, true]]);
  // (A sign that went and still fades is let go too once another comes over it.)
  list.replace([plan(4, 5, 5040, 5000)], 20.2, CELL_M, 300, SCREEN);
  const near = stands().flatMap((a, i) => stands().slice(i + 1).filter(b => Math.hypot(a.x - b.x, a.y - b.y) < SCREEN.apart));
  assert.equal(near.length, 0);
  assert.ok(!list.signs.some(s => s.animal === 2));
});

// The herds change while a layout is made (the ground's tiles come, groups are made): the layout under way is finished for the herds it began with, then the next is made, so a layout comes however the herds change.
test('a layout under way is made for the view and zoom it began with, whatever the herds, and fits only the herds it was made of', () => {
  const first = island(3000), second = first.slice(1000), l = new kit.Layouter(), want = { level: LEVEL, chosen: -1, apart: APART_PX, view: WHOLE };
  l.steps(want, CELL_M, first, at, () => {});
  assert.ok(l.makes(want));
  assert.ok(!l.makes({ ...want, level: LEVEL + 1 }));
  const out = run(first, -1, LEVEL, APART_PX, WHOLE, l).out;
  assert.ok(!l.makes(want));
  assert.ok(l.fits(out, want, first) && !l.fits(out, want, second));
});

/** `n` herds of 12 animals over a map of 64 x 64 squares, each its own cell (a seeded scatter). */
const island = n => Array.from({ length: n }, (_, i) => herd(i % 12, 1 + ((i * 37) % 90), i % 64, Math.floor(i / 64) % 64, [(i * 331) % 2000, (i * 577) % 2000]));
test('a layout of 3000 herds yields in steps of a chunk, at any zoom, and holds its badges apart', () => {
  const herds = island(3000);
  for (const [level, view] of [[6, [0, 0, 64, 64]], [10, [30, 30, 31, 31]], [16, [30, 30, 30.001, 30.001]]]) {
    const { n, out } = run(herds, -1, level, APART_PX, view);
    assert.ok(n >= 1 && n <= Math.ceil(herds.length / 16) + 2 * Math.ceil(herds.length / 16), `level ${level}: ${n} steps`);
    assert.ok(out.badges.length + out.ringed.length > 0 || level === 16, `level ${level}`);
  }
});

test('the whole map at the whole-island zoom is never one block: every 16 herds, gatherings or badges is a step', () => {
  const herds = island(3000), { n } = run(herds, -1, 6, APART_PX, [0, 0, 64, 64]);
  assert.ok(n >= herds.length / 16 + 3000 / 16, `${n} steps`);
});

test('a layout holds only the herds in the view and the views about it, and fits the view only within what it was laid for', () => {
  const herds = island(3000), l = new kit.Layouter(), want = { level: 10, chosen: -1, apart: APART_PX, view: [30, 30, 31, 31] };
  const lay = run(herds, -1, 10, APART_PX, want.view, l).out;
  assert.ok(lay.badges.every(b => b.x >= 29 && b.x <= 32 && b.y >= 29 && b.y <= 32));
  assert.ok(lay.badges.length > 0 && lay.badges.length < 100);
  assert.ok(l.fits(lay, { ...want, view: [30.5, 30.5, 31.5, 31.5] }, herds));
  assert.ok(!l.fits(lay, { ...want, view: [40, 40, 41, 41] }, herds));
});
