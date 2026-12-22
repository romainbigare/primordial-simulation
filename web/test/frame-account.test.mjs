// The account of a frame (cost.ts): kept only while a debug log records, and told only for a slow frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

test('a slow frame is told with its parts and its calls to the card, and nothing is kept while no log records', () => {
  let now = 0;
  const told = [];
  const c = new Function('performance', 'trace', `${plain('cost')}\nreturn { accounting, inFrame, calling, called, timed, frameAccounted };`)({ now: () => now }, (kind, data) => told.push([kind, data]));
  const frame = ms => {
    const t0 = now;
    c.timed('plan ms', () => c.inFrame('live fire', () => {
      const began = c.calling();
      now += ms;
      c.called(began, { context: 'map', op: 'draw', name: 'flames canvas', first: true });
      c.called(c.calling(), { context: 'map', op: 'draw', name: 'land canvas', first: false });
    }));
    c.frameAccounted(now - t0);
  };
  frame(3000);
  assert.equal(told.length, 0, 'no log records');
  c.accounting(true);
  frame(3);
  assert.equal(told.length, 0, 'a quick frame');
  frame(3000);
  assert.equal(told.length, 1);
  const [kind, data] = told[0];
  assert.equal(kind, 'slow-frame');
  assert.deepEqual(data.parts, { 'live fire': 3000, 'plan ms': 3000 });
  assert.deepEqual(data.calls.map(x => [x.name, x.ms]), [['flames canvas', 3000]], 'a first draw is kept, a quick repeat is not');
});
