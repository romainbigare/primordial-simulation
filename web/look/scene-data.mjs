// Scene definitions shared by the page's Alpine route and the picture tools.
import { readFileSync } from 'node:fs';

export function sceneData() {
  const data = JSON.parse(readFileSync(new URL('./scenes.json', import.meta.url), 'utf8'));
  const route = JSON.parse(readFileSync(new URL('../src/alpine-route.json', import.meta.url), 'utf8'));
  const w = route.world;
  data.worlds.alpine_highlands = {
    about: 'The Alpine route world, saved at its route date.',
    run: ['--seed', String(w.seed), '--size', String(w.size), '--band', w.band.join(','), '--shape', w.shape, '--weather', w.weather, '--variety', String(w.variety), w.coldRoster ? '--cold-roster' : '--roster', '--fauna-year', String(w.faunaYear)],
    at: w.at, step: w.step,
  };
  data.sets.alpine_lake = { about: route.about, world: 'alpine_highlands', views: route.zoom.map(v => v.mpp), cost_views: [3, 0.3], scenes: route.scenes };
  return data;
}
