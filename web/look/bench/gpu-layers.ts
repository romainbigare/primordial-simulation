// The check of the renderer's layers of an array as pass targets and of its fences (gpu.ts, gpu-webgl2.ts), run by the scene
// `gpu-layers`: one pass draws into three layers of one array at once, one into a layer alone, one with a hole among its targets; each layer is
// read back and its bytes checked; then fences are sent and the `getSyncParameter` calls of each frame are counted against the fences open.
// The draw is a program of its own (not a page's), added to the page's table here. A wrong byte or a call too many throws, which the bench says;
// the numbers are said once on the page's console as `gpu-layers: ...`.
import { HeldGpu, Program, Target, Texture, programs } from '../../src/gpu';
import { USES, type Use } from '../../src/gpu-uses';
import { BenchCtx, BenchLayer, BenchLive, STILL } from './layers';
import type { LiveNeed } from '../../src/live-pass';

const NAME = 'gpu-layers';
/** The side of the small array, px, and its layers. */
const SIDE = 8, LAYERS_IN_ARRAY = 5;
/** The side of the big picture the fences' draws fill, px, the draws a job makes of it, and the jobs sent at once. */
const BIG_SIDE = 1024, BIG_DRAWS = 150, JOBS = 3;
/** The most frames the fences are waited for. */
const FRAMES_MOST = 3000;

/** A program with no bindings: it fills its target with red (output 0), green (1) and blue (2), the three outputs of a pass of three targets. */
const PROGRAM: Program = {
  of: NAME, without: [],
  vertex: '#version 300 es\nvoid main() { gl_Position = vec4(float(gl_VertexID & 1) * 2.0 - 1.0, float(gl_VertexID >> 1) * 2.0 - 1.0, 0.0, 1.0); }',
  fragment: '#version 300 es\nprecision highp float;\nlayout(location = 0) out vec4 a;\nlayout(location = 1) out vec4 b;\nlayout(location = 2) out vec4 c;\n'
    + 'void main() { a = vec4(1.0, 0.0, 0.0, 1.0); b = vec4(0.0, 1.0, 0.0, 1.0); c = vec4(0.0, 0.0, 1.0, 1.0); }',
  binds: {},
};
/** The ways it is drawn (gpu-uses.ts): into three layers at once, into one layer alone, and into a texture with blending. */
const USED: Use[] = [{ to: 'rgba8unorm', n: 3, blend: false }, { to: 'rgba8unorm', n: 1, blend: false }, { to: 'rgba8unorm', n: 1, blend: true }];

type Rgba = [number, number, number, number];
const RED: Rgba = [255, 0, 0, 255], GREEN: Rgba = [0, 255, 0, 255], BLUE: Rgba = [0, 0, 255, 255], YELLOW: Rgba = [255, 255, 0, 255];

/** A pass over `target` with, if `draws`, one draw of the program, and the frame sent. */
function fill(gpu: HeldGpu, target: Target | (Target | null)[], draws: boolean, clear?: number[], clip?: number[]): void {
  const p = gpu.pass(target, clear, clip);
  if (draws) p.draw(NAME, { rect: [0, 0, 1, 1], binds: {} }, false);
  p.end();
  gpu.submit();
}

/** Throw unless every texel of `bytes` (the layer `name` of a SIDE square, or its left half and right half) is `left` and `right`. */
function expect(name: string, bytes: Uint8Array, left: Rgba, right: Rgba = left): void {
  for (let k = 0; k < SIDE * SIDE; k++) {
    const want = k % SIDE < SIDE / 2 ? left : right, got = [...bytes.subarray(4 * k, 4 * k + 4)];
    if (got.some((v, i) => v !== want[i])) throw new Error(`gpu-layers: ${name} texel ${k} is [${got}], not [${want}]`);
  }
}

