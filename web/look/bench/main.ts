// The bench's page (web/look/bench.mjs serves it): the page's own GPU wrapper (gpu.ts, gpu-webgl2.ts), programs (SHADERS) and animal sprites
// (detail.ts) with no world and no wasm. `window.bench` loads a scene (`load`) and draws it at a real time (`frame`): a still background,
// then the layers of the live layer (layers.ts) by the page's own `LivePass`, then the labels. A frame is drawn and read in one task, as the
// canvas keeps nothing between tasks.
import { compareCrowds } from './crowd';
import dayScene from './people.json';
import { peopleOf } from './people';
import { between } from '../../src/between';
import { AnimalStore } from '../../src/animal-store';
import { detailFailure, detailReady, detailUpload, detailWaiting, sendDetail } from '../../src/detail';
import { HeldGpu, openGpu } from '../../src/gpu';
import { LivePass } from '../../src/live-pass';
import { Backdrop, Ground } from './backdrop';
import { costOf } from './cost';
import { drawLabels } from './labels';
import { BenchCtx, BenchLive, LAYERS } from './layers';
import { animalIndex, CLOCK_S } from './herds';
import { DEFAULT_PX, Scene } from './scene';

/** The metres a square of the bench's map takes: the scene's origin is the middle of its one square. */
const CELL_M = 4096;
/** The longest wait for the animals' sprites to come, ms. */
const SPRITES_MOST_MS = 600000;
/** The longest wait for a program to be made, ms. */
const PROGRAM_MOST_MS = 600000;
/** A layer that lays out over frames does so at the clock this many seconds before the scene's start: what fades in is whole by then. */
const LAID_BEFORE_S = 10;
/** How often a wait looks again, ms. */
const POLL_MS = 20;

const sleep = (ms: number) => new Promise<void>(go => setTimeout(go, ms));

/** The bench's state: the canvas, the GPU on it, the live pass and the scene loaded. */
interface Bench {
  canvas: HTMLCanvasElement; gpu: HeldGpu; live: LivePass; backdrop: Backdrop;
  scene: Scene | null; ground: Ground | null; ctx: BenchCtx; layers: BenchLive[]; px: number; scale: number;
}
let bench: Bench | null = null;

