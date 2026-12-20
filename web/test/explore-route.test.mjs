// Drive Explore’s camera and asynchronous channel reader independently of WebGL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plain } from './kit.mjs';

const route = JSON.parse(readFileSync(new URL('../src/alpine-route.json', import.meta.url)));
const w = route.world;
const world = { meta: { seed: w.seed, w: w.size, h: w.size, shape: w.shape, lat_south: w.band[0], lat_north: w.band[1] } };
function fixture(course) {
  const element = () => ({
    children: [], append(button) { this.children.push(button); }, setAttribute() {}, classList: { toggle() {} },
  });
  const fields = {};
  const doc = { getElementById: id => fields[id] ??= element(), createElement: element };
  const ExploreRoute = new Function('alpineRoute', 'document', plain('explore-route') + '\nreturn ExploreRoute;')(route, doc);
  const camera = [], look = (...args) => camera.push(args);
  const tour = new ExploreRoute(() => world, () => 1, look, () => look('island'), look, course);
  tour.open(world);
  return { tour, fields, camera };
}

test('each stop opens at its own scale and can be examined from island to animal', () => {
  const { fields, camera } = fixture(async () => null);
  for (const [index, scene] of route.scenes.entries()) {
    if (index) fields['route-next'].onclick();
    assert.deepEqual(camera.at(-1), [...scene.at, scene.views[0]]);
    const choices = fields['route-zooms'].children;
    choices[0].onclick();
    assert.deepEqual(camera.at(-1), ['island']);
    choices.at(-1).onclick();
    assert.deepEqual(camera.at(-1), [...scene.at, route.zoom.at(-1).mpp]);
  }
});

test('a rebuild discards a stale channel, and a dry outlet disables following', async () => {
  const requests = [];
  const { tour, fields, camera } = fixture(() => new Promise(resolve => requests.push(resolve)));
  const water = fields['route-water'];
  tour.groundChanged();
  requests.shift()([[0, 0, 0], [0, 1, 2000]]);
  await Promise.resolve();
  assert.equal(water.disabled, true);
  requests.shift()([[1, 1, 0], [1, 1.25, 500]]);
  await Promise.resolve();
  assert.equal(water.max, '500');
  water.value = '250';
  water.oninput();
  assert.deepEqual(camera.at(-1), [1, 1.125]);
  tour.groundChanged();
  requests.shift()(null);
  await Promise.resolve();
  assert.equal(water.disabled, true);
  tour.close();
  tour.groundChanged();
  assert.equal(requests.length, 0);
});