/** The bytes of the layers of a small array, after a pass of three layers at once, one of a layer alone with a clear inside a clip, and one with a hole. */
async function checkBytes(gpu: HeldGpu): Promise<string> {
  const array = gpu.texture(NAME, SIDE, SIDE, 'rgba8unorm', LAYERS_IN_ARRAY, 1, true);
  const layer = (k: number): Target => ({ of: array, layer: k });
  fill(gpu, [layer(0), layer(1), layer(2)], true);
  fill(gpu, layer(3), true, [0, 0, 0, 0]);
  fill(gpu, layer(3), false, [1, 1, 0, 1], [0, 0, SIDE / 2, SIDE]);
  fill(gpu, [layer(4), null, layer(2)], true);
  const read = await Promise.all([0, 1, 2, 3, 4].map(k => gpu.read(layer(k))));
  expect('layer 0 (of three)', read[0], RED);
  expect('layer 1 (of three)', read[1], GREEN);
  expect('layer 2 (of three, then of two with a hole)', read[2], BLUE);
  expect('layer 3 (alone, cleared inside a clip)', read[3], YELLOW, RED);
  expect('layer 4 (of two with a hole)', read[4], RED);
  gpu.drop(array);
  return 'layers 0-2 of one pass red, green, blue; layer 3 alone left yellow (clear in a clip) right red; layer 4 beside a hole red';
}

/** The `getSyncParameter` calls the page's context makes, counted. */
let syncCalls = 0;
function countSyncCalls(): void {
  const proto = WebGL2RenderingContext.prototype, real = proto.getSyncParameter;
  proto.getSyncParameter = function (...args: Parameters<typeof real>) { syncCalls++; return real.apply(this, args); };
}

/** The next frame. */
const frame = () => new Promise<number>(go => requestAnimationFrame(go));

/** Send `JOBS` jobs at once, each of many draws, and count the calls of each frame against the jobs open, with the page looking by itself
 * (`explicit`: false) or called at each frame's start (`HeldGpu.tick`). Returns what it saw. */
async function checkFences(gpu: HeldGpu, explicit: boolean): Promise<string> {
  const big: Texture = gpu.texture(NAME, BIG_SIDE, BIG_SIDE, 'rgba8unorm', 1, 1, true);
  await frame();
  if (explicit) gpu.tick();
  const jobs: { landed(): boolean }[] = [];
  for (let j = 0; j < JOBS; j++) {
    const p = gpu.pass(big);
    for (let d = 0; d < BIG_DRAWS; d++) p.draw(NAME, { rect: [0, 0, 1, 1], binds: {} }, true);
    p.end();
    jobs.push(gpu.submit());
  }
  let frames = 0, calls = 0, most = 0, before = syncCalls, open = JOBS;
  while (!jobs.every(j => j.landed())) {
    if (frames++ > FRAMES_MOST) throw new Error('gpu-layers: the fences did not land');
    await frame();
    if (explicit) gpu.tick();
    const made = syncCalls - before;
    if (made > open) throw new Error(`gpu-layers: ${made} calls in a frame that began with ${open} fences open`);
    calls += made; most = Math.max(most, made);
    before = syncCalls; open = jobs.filter(j => !j.landed()).length;
  }
  gpu.drop(big);
  return `${explicit ? 'ticked' : 'self-looking'}: ${JOBS} jobs landed in ${frames} frames, ${calls} calls in all, at most ${most} in a frame, never over the fences open (${JOBS} at first)`;
}

/** The layer that runs the checks once, when its scene is drawn first, and tells what they found. */
class GpuLayersCheck implements BenchLive {
  readonly name = 'interactions' as const;
  private result: Promise<void> | null = null;
  private failure: Error | null = null;
  private finished = false;
  constructor(private gpu: HeldGpu) {}
  frame(): LiveNeed {
    this.result ??= (async () => {
      const said = [await checkBytes(this.gpu)];
      // (Before the fences' counts: the reads above are waited for by the page's own look at its fences.)
      said.push(await checkFences(this.gpu, false), await checkFences(this.gpu, true));
      console.error(`gpu-layers: ${said.join(' | ')}`);
    })().catch(e => { this.failure = e; }).finally(() => { this.finished = true; });
    return STILL;
  }
  draw(): void {}
  ready(): boolean {
    if (this.failure) throw this.failure;
    return this.finished;
  }
}

export const gpuLayers: BenchLayer = {
  name: NAME,
  programs: [NAME],
  fill(scene, ctx: BenchCtx) {
    if (scene.name !== NAME) return null;
    programs()[NAME] = PROGRAM;
    USES[NAME] = USED;
    countSyncCalls();
    return new GpuLayersCheck(ctx.gpu as HeldGpu);
  },
};
