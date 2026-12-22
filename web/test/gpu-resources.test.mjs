import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync, buildSync } from 'esbuild';
import { UNRECORDED } from './kit.mjs';

const source = name => transformSync(readFileSync(new URL(`../src/${name}.ts`, import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code
  .replace(/^import .*$/gm, '').replace(/^export \{[^}]*\};?$/gm, '');
const ResourceTracker = new Function(`${source('gpu-webgl2-stats')}\nreturn ResourceTracker;`)();
const { HeldGpu, textureBytes } = new Function('matchMedia', `${source('gpu')}\nreturn { HeldGpu, textureBytes };`)(() => ({ matches: true }));
const WebGl2 = new Function('ResourceTracker', 'textureBytes', 'measured', 'calling', 'called', `${source('gpu-webgl2')}\nreturn WebGl2;`)(ResourceTracker, textureBytes, () => {}, UNRECORDED.calling, UNRECORDED.called);

test('texture mips, array layers, reallocation and loss preserve high water', () => {
  assert.equal(textureBytes(7, 3, 2, 3, 'rgba16float'), (21 + 3 + 1) * 2 * 8);
  const r = new ResourceTracker(), texture = {}, buffer = {};
  r.create('textures', texture); r.allocate('textures', texture, 400);
  r.create('buffers', buffer); r.allocate('buffers', buffer, 100);
  r.allocate('buffers', buffer, 40); r.allocate('buffers', buffer, 200);
  r.delete('textures', texture); r.delete('textures', texture);
  const before = r.snapshot();
  assert.equal(before.bytes, 200); assert.equal(before.peakBytes, 600);
  assert.equal(before.buffers.peakBytes, 200); assert.equal(before.textures.deleted, 1);
  r.lose(); r.lose();
  const after = r.snapshot();
  assert.equal(after.bytes, 0); assert.equal(after.buffers.lost, 1);
  assert.equal(after.peakBytes, 600); assert.equal(before.buffers.bytes, 200);
});

test('backend accounts for targets, cached framebuffers, readbacks and physical fences', async () => {
  const gl = {
    TEXTURE_2D: 1, TEXTURE_2D_ARRAY: 2, FRAMEBUFFER: 3, COLOR_ATTACHMENT0: 4,
    PIXEL_PACK_BUFFER: 5, STREAM_READ: 6, RGBA: 7, UNSIGNED_BYTE: 8, SYNC_GPU_COMMANDS_COMPLETE: 9,
    SYNC_STATUS: 10, SIGNALED: 11,
    createTexture: () => ({}), createFramebuffer: () => ({}), createBuffer: () => ({}), fenceSync: () => ({}),
    bindTexture() {}, texStorage2D() {}, texStorage3D() {}, bindFramebuffer() {}, framebufferTexture2D() {},
    framebufferTextureLayer() {}, drawBuffers() {}, deleteTexture() {}, deleteFramebuffer() {}, bindBuffer() {},
    bufferData() {}, readPixels() {}, flush() {}, getSyncParameter: () => 11, deleteSync() {}, getBufferSubData() {}, deleteBuffer() {},
    isContextLost: () => false,
  };
  const back = Object.assign(Object.create(WebGl2.prototype), {
    gl, resources: new ResourceTracker(), formats: { rgba8unorm: [1, 2, 3] }, framebuffers: new Map(),
    fences: [], timings: [], lossGeneration: 0, watch() {},
  });
  const tex = back.texture('warm', 4, 2, 'rgba8unorm', 1, 1, true);
  back.framebuffer([{ t: tex, layer: 0 }]);
  const read = back.read(tex);
  let s = back.resourceStats();
  assert.equal(s.textures.bytes, 32); assert.equal(s.framebuffers.live, 2);
  assert.equal(s.buffers.bytes, 32); assert.equal(s.syncs.live, 1); assert.equal(s.peakBytes, 64);
  back.tick(); await read; back.drop(tex); back.drop(tex);
  s = back.resourceStats();
  assert.equal(s.bytes, 0); assert.equal(s.framebuffers.deleted, 2);
  assert.equal(s.buffers.deleted, 1); assert.equal(s.syncs.deleted, 1); assert.equal(s.textures.deleted, 1);
});

test('programs keep deleted shaders live until detach and release them on failed links', () => {
  const { outputFiles } = buildSync({ entryPoints: [new URL('../src/gpu-webgl2-programs.ts', import.meta.url).pathname],
    bundle: true, platform: 'browser', format: 'iife', globalName: 'testGpu', write: false });
  const programs = { a: { vertex: '', fragment: '', binds: {} }, b: { vertex: '', fragment: '', binds: {} } };
  const { ProgramLinker } = new Function('matchMedia', 'window', 'SHADERS', `${outputFiles[0].text}; return testGpu;`)(() => ({ matches: false }), { setTimeout() {} }, programs);
  let success = true;
  const gl = { getExtension: () => null, createProgram: () => ({}), createShader: () => ({}), shaderSource() {},
    compileShader() {}, attachShader() {}, deleteShader() {}, linkProgram() {}, getProgramParameter: () => success,
    detachShader() {}, useProgram() {}, deleteProgram() {}, getShaderInfoLog: () => '', getProgramInfoLog: () => '' };
  const r = new ResourceTracker(), linker = new ProgramLinker(gl, () => {}, r);
  linker.warm('a', false);
  assert.equal(r.snapshot().shaders.live, 2);
  linker.link('a'); assert.equal(r.snapshot().shaders.deleted, 2);
  success = false; assert.throws(() => linker.link('b'));
  const s = r.snapshot();
  assert.equal(s.shaders.live, 0); assert.equal(s.shaders.deleted, 4);
  assert.equal(s.programs.live, 1); assert.equal(s.programs.deleted, 1);
});

test('queries and uniform buffers follow completion, reallocation and context loss', async () => {
  const gl = {
    UNIFORM_BUFFER: 1, DYNAMIC_DRAW: 2, QUERY_RESULT_AVAILABLE: 3, QUERY_RESULT: 4,
    createBuffer: () => ({}), bindBufferBase() {}, bufferData() {}, createQuery: () => ({}), beginQuery() {}, endQuery() {},
    getQueryParameter: (q, key) => key === 3 ? true : 2000000, getParameter: () => false, deleteQuery() {}, isContextLost: () => false,
  };
  const back = Object.assign(Object.create(WebGl2.prototype), {
    gl, resources: new ResourceTracker(), buffers: [], fences: [], timings: [], lossGeneration: 0,
    programs: { slot: () => 0, count: 0, making: false }, timerExt: { TIME_ELAPSED_EXT: 5, GPU_DISJOINT_EXT: 6 },
    timing: false, watch() {},
  });
  back.uniform(1, new ArrayBuffer(64)); back.uniform(1, new ArrayBuffer(16));
  const timer = back.timer(); const result = timer.end();
  assert.equal(back.resourceStats().buffers.bytes, 16);
  assert.equal(back.resourceStats().buffers.peakBytes, 64);
  assert.equal(back.resourceStats().queries.live, 1);
  back.tick(); assert.equal(await result, 2);
  assert.equal(back.resourceStats().queries.deleted, 1);
  back.lose(); back.lose();
  const s = back.resourceStats();
  assert.equal(s.buffers.lost, 1); assert.equal(s.buffers.live, 0); assert.equal(s.buffers.peakBytes, 64);
});

test('shared restoration storage counts once until the last deferred drop clears', () => {
  const gpu = new HeldGpu(() => {});
  gpu.back = { texture: () => ({}), write() {}, drop() {}, resourceStats: () => ({}) };
  const data = new Uint8Array(128);
  const textures = [0, 64].map(i => {
    const t = gpu.texture('test', 4, 4, 'rgba8unorm');
    gpu.write(t, data.subarray(i, i + 64));
    return t;
  });
  assert.equal(gpu.resources().restoreBytes, 128);
  for (const t of textures) gpu.drop(t);
  assert.deepEqual(gpu.resources(), { restoreBytes: 128, pendingDropBytes: 128 });
  gpu.begin();
  assert.deepEqual(gpu.resources(), { restoreBytes: 0, pendingDropBytes: 0 });
});

test('each colour slot follows both moving water attachments without retaining their combinations', () => {
  let bound;
  const gl = {
    FRAMEBUFFER: 0, COLOR_ATTACHMENT0: 0, createFramebuffer: () => [], bindFramebuffer: (_, fb) => { bound = fb; },
    framebufferTextureLayer: (_, k, tex, level, layer) => { bound[k] = [tex, layer]; },
    drawBuffers() {}, deleteTexture() {}, deleteFramebuffer() {},
  };
  const back = Object.assign(Object.create(WebGl2.prototype), { gl, resources: new ResourceTracker(), framebuffers: new Map() });
  const [colour, flow, foam, snow] = [1, 2, 3, 4].map(id => ({ id, tex: id }));
  for (let water = 0; water < 72; water++) for (let slot = 0; slot < 8; slot++) {
    const targets = [colour, flow, foam, snow].map(t => ({ t, layer: t === flow || t === foam ? water : slot }));
    const fb = back.framebuffer(targets);
    assert.deepEqual(fb, [[1, slot], [2, water], [3, water], [4, slot]]);
    assert.equal(back.framebuffer(targets), fb);
  }
  const dry = back.framebuffer([{ t: colour, layer: 0 }, null, null, { t: snow, layer: 0 }]);
  assert.equal(dry[1], undefined);
  assert.equal(back.resourceStats().framebuffers.live, 9);
  back.drop(flow);
  assert.equal(back.resourceStats().framebuffers.live, 1);
});
