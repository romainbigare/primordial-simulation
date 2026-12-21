// Exercise the real queue against a compiler that only completes when the test releases it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
const { outputFiles } = buildSync({
  entryPoints: [new URL('../src/gpu-webgl2-programs.ts', import.meta.url).pathname],
  bundle: true, platform: 'browser', format: 'iife', globalName: 'testGpu', write: false
});
function driver(touch) {
  const tasks = [], draws = [], errors = [], links = [], detached = [];
  const programs = Object.fromEntries(['base', 'land', 'trees'].map(name => [name, { vertex: '', fragment: name, binds: {} }]));
  const schedule = f => tasks.push(f);
  const { ProgramLinker } = new Function('matchMedia', 'window', 'setTimeout', 'reportError', 'SHADERS',
    outputFiles[0].text + ';return testGpu;')(() => ({ matches: touch }), { setTimeout: schedule }, schedule, e => errors.push(e), programs);
  const gl = {
    createProgram: () => ({}), createShader: () => ({}), shaderSource: (s, src) => { s.src = src; },
    compileShader() {}, attachShader: (p, s) => { p.name = s.src; }, deleteShader() {}, detachShader: (p, s) => detached.push(s),
    linkProgram: p => links.push(p.name), getExtension: () => ({ COMPLETION_STATUS_KHR: 9 }), LINK_STATUS: 8,
    getProgramParameter: (p, key) => key === 9 ? gl.finished : p.name !== gl.fail, getShaderInfoLog() {}, getProgramInfoLog() {},
    deleteProgram() {}, useProgram() {}, isContextLost: () => gl.lost
  };
  const linker = new ProgramLinker(gl, name => draws.push(name));
  const tick = async () => { tasks.shift()?.(); await new Promise(r => setImmediate(r)); };
  return { linker, gl, links, draws, errors, detached, tick };
}
test('touch background jobs submit one link at a time and allow promotion', async () => {
  const { linker, gl, links, draws, detached, tick } = driver(true);
  for (const name of ['base', 'land', 'trees']) linker.warm(name, false);
  await tick();
  assert.deepEqual(links, ['base']);
  linker.warm('trees', true);
  gl.finished = true;
  await tick(); await tick(); await tick();
  assert.deepEqual(draws, ['base', 'trees', 'land']);
  assert.deepEqual(links, draws);
  assert.equal(detached.length, 6);
});
test('the pointer path can still link ahead and a direct draw does not link twice', async () => {
  const { linker, gl, links, draws, tick } = driver(false);
  linker.warm('base', false); linker.warm('land', false);
  assert.deepEqual(links, ['base', 'land']);
  await tick();
  linker.link('base'); gl.finished = true;
  await tick(); await tick();
  assert.deepEqual(links, ['base', 'land']);
  assert.deepEqual(draws, ['land']);
});
test('a link error after polling leaves the queue able to advance', async () => {
  const { linker, gl, draws, errors, tick } = driver(true);
  linker.warm('base', false); linker.warm('land', false);
  await tick();
  gl.fail = 'base'; gl.finished = true;
  await tick(); await tick();
  assert.equal(errors.length, 1);
  assert.deepEqual(draws, ['land']);
});
test('loss during a pending link leaves no queued draws', async () => {
  const { linker, gl, links, draws, tick } = driver(true);
  linker.warm('base', false); linker.warm('land', false);
  await tick();
  gl.lost = true; linker.clear();
  await tick(); await tick();
  assert.deepEqual(links, ['base']);
  assert.deepEqual(draws, []);
});
