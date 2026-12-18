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
    year: () => Math.floor(months / 12), day: () => months % 12,
    probe: () => out(`{"months":${months}}`),
  };
  return new Proxy(own, { get: (o, k) => {
    if (k !== 'memory' && k !== 'out_len' && !String(k).startsWith('work_') && job) throw new Error(`a job is in progress (${String(k)})`);
    return o[k] ?? (() => out(''));
  } });
}

test('the world commands wait for the job in progress and run in the order asked; a frame is posted between jobs alone', async () => {
  const self = { posts: [], postMessage(m) { this.posts.push(m); } };
  const w = new Function('self', `${['worker-core', 'worker-frame', 'worker-pace', 'worker-edits', 'worker'].map(plain).join('\n')}\nreturn { run };`)(self);
  w.run.core = fakeCore(5, 15);
  const send = cmd => self.onmessage({ data: cmd });
  await send({ cmd: 'hold', on: true });
  await send({ cmd: 'step', months: 2 });
  await send({ cmd: 'probe', at: [0, 0] });
  // (Asked while the first month runs: a month of 75 ms takes two ticks.)
  await new Promise(r => setTimeout(r, 30));
  assert.ok(self.posts.some(p => p.kind === 'stage'), 'the job said how far it is as it yielded');
  await send({ cmd: 'step', months: 1 });
  await send({ cmd: 'probe', at: [0, 0] });
  for (let t = 0; t < 200 && self.posts.filter(p => p.kind === 'probe').length < 2; t++) await new Promise(r => setTimeout(r, 5));
  const said = self.posts.filter(p => p.kind !== 'stage').map(p => (p.kind === 'probe' ? `probe ${JSON.parse(p.text).months}` : `${p.kind} ${p.day}`));
  assert.deepEqual(said, ['frame 1', 'frame 2', 'probe 2', 'frame 3', 'probe 3']);
});
