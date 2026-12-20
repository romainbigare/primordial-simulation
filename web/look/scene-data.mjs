// Scene definitions shared by the page's routes and the picture tools.
import { readFileSync } from 'node:fs';

export function sceneData() {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const data = read('./scenes.json'), alpine = read('../src/alpine-route.json');
  function add(route, key, world) {
    const w = route.world;
    data.worlds[world] = {
      about: route.about,
      run: ['--seed', String(w.seed), '--size', String(w.size), '--band', w.band.join(','), '--shape', w.shape, '--weather', w.weather, '--variety', String(w.variety), w.coldRoster ? '--cold-roster' : '--roster', '--fauna-year', String(w.faunaYear)],
      at: w.at, step: w.step,
    };
    data.sets[key] = { about: route.about, world, views: alpine.zoom.map(v => v.mpp), cost_views: [3, 0.3], scenes: route.scenes };
  }
  add(alpine, 'alpine_lake', 'alpine_highlands');
  for (const route of read('../src/warm-routes.json')) add(route, route.key, route.key + '_route');
  return data;
}