/** The canvas, its GPU and the live pass, for a map `px` css px a side at `scale` device px a css px (once, then resized). */
function open(px: number, scale: number): Bench {
  if (bench) {
    bench.px = px; bench.scale = scale;
    bench.canvas.width = bench.canvas.height = Math.round(px * scale);
    bench.canvas.style.width = bench.canvas.style.height = `${px}px`;
    return bench;
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.round(px * scale);
  canvas.style.width = canvas.style.height = `${px}px`;
  document.body.appendChild(canvas);
  const gpu = openGpu(canvas, () => {});
  if (!gpu) throw new Error('no WebGL2');
  const ctx: BenchCtx = { gpu, map: { w: 1, h: 1, cell_m: CELL_M }, origin: [CELL_M / 2, CELL_M / 2], clockS: CLOCK_S, animals: new AnimalStore(() => {}) };
  return (bench = { canvas, gpu, live: new LivePass(), backdrop: new Backdrop(gpu), scene: null, ground: null, ctx, layers: [], px, scale });
}

/** Wait until `done` says so, ms at most. */
async function until(what: string, done: () => boolean, most: number): Promise<void> {
  const t0 = performance.now();
  while (!done()) {
    if (performance.now() - t0 > most) throw new Error(`waited ${most / 1000} s for ${what}`);
    const failed = detailFailure();
    if (failed) throw new Error(failed);
    await sleep(POLL_MS);
  }
}

/** The camera of `scene` at real time `t`: its middle, m from the map's corner. */
function centreAt(b: Bench, t: number): [number, number] {
  const c = b.scene!.camera.center, base = b.layers.map(l => l.follows?.(t)).find(f => f) ?? b.ctx.origin;
  return [base[0] + c[0], base[1] + c[1]];
}

/** Load `scene` (its ground picture `png`, if it has one, as bytes): make its layers, its programs and its animals' sprites. */
async function load(scene: Scene, png: number[] | null): Promise<{ ms: number }> {
  if (scene.people?.example === 'day') {
    const day = dayScene as unknown as Scene;
    scene.people = { ...day.people!, fast: scene.people.fast };
    scene.bodies = day.bodies;
  }
  if (scene.people?.crowd) scene.people = { ...scene.people, people: peopleOf(scene.people), crowd: undefined };
  const t0 = performance.now(), b = open(scene.camera.px ?? DEFAULT_PX, scene.camera.scale ?? 1);
  b.layers.forEach(l => l.drop?.());
  b.scene = scene;
  // On a flat background live bodies and signs use no terrain strips.
  const terrain = scene.plates || scene.shower || scene.fire || scene.blow || scene.bodies?.some(b => b.dead);
  if (terrain) sendDetail(b.gpu, () => {}, () => {});
  const map = scene.map ?? { w: 1, h: 1, cellM: CELL_M };
  b.ctx.map = { w: map.w, h: map.h, cell_m: map.cellM };
  b.ctx.origin = [(map.w * map.cellM) / 2, (map.h * map.cellM) / 2];
  b.ground = png ? { image: await createImageBitmap(new Blob([new Uint8Array(png)])), mpp: scene.background.mpp ?? scene.camera.mpp, center: scene.background.center ?? [0, 0] } : null;
  const made = LAYERS.map(l => [l, l.fill(scene, b.ctx)] as const).filter((p): p is [typeof p[0], BenchLive] => p[1] !== null);
  b.layers = made.map(p => p[1]);
  b.live.layers = b.layers;
  const programs = ['plate_copy', ...made.flatMap(p => p[0].programs)];
  programs.forEach(name => b.gpu.warm(name, true));
  await until(`programs ${programs.join(', ')}`, () => programs.every(name => b.gpu.ready(name)), PROGRAM_MOST_MS);
  // Make the empty lookup first. A sprite layer without it cannot list its animals to request their packs.
  if (b.layers.some(l => l.name === 'animals')) b.ctx.animals.upload(b.gpu, Infinity);
  // (The sprites are asked for by the frames that find animals in view, as the page's are: frames are drawn till they have come.)
  // (A scene with no bodies has no sprites to wait for: the array is made only once a pack is asked for.)
  await until('the animals\' sprites', () => { paint(0, true); while (b.ctx.animals.waiting() && b.ctx.animals.upload(b.gpu, Infinity) > 0); return (!terrain || detailReady()) && !b.ctx.animals.coming(); }, SPRITES_MOST_MS);
  // (A layer that lays out over frames is shown a frame first, and waited for.)
  if (b.layers.some(l => l.ready)) {
    await until('the layers laid out', () => {
      paint(scene.realtime ? 0 : -LAID_BEFORE_S);
      return b.layers.every(l => l.ready?.() ?? true);
    }, PROGRAM_MOST_MS);
  }
  return { ms: performance.now() - t0 };
}

/** Draw the loaded scene at real time `t` s from its start. */
function paint(t: number, loading = false): void {
  const b = bench!, scene = b.scene!, w = b.canvas.width, h = b.canvas.height, mpp = scene.camera.mpp, c = centreAt(b, t);
  // Ask for every planned look, including parts that appear later in the film.
  if (loading && scene.people) {
    for (const person of scene.people.people) for (const act of person.acts) b.ctx.animals.seen(animalIndex(act.animal), person.lengthM, false, mpp / b.scale);
    for (const part of scene.people.parts) b.ctx.animals.seen(animalIndex(part.animal), part.lengthM, false, mpp / b.scale);
  }
  between.hold(1, (b.ctx.clockS + t) * 1000);
  if (detailWaiting()) detailUpload(Infinity);
  b.gpu.begin();
  b.backdrop.draw({ w, h, at: [c[0] - b.ctx.origin[0], c[1] - b.ctx.origin[1]], mpp: mpp / b.scale }, scene.background, b.ground, scene.water);
  const map = b.ctx.map, s = map.cell_m / mpp;
  b.live.draw(b.gpu, { gpu: b.gpu, ox: b.px / 2 - c[0] / mpp, oy: b.px / 2 - c[1] / mpp, s, d: b.scale, w: b.px, h: b.px, map: { w: map.w, h: map.h, cellM: map.cell_m }, layerView: false, moment: between.now() }, { rect: [0, 0, w, h], trees: null });
  b.gpu.submit();
}

/** The picture of the loaded scene at real time `t` s from its start, as a PNG data URL: the canvas is read in the task that drew it. */
function frame(t: number): string {
  paint(t);
  const b = bench!, scene = b.scene!, w = b.canvas.width, h = b.canvas.height, mpp = scene.camera.mpp, c = centreAt(b, t);
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const g = out.getContext('2d')!;
  g.drawImage(b.canvas, 0, 0);
  drawLabels(g, scene, { scale: b.scale, centre: [c[0] - b.ctx.origin[0], c[1] - b.ctx.origin[1]], mpp, px: b.px }, t);
  return out.toDataURL('image/png');
}

/** What each program of the picture at `t` costs (cost.ts). */
function cost(t: number) {
  const b = bench!, w = b.canvas.width, h = b.canvas.height, out = document.createElement('canvas');
  out.width = w; out.height = h;
  const g = out.getContext('2d', { willReadFrequently: true })!;
  return costOf(b.gpu, () => paint(t), () => { g.drawImage(b.canvas, 0, 0); return g.getImageData(0, 0, w, h).data; });
}

(window as unknown as { bench: unknown }).bench = {
  crowds: () => compareCrowds(load, paint, frame), load, frame, cost,
  notes: async () => (await Promise.all(bench!.layers.map(l => l.notes?.()))).filter(n => n), memory: () => bench?.gpu.memory() ?? [], about: () => bench?.gpu.about() ?? '' };
