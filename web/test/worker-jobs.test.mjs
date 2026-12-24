// The world's worker runs the core's jobs in stages (web/src/worker.ts): one job at a time, the world commands in one queue in
// the order asked, frames only between jobs. Run after `npx tsc -p .`: `node --test test/worker-jobs.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

/** A core whose month takes `stages` stages of `stageMs` each and which traps, as the shell does, where the world is read
 * mid-job. */
function fakeCore(stages, stageMs) {
  const memory = new WebAssembly.Memory({ initial: 1 });
  let job = null, len = 0, months = 0;
  const out = s => { const b = new TextEncoder().encode(s); new Uint8Array(memory.buffer).set(b); len = b.length; return 0; };
  const own = {
    memory, out_len: () => len,
    month: () => { job = { at: 0 }; return 0; },
    work_step: () => { const until = performance.now() + stageMs; while (performance.now() < until); if (job && ++job.at === stages) { job = null; months++; } return job ? 0 : 1; },
    work_stage: () => out(job ? JSON.stringify({ job: 'month', stage: `s${job.at}`, at: job.at, of: stages }) : '{}'),
    work_answer: () => out(''),
    river_fork: () => out('null'),
    year: () => Math.floor(months / 12), day: () => months % 12,
    probe: () => out(`{"months":${months}}`),
    open_world: () => out('Not a saved world.'),
  };
  return new Proxy(own, { get: (o, k) => {
    if (k !== 'memory' && k !== 'out_len' && !String(k).startsWith('work_') && job) throw new Error(`a job is in progress (${String(k)})`);
    return o[k] ?? (() => out(''));
  } });
}

/** The worker's modules run on `core`: what it posts, its state (`run`) and how the page tells it. */
function workerOn(core) {
  const self = { posts: [], postMessage(m) { this.posts.push(m); } };
  const w = new Function('self', `${['core-memory', 'worker-core', 'worker-frame', 'worker-pace', 'worker-edits', 'pool', 'worker'].map(plain).join('\n')}\nreturn { run };`)(self);
  w.run.core = core;
  return { self, run: w.run, send: cmd => self.onmessage({ data: cmd }) };
}

test('the world commands wait for the job in progress and run in the order asked; a frame is posted between jobs alone', async () => {
  const { self, run, send } = workerOn(fakeCore(5, 15));
  run.world = true;
  await send({ cmd: 'hold', on: true });
  await send({ cmd: 'step', months: 2 });
  await send({ cmd: 'probe', at: [0, 0] });
  // (Asked while the first month runs: a month of 75 ms takes two ticks.)
  await new Promise(r => setTimeout(r, 30));
  assert.ok(!self.posts.some(p => p.kind === 'stage'), 'a month says nothing of how far it is (a new world alone does)');
  await send({ cmd: 'step', months: 1 });
  await send({ cmd: 'probe', at: [0, 0] });
  for (let t = 0; t < 200 && self.posts.filter(p => p.kind === 'probe').length < 2; t++) await new Promise(r => setTimeout(r, 5));
  const said = self.posts.map(p => (p.kind === 'probe' ? `probe ${JSON.parse(p.text).months}` : `${p.kind} ${p.day}`));
  assert.deepEqual(said, ['frame 1', 'frame 2', 'probe 2', 'frame 3', 'probe 3']);
});

test('a core with no world begins no month: a refused saved world is answered with its refusal alone', async () => {
  const { self, run, send } = workerOn(fakeCore(5, 1));
  run.start = {};
  await send({ cmd: 'gear', rate: 0.1, fast: true });
  await send({ cmd: 'open', saved: new ArrayBuffer(4), held: false });
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(self.posts.map(p => `${p.kind} ${p.text}`), ['error Not a saved world.']);
});
