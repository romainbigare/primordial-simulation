// Which sounds the god tools' events make and how loud they are heard (web/src/sound-cues.ts). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const out = await build({ stdin: { contents: "export * from './tool-events'; export * from './sound-cues';", resolveDir: new URL('../src/', import.meta.url).pathname }, bundle: true, format: 'esm', write: false });
const { toolEvents, cuesOf, heardAt } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0].text)}`);

const event = (kind, more = {}) => ({ kind, stroke: 1, at: [1, 1], t0S: 0, lifeS: 10, size: 30, seed: 1, a: 0, b: 0, ...more });

test('each strike sounds once, at its moment, however the frames fall', () => {
  const events = toolEvents(s => s);
  events.add(event('boot', { c: 0.32 }));
  events.add(event('gust'));
  events.add(event('swish'));
  events.add(event('impact', { size: 75 }));
  events.add(event('clods'));
  events.add(event('front', { lifeS: 6, size: 1000 }));
  events.add(event('bolt', { a: 1 }));
  const heard = [];
  for (let k = 1, last = -1; k <= 80; last = 0.1 * k, k++) heard.push(...cuesOf(events, 0.1 * k, last).map(c => [c.kind, c.strength, Math.round(k / 10)]));
  assert.deepEqual(heard.map(c => c[0]).sort(), ['boot', 'flick', 'impact', 'thunder', 'wave']);
  assert.equal(heard.find(c => c[0] === 'impact')[1], 0.5, 'a crater of a quarter the size sounds half as strong');
  assert.equal(heard.find(c => c[0] === 'wave')[2], 2, 'the wave as it breaks');
});

test('a strike is loudest near and close, softer out of the view and from far above, and comes from its side', () => {
  const view = { x: 0, y: 0, w: 10, h: 10 };
  const near = heardAt([5, 5], view, 100), out = heardAt([40, 5], view, 100), high = heardAt([5, 5], view, 100000);
  assert.deepEqual(near, { level: 1, pan: 0 });
  assert.ok(out.level < 0.1 && out.pan > 0);
  assert.ok(high.level < near.level && high.level > 0);
  assert.ok(heardAt([0, 5], view, 100).pan < 0);
  // On a map 360 squares round, a strike just west of the seam is just west of a view just east of it.
  const seam = heardAt([358, 5], { x: 0, y: 0, w: 10, h: 10 }, 100, 360);
  assert.ok(seam.pan < 0 && seam.level > 0.5 && heardAt([358, 5], view, 100).level < 0.01);
});
