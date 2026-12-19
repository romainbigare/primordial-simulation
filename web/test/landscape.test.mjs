import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const frame = { share: 1, flowShare: 1, realS: 0 };
const { Landscape, landscapeFrames, checkDraw } = new Function('between', 'frameOf', 'openSea', 'notMade', 'detailReady', 'groundDetail',
  `${['layout', 'gpu-uses', 'landscape-marks', 'landscape'].map(plain).join('\n')}\nreturn { Landscape, landscapeFrames, checkDraw };`)(
  { now: () => frame }, () => [0, 0, 0, 0, 0, 0], () => [0, 0, 0], () => [], () => true, () => ({}));

test('a resident view clips each globe copy in display pixels and preserves its source squares', () => {
  const view = { cam: { s: 2, oy: -1 }, w: 7, h: 7, copies: [-4, 2, 8], dpr: 2 };
  assert.deepEqual(landscapeFrames(view, 3, 3), [
    { rect: [0, 0, 4, 10], src: [2, 0.5, 3, 3] },
    { rect: [4, 0, 10, 10], src: [0, 0.5, 2.5, 3] },
  ]);
  view.cam.oy = -6;
  assert.deepEqual(landscapeFrames(view, 3, 3), []);
});

test('each landscape pass depends on its own inputs, with no page, focus or tree cache', () => {
  const names = [], held = new Set(), landscape = new Landscape();
  const gpu = {
    texture(label, w, h, format) { const t = { label, w, h, format }; held.add(t); return t; },
    drop(t) { assert.ok(held.delete(t)); },
    pass(target) { return { draw(name, d, blend) { checkDraw(name, target, blend); names.push(name); }, end() {} }; },
  };
  const sc = { cam: { s: 2, ox: 0, oy: 0 }, w: 7, h: 7, copies: [0], dpr: 2 };
  const v = { land: 1, cover: 1 };
  const land = { tiles: {}, resident: () => ({}), sampleRevision: 0 };
  const st = { land, w: 4, h: 4, cellM: 100, look: { mode: 'earth' },
    layer: { record: () => ({}), under: () => ({}) }, fire: { contents: () => st.burn, groundBinds: () => ({}) } };
  const draw = (...parts) => {
    names.length = 0;
    assert.ok(landscape.draw(gpu, st, sc, v, null));
    assert.deepEqual(names, [...parts.map(p => 'landscape_' + p), 'landscape']);
  };
  const all = ['geometry', 'ground', 'grass', 'shadow', 'burn', 'water'];
  assert.equal(landscape.draw(gpu, st, sc, v, null), false);
  land.tiles.rock = new Uint16Array(1);
  draw(...all);
  assert.equal(held.size, 7);
  land.tiles.arrivals = 42;
  frame.realS++;
  draw();
  landscape.tick();
  draw('water');
  v.cover++;
  draw('grass', 'shadow');
  st.burn = 1;
  draw('burn');
  land.sampleRevision++;
  draw(...all);
  landscape.invalidate();
  draw(...all);
  sc.w++;
  draw(...all);
  assert.equal(held.size, 7);
  for (const texture of held) assert.equal(texture.w, 16);
  landscape.drop(gpu);
  assert.equal(held.size, 0);
  assert.equal(landscape.active, false);
});

test('a regional rebuild updates the matching rows in every resident plane and keeps the restoration source current', () => {
  const { LandRock, ROCK_PLANES, layRows } = new Function(
    `${['land-grid', 'land-rock', 'ground-build'].map(plain).join('\n')}\nreturn { LandRock, ROCK_PLANES, layRows };`)();
  const across = 3, down = 4, stride = 4 * across;
  const tiles = { rockVersion: 1, rock: new Uint16Array(stride * down * ROCK_PLANES) };
  const rock = new LandRock(tiles, { across, down });
  const commands = [];
  const card = {
    texture: (name, w, h, format, layers) => ({ w, h, layers }),
    write(t, data) { t.restore = data; commands.push('full'); },
    writeBox(t, data, box, level, layer) {
      assert.deepEqual(box, [0, 1, across, 2]);
      assert.equal(data.length, 2 * stride);
      assert.ok(data.every(n => n === layer + 1));
      commands.push(layer);
    },
  };
  const texture = rock.texture(card);
  assert.equal(texture.layers, ROCK_PLANES);
  const band = Uint16Array.from({ length: 2 * stride * ROCK_PLANES }, (_, i) => Math.floor(i / (2 * stride)) + 1);
  layRows(tiles.rock, band, [1, 3]);
  tiles.onRows([1, 3]);
  assert.equal(rock.texture(card), texture);
  rock.texture(card);
  assert.deepEqual(commands, ['full', ...Array.from({ length: ROCK_PLANES }, (_, i) => i)]);
  for (let i = 0; i < texture.restore.length; i++) {
    const y = Math.floor(i / stride) % down;
    assert.equal(texture.restore[i], y === 1 || y === 2 ? Math.floor(i / stride / down) + 1 : 0);
  }
});
