// Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

function setup() {
  const requests = [], replies = [], waves = [], reasons = [], floods = [];
  let current = null, editor = true, radius = 2000, clock = 100;
  class WaveRun {
    launch(...args) { waves.push(args); }
    comingAshore() { return false; }
    nextAshore() { return Infinity; }
  }
  const deps = { WaveRun, RING_SHARE: 1, SURGE_PACE: 1, TOO_FAR: 'far', scene: { of: n => n, ms: () => clock }, seedOf: () => 1, strokeSeed: () => 1 };
  const Floods = new Function(...Object.keys(deps), `${plain('god-floods')}\nreturn Floods;`)(...Object.values(deps));
  const host = {
    editor: () => editor ? { runUp: (...args) => requests.push(args) } : null,
    live: st => st === current,
    radiusM: () => radius, said: why => reasons.push(why), events: {},
    page: { waveReply(_id, _ms, status) { replies.push(status); }, redraw() {}, squareM: () => 2000, course: { start: (...args) => floods.push(args) } },
  };
  const tool = { code: 5, run: { kind: 'waves', every: 2600, amount: () => 60 }, reason: why => why };
  const stroke = (id = 1) => ({ id, tool, now: [2, 3], began: 100, letGo: 0 });
  return { f: new Floods(host), requests, replies, waves, reasons, floods, stroke,
    current: st => { current = st; }, editor: on => { editor = on; }, radius: n => { radius = n; }, clock: n => { clock = n; } };
}
const answer = (request, result) => request[5](result);
const run = { at: [1, 2], seaward: [1, 0], heightM: 60 };

test('held and released strokes keep their requested wave and location', () => {
  for (const released of [false, true]) {
    const x = setup(), st = x.stroke(); x.current(st); x.f.launch(st, 100);
    assert.equal(x.f.comingAshore(), true);
    st.letGo = released ? 1 : 0; st.now = [8, 9]; x.radius(5000); x.clock(5000);
    answer(x.requests[0], run);
    assert.deepEqual(x.replies, ['launched']);
    assert.equal(x.waves.length, 1);
    assert.equal(x.waves[0][1], 5000);
    assert.equal(x.waves[0][2].radiusM, 2000);
    x.waves[0][5]({ ms: 6000 });
    assert.deepEqual(x.floods[0][0].at, [2, 3]);
    assert.equal(x.floods[0][0].radiusM, 2000);
  }
});

test('null, missing editor and stale replies cannot launch a wave', () => {
  const x = setup(), st = x.stroke(); x.current(st); x.editor(false); x.f.launch(st, 100);
  assert.equal(x.f.comingAshore(), false);
  x.editor(true); x.f.launch(st, 100); answer(x.requests[0], null);
  assert.deepEqual(x.reasons, ['far']); assert.equal(x.f.comingAshore(), false);
  x.f.launch(st, 100); x.current(null); assert.equal(x.f.comingAshore(), false);
  answer(x.requests[1], run); assert.equal(x.waves.length, 0);
  assert.deepEqual(x.replies, ['unreachable', 'cancelled']);
});

test('a resumed stroke retains its pending request', () => {
  const x = setup(), old = x.stroke(); x.current(old); x.f.launch(old, 100);
  const resumed = x.stroke(); x.current(resumed); x.f.launch(resumed, 200);
  answer(x.requests[0], run); assert.equal(x.waves.length, 1);
  x.waves[0][5]({ ms: 6000 }); assert.equal(x.floods.length, 1);
});
