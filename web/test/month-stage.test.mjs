// A month's frame made in steps (web/src/month-stage.ts). Run after `npx tsc -p .`: `node --test test/month-stage.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { MonthStage, drain } = new Function(`${plain('month-stage')}\nreturn { MonthStage, drain };`)();
/** Steps that make `n` squares, one a step, then return what publishes into `log`. */
function* squares(n, log, tag = 'a') { for (let i = 0; i < n; i++) { log.push(`${tag}${i}`); yield 1; } return () => log.push(`publish ${tag}`); }

test('a stage makes steps until the time is spent, one at least, and publishes in a frame of its own', () => {
  const log = [], stage = new MonthStage();
  stage.begin(squares(5, log));
  assert.equal(stage.running(), true);
  assert.equal(stage.run(-1), 1, 'a frame makes one step at least');
  assert.equal(stage.run(1e9), 4, 'then the rest, the time not spent');
  assert.equal(stage.running(), true, 'whole, but not published');
  assert.ok(!log.includes('publish a'));
  assert.equal(stage.run(1e9), 0);
  assert.deepEqual(log.slice(-2), ['a4', 'publish a']);
  assert.equal(stage.running(), false);
});

test('a stage stops between steps where the time is spent', () => {
  const stage = new MonthStage(), now = performance.now.bind(performance);
  let clock = 0;
  performance.now = () => clock;
  try {
    stage.begin((function* () { for (let i = 0; i < 10; i++) { clock += 3; yield 1; } return () => {}; })());
    assert.equal(stage.run(4), 2, 'three ms a step: the second step ends past four');
  } finally { performance.now = now; }
});

test('a stage begun in place of one under way lets it go: nothing of it is published', () => {
  const log = [], stage = new MonthStage();
  stage.begin(squares(5, log, 'a'));
  stage.run(-1);
  stage.begin(squares(2, log, 'b'));
  while (stage.running()) stage.run(1e9);
  assert.ok(!log.includes('publish a') && !log.includes('a2'));
  assert.deepEqual(log.slice(-3), ['b0', 'b1', 'publish b']);
});

test('a stage that is stopped, or whole and let go before it is published, publishes nothing', () => {
  const log = [], stage = new MonthStage();
  stage.begin(squares(3, log));
  stage.run(1e9);
  stage.stop();
  assert.equal(stage.running(), false);
  stage.run(1e9);
  assert.ok(!log.includes('publish a'));
});

test('drain makes every step and gives what the steps return', () => {
  const log = [];
  drain(squares(4, log))();
  assert.deepEqual(log, ['a0', 'a1', 'a2', 'a3', 'publish a']);
});
