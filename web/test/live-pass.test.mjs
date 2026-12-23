// The live pass: the zoom table, the tap order, the decision to compose, and the pace. Run after `npx tsc -p .`: `node --test test/live-pass.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, UNRECORDED } from './kit.mjs';

const { BIND, lodOf, LivePass, LivePace, ViewBlock } = new Function('inFrame', `${['layout', 'live-lod', 'live-time', 'live-view', 'pace', 'soft-target', 'frame-budget', 'live-pass'].map(plain).join('\n')}\nreturn { BIND, lodOf, LivePass, LivePace, ViewBlock };`)(UNRECORDED.inFrame);

/** A card that draws nothing and counts the passes it is asked for. */
const card = () => { const c = { passes: 0, pass: () => { c.passes++; return { draw() {}, end() {} }; }, texture: () => ({}), write() {} }; return c; };
const sight = gpu => ({ gpu, ox: 0, oy: 0, s: 100, d: 1, w: 400, h: 400, map: { w: 4, h: 4, cellM: 2000 }, layerView: false, moment: { share: 1, flowShare: 1, worldS: 0, realS: 5, ms: 5000 } });
const under = { rect: [0, 0, 400, 400], trees: null };
/** A layer that says `need` at each frame. */
const layer = need => ({ frame: () => need, draw() {} });

test('the zoom table: bodies show to 40 m a pixel, and the lengths that show, step and sway follow the pixels a metre', () => {
  const near = lodOf(1, false), far = lodOf(1 / 50, false), edge = lodOf(1 / 40, false);
  assert.equal(near.mpp, 1);
  assert.ok(near.bodies && edge.bodies && !far.bodies);
  assert.equal(near.bodyLeastM, 0.6);
  assert.equal(near.gaitLeastM, 12);
  assert.equal(near.swayLeastM, 8);
  assert.ok(Math.abs(lodOf(10, false).gaitLeastM - 1.2) < 1e-9, 'ten pixels a metre: a body steps from 1.2 m');
  assert.equal(lodOf(1, true).bodiesMost, 4096);
  assert.equal(lodOf(1, false).bodiesMost, 16384);
  assert.equal(lodOf(2, false), lodOf(2, false), 'the same zoom asked again makes no new object');
});

test('a tap asks the layers top first, and takes the first that has one', () => {
  const pass = new LivePass(), asked = [];
  const tapper = (name, hit) => ({ ...layer({ moves: false, nextMs: Infinity }), tapAt: (x, y) => { asked.push(name); return hit && { kind: 'sign', id: name === 'under' ? 1 : 2, at: { x, y } }; } });
  pass.layers = [tapper('under', true), layer({ moves: false, nextMs: Infinity }), tapper('top', false)];
  assert.equal(pass.tapAt(3, 4).id, 1);
  assert.deepEqual(asked, ['top', 'under'], 'the top layer is asked first; a layer with no tap is passed');
  pass.layers = [tapper('under', true), tapper('top', true)];
  asked.length = 0;
  assert.equal(pass.tapAt(3, 4).id, 2);
  assert.deepEqual(asked, ['top']);
  pass.layers = [layer({ moves: false, nextMs: Infinity })];
  assert.equal(pass.tapAt(0, 0), null);
});

test('the pass composes at every frame while a layer moves, and not at all while nothing does; nextMs is honoured', () => {
  const pass = new LivePass(), gpu = card();
  pass.layers = [layer({ moves: false, nextMs: Infinity }), layer({ moves: true, nextMs: Infinity })];
  pass.draw(gpu, sight(gpu), under);
  assert.equal(pass.need.moves, true, 'a moving herd moves the pass');
  pass.layers = [layer({ moves: false, nextMs: Infinity })];
  pass.draw(gpu, sight(gpu), under);
  assert.equal(pass.need.moves, false);
  assert.equal(pass.need.nextMs, Infinity);
  assert.equal(pass.dueIn(performance.now()), Infinity, 'nothing moves and nothing is due: no frame is asked for');
  pass.layers = [layer({ moves: false, nextMs: 800 }), layer({ moves: false, nextMs: 300 })];
  pass.draw(gpu, sight(gpu), under);
  assert.equal(pass.need.nextMs, 300, 'the soonest change of the layers');
  const due = pass.dueIn(performance.now());
  assert.ok(due > 0 && due <= 300, `a frame is due within 300 ms (${due})`);
  assert.equal(pass.dueIn(performance.now() + 1000), 0, 'past due: now');
  assert.equal(gpu.passes, 3, 'one pass over the screen a frame');
});

test('a layer that waits for a program or for ground is looked at again soon, and the pass says it waits', () => {
  const pass = new LivePass(), gpu = card();
  pass.layers = [{ frame: f => { f.waiting.push('members'); return { moves: false, nextMs: Infinity }; }, draw() {} }];
  pass.draw(gpu, sight(gpu), under);
  assert.deepEqual([...pass.waiting], ['members']);
  assert.equal(pass.need.nextMs, 50);
  pass.layers = [layer({ moves: false, nextMs: Infinity })];
  pass.draw(gpu, sight(gpu), under);
  assert.deepEqual([...pass.waiting], []);
});

test('the view block holds the square at the screen\'s corner, the metres into it and the pixels a metre', () => {
  const u = new Float32Array(new ViewBlock().write({ ox: -250, oy: 30, s: 100, d: 2, cellM: 2000, realS: 7, pic: [0, 0, 800, 600] }));
  assert.deepEqual([...u.slice(0, 4)], [2, -1, 1000, 1400], 'the map point at the corner is 2.5 squares east and 0.3 south of the north: square (2, -1), 1000 m and 1400 m in');
  assert.equal(u[4], Math.fround(0.1), 'device pixels a metre');
  assert.deepEqual([...u.slice(5, 8)], [2, 2000, 7]);
  assert.deepEqual([...u.slice(8)], [0, 0, 800, 600]);
});

test('the pace steps down when the frames come late, and stays where the card keeps up', () => {
  const pace = new LivePace();
  assert.equal(pace.fps(), 60);
  for (let i = 0; i < 5; i++) pace.time(0, 1000 * i);
  assert.equal(pace.fps(), 60, 'frames on time: no step');
  for (let i = 0; i < 5; i++) pace.time(30, 10000 + 1000 * i);
  assert.equal(pace.fps(), 30, 'frames late by more than half a step: down one');
});

test('the standalone live pass uses the blank after drawing over a picture with depth', () => {
  const pass = new LivePass(), gpu = card(), sampled = [];
  const depth = { label: 'picture depth' };
  gpu.texture = (label, w, h) => ({ label, w, h });
  pass.layers = [{
    frame: f => {
      assert.equal(f.binds[BIND.treesTex], undefined, 'preparation sees no previous depth');
      return { trees: true, moves: false, nextMs: Infinity };
    },
    draw: (_pass, _f, trees) => sampled.push(trees),
  }];
  pass.draw(gpu, sight(gpu), { ...under, trees: depth });
  pass.draw(gpu, sight(gpu), under);
  pass.draw(gpu, sight(gpu), under);
  assert.equal(sampled[0], depth);
  assert.deepEqual(sampled[1], { label: 'trees', w: 1, h: 1 });
  assert.equal(sampled[2], sampled[1], 'the blank is reused');
});
