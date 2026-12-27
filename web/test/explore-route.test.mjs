// Drive Explore’s camera and asynchronous channel reader independently of WebGL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sceneData } from '../look/scene-data.mjs';
const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');

const route = JSON.parse(readFileSync(new URL('../src/alpine-route.json', import.meta.url)));
const warmRoutes = JSON.parse(readFileSync(new URL('../src/warm-routes.json', import.meta.url)));
const routes = [{ ...route, name: 'Alpine Lake' }, ...warmRoutes];
const w = route.world;
const world = { meta: { seed: w.seed, w: w.size, h: w.size, shape: w.shape, lat_south: w.band[0], lat_north: w.band[1] } };
function fixture(course, current = world) {
  const element = () => ({
    children: [], append(button) { this.children.push(button); }, setAttribute() {}, classList: { toggle() {} },
  });
  const fields = {};
  const doc = { getElementById: id => fields[id] ??= element(), createElement: element };
  const { ExploreRoute, routes: available, matchingRoute } = new Function('alpineRoute', 'warmRoutes', 'document', plain('explore-route') + '\nreturn { ExploreRoute, routes, matchingRoute };')(route, warmRoutes, doc);
  const camera = [], look = (...args) => camera.push(args);
  const tour = new ExploreRoute(() => current, () => 1, look, () => look('island'), look, course);
  const initial = matchingRoute(current.meta);
  if (initial) tour.open(current, initial);
  return { tour, fields, camera, available, matchingRoute };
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


test('other worlds match their settings and never request a watercourse', () => {
  for (const r of routes.slice(1)) {
    const w = r.world, meta = { seed: w.seed, w: w.size, h: w.size, shape: w.shape, lat_south: w.band[0], lat_north: w.band[1] };
    let requests = 0;
    const current = { meta }, { tour, fields, matchingRoute, available } = fixture(async () => { requests++; return null; }, current);
    const found = matchingRoute(meta, { weather: w.weather, variety: w.variety, coldRoster: w.coldRoster });
    assert.equal(found.name, r.name);
    assert.equal(matchingRoute(meta, { coldRoster: !w.coldRoster }), undefined);
    assert.equal(matchingRoute({ ...meta, adaptive: true }), undefined);
    assert.equal(matchingRoute({ ...meta, coarse_ground: true }), undefined);
    assert.equal(matchingRoute({ ...meta, seed: w.seed + 1 }), undefined);
    assert.equal(fields['route-water-box'].hidden, true);
    tour.groundChanged();
    assert.equal(requests, 0);
    tour.open(current, available[0]);
    assert.equal(fields['route-water-box'].hidden, true);
  }
});

test('picture tools visit the same stops in the same worlds as the landscape selector', () => {
  const { worlds, sets } = sceneData();
  for (const { key, world: w, scenes } of warmRoutes) {
    const set = sets[key], target = worlds[set.world];
    assert.deepEqual(set.scenes, scenes);
    assert.equal(target.at + target.step / 12, w.at);
    assert.deepEqual(target.run, ['--seed', String(w.seed), '--size', String(w.size), '--band', w.band.join(','),
      '--shape', w.shape, '--weather', w.weather, '--variety', String(w.variety), '--roster', '--fauna-year', '10']);
  }
});
