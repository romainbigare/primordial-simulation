// The ground's detail up close (web/shaders/lib/detail.wgsl): photographs of ground seen from above, tiles of ground
// cover rendered from 3D models as the map sees them, and rendered plants (CC0, Poly Haven;
// web/textures/SOURCES.md), strip images beside the page that `STRIPS` names by group (`ground.jpg`, `ground2.jpg`, ...,
// a few layers a file; each also at smaller sides, `ground@128.jpg`, ...), each square of them a layer of one texture
// array with its mip levels down to one texel, which is its mean. Its layers are as large as the view needs
// (`sideFor`): a set of the next side is loaded as the view comes close, drawn from once whole. The map draws each at its
// real size as a change around the colour the world gives the ground (the image over its mean), so from afar, where the
// mips average it, the colour is the world's alone. The animals' sprites, a third of the layers, are an array of their own
// (`ANIMALS`): they are on the card only while animals can show (`animalsWanted`), and let go once no frame has for a while (`animalsTrim`).
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import { timed } from './cost';
import { trace } from './trace';
import { schedule } from './schedule';

/** The strips' files of each group, in its layers' order (web/textures/strips.json, written by the bake tools,
 * bake/split.py and bake/sprites.cjs, and put in the page by build.mjs). */
declare const STRIPS: Partial<Record<StripGroup, string[]>>;
/** The groups of the strips in their layers' order in the texture array (tex.wgsl's `*_FROM`): the photographs, the
 * ground cover, the fire's, the water's surface and foam, the snags, the rendered models, the heights of those that stand in water, the trees
 * (cut-outs) and the animals last (none until their sprites are baked, web/textures/bake/animals.cjs). */
const STRIP_GROUPS = ['ground', 'carpets', 'fire', 'water', 'snags', 'models', 'heights', 'trees', 'animals'] as const;
type StripGroup = typeof STRIP_GROUPS[number];

/** A set of the strips' layers, loaded and drawn from as one texture array: which groups it holds, the array drawn from
 * (whole) and the side of its layers, the load under way, and the side whose load failed last (none: null; it is not tried
 * again, so a file that is missing or broken is not fetched at every frame). */
interface LayerSet {
  label: string; groups: readonly StripGroup[];
  shown: { t: Texture; side: number } | null; loading: Loading | null; failedSide: number | null;
  blank: WeakMap<Gpu, Texture>;
}
const newSet = (label: string, groups: readonly StripGroup[]): LayerSet => ({ label, groups, shown: null, loading: null, failedSide: null, blank: new WeakMap() });
/** The ground's detail: every group but the animals', and the animals' (their strip is the last of the texture array of
 * the first, tex.wgsl; herd_marks.wgsl reads the second at binding `ANIMALS_BINDING`). */
const DETAIL = newSet('detail', STRIP_GROUPS.filter(g => g !== 'animals'));
const ANIMALS = newSet('animals', ['animals']);
const LAYER_SETS = [DETAIL, ANIMALS];

/** The side of each layer of the strips' files, texels (tex.wgsl's `*_TEX` and the rest: the photographs, the ground
 * cover, the fire's sprites and its photograph, the snags, the rendered models, the heights of those that stand in
 * water and the trees, as many layers as each strip holds), and the smaller sides their files are also kept at
 * (web/textures/bake/sizes.py: the mip levels the page makes from them). */
const PHOTO_SIDE = 512;
const SIDES = [64, 128, 256, PHOTO_SIDE];
/** The largest side loaded: on a screen touched with a finger (a phone's or a tablet's, whose browser gives a page
 * little memory) half the files' (about 90 MB with the levels of some 260 layers, not 360). The shaders read the side from the texture. */
const SIDE_MOST = TOUCH_SCREEN ? PHOTO_SIDE / 2 : PHOTO_SIDE;
/** The widest a layer lies on the ground, m: the rock's photograph repeats every 50 m (detail.wgsl `detail_m`); every
 * other layer (a photograph, a tile of cover, a plant) is narrower. A view whose pixel takes `e` m reads no layer
 * finer than this over `e` texels across (its mip level), so a side of that many shows the same picture. */
const SPAN_M = 50;
/** A set of layers is let go for one this many times smaller once the view needs no more (a zoom about one size does
 * not load the two over and over). */
const SHRINK = 4;

/** The view needs the detail where a pixel of the screen takes less than `DETAIL_LOAD_E` m (farther no layer is read
 * finer than its mean, which the blank texture gives too). */
const DETAIL_LOAD_E = 25;
/** The detail is loaded as for pixels this many times finer than the view's, so a zoom in finds it loaded. */
export const DETAIL_AHEAD = 3;
/** The animals' sprites (`ANIMALS`, a third of the layers: 98 MB of the card's at 512 texels a side) are let go once no animal
 * could show for this long, ms; a view that comes back to animals within it finds them. */
const ANIMALS_IDLE_MS = 60000;

/** The side of the layers a view whose pixel takes `e` m needs (`SPAN_M`), of `SIDES`, at most `SIDE_MOST`. */
function sideFor(e: number): number {
  return SIDES.find(s => s >= SPAN_M / e && s <= SIDE_MOST) ?? SIDE_MOST;
}

/** The blank texture's layers: an array of white texels (one layer would make a plain texture, not an array). */
const BLANK_LAYERS = 2;
/** Layers sent to the GPU a frame at most (each 1.4 MB with its levels at 512 texels a side): the strips go over some
 * frames, so no frame stops long for them, and each layer's levels are let go once sent. */
const LAYERS_A_FRAME = 4;
/** The GPU the detail is sent to (`sendDetail`) and what hears that a set of its layers is whole. */
let sending: { gpu: Gpu; sent: () => void } | null = null;
/** A set of layers being loaded (`loadSide`): the set, its number (a later load ends it), side, worker, texture, its layers (0 till
 * the strips' heads are read), those filled, their levels made and not yet sent, and the frame that sends the next;
 * and for the debug log (trace.ts): when it began, its files' MB, the ms its fetch took and the ms of the page's thread
 * its layers took to send. */
interface Loading {
  set: LayerSet; number: number; side: number; worker: Worker | null; t: Texture | null; layers: number; filled: number; made: { layer: number; levels: Uint8Array[] }[]; frame: number;
  began: number; mb: number; fetchMs: number; sendMs: number;
}
let loads = 0;

/** A cut-out texel shows where its cover is at least this (tex.wgsl `model_texel`, of the trees; detail-worker.ts
 * keeps it so in the mips). */
const CUT = 128;
/** The detail's texels are sRGB: the GPU reads them as light, and blends and filters them in light (tex.wgsl). */
const DETAIL_FORMAT = 'rgba8unorm-srgb';
/** Of each group, the layers of a strip that hold numbers, not colours, from its first: the fire's flames and puffs
 * (its first layer, which the page does not draw any more: see textures/SOURCES.md), the water's slopes, caustics and foam (all, river_water.wgsl) and the
 * heights of what stands in water (all, tex.wgsl), which detail-worker.ts writes so that they read back as those
 * numbers. */
const NUMBER_LAYERS: Partial<Record<StripGroup, number>> = { fire: 1, water: Infinity, heights: Infinity };

/** The strips' files of `set` beside the page at layers `side` texels a side (web/textures/bake/sizes.py), in their layers'
 * order, whether each is the trees' (cut-outs), how many of its first layers hold numbers (`NUMBER_LAYERS`) and whether its colours are premultiplied by
 * their cover (the animals': herd_marks.wgsl `animal_texel`). */
function stripFiles(set: LayerSet, side: number): [string, boolean, number, boolean][] {
  const at = (f: string) => (side === PHOTO_SIDE ? f : f.replace(/(\.[a-z]+)$/, `@${side}$1`));
  return set.groups.flatMap(g => (STRIPS[g] ?? []).map(f => [at(f), g === 'trees', NUMBER_LAYERS[g] ?? 0, g === 'animals'] as [string, boolean, number, boolean]));
}

/** The height of the image in `bytes`, px, read from its head (a PNG's IHDR, a JPEG's start of frame), so the layers
 * are known before any is decoded. */
function imageHeight(bytes: Uint8Array): number {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0) === 0x89504e47) return v.getUint32(20);
  for (let at = 2; at + 9 < bytes.length; at += 2 + v.getUint16(at + 2)) {
    const marker = v.getUint16(at);
    if (marker >= 0xffc0 && marker <= 0xffcf && marker !== 0xffc4 && marker !== 0xffc8 && marker !== 0xffcc) return v.getUint16(at + 5);
  }
  throw new Error('an image with no height in its head');
}

/** Strips decoded and handed to the worker that it has not finished, at most: a few, so the worker always has the
 * next while the page holds a few small decoded files (4 MB each) and never all of them. */
const STRIPS_AHEAD = 3;

/** Fetch the strips, decode them on the page (`STRIPS_AHEAD` ahead of the worker at most) and make their levels off
 * the page's thread (detail-worker.ts), so the page does not stop for them; each layer is sent to the GPU as it comes.
 * A failed fetch, decode or worker leaves the ground without its detail and says why (`detailFailure`). */
async function fetchDetail(l: Loading): Promise<void> {
  const files = stripFiles(l.set, l.side), current = () => l.set.loading === l;
  const bytes = await Promise.all(files.map(([f]) => fetch(f).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${f}: ${r.status}`))))));
  if (!current()) return;
  l.fetchMs = performance.now() - l.began;
  l.mb = bytes.reduce((n, b) => n + b.byteLength, 0) / 2 ** 20;
  const layers = bytes.map((b, k) => { try { return imageHeight(new Uint8Array(b)) / l.side; } catch (e) { throw new Error(`${files[k][0]}: ${e instanceof Error ? e.message : e}`); } });
  l.layers = layers.reduce((n, k) => n + k, 0);
  const source = document.getElementById('detail-src')?.textContent ?? '';
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), w = new Worker(url);
  URL.revokeObjectURL(url);
  l.worker = w;
  // The strips the worker has not finished, and what waits for one to finish (or for the worker to fail).
  let ahead = 0, finished = () => {}, failed = (_: Error) => {};
  const one = () => {
    const p = new Promise<void>((go, fail) => { finished = go; failed = fail; });
    p.catch(() => {}); // (a failure is thrown where it is awaited, not reported before)
    return p;
  };
  w.onmessage = (e: MessageEvent<{ layer: number; levels: Uint8Array[] }>) => {
    if (e.data.layer < 0) { ahead--; return finished(); }
    l.made.push(e.data);
    sendSoon(l);
  };
  w.onerror = e => failed(new Error(e.message || 'its worker failed'));
  let waiting = one();
  for (let k = 0, first = 0; k < files.length; first += layers[k++]) {
    while (ahead >= STRIPS_AHEAD) { await waiting; waiting = one(); }
    const strip = await createImageBitmap(new Blob([bytes[k]])).catch(e => Promise.reject(new Error(`${files[k][0]}: ${e}`)));
    if (!current()) { strip.close(); return; }
    w.postMessage({ strip, first, cutOut: files[k][1], numbers: files[k][2], premultiplied: files[k][3], side: l.side, cut: CUT }, [strip]);
    ahead++;
  }
  while (ahead > 0) { await waiting; waiting = one(); }
  w.terminate();
  l.worker = null;
}

/** The view's pixels take `e` m of the screen's: load the layers of the side a view `DETAIL_AHEAD` times closer needs
 * (`sideFor`) where they are fine enough to show (`DETAIL_LOAD_E`): a larger set as it comes close, a smaller one once
 * it needs `SHRINK` times less. */
export function detailSeen(e: number): void {
  seen(DETAIL, e, e / DETAIL_AHEAD < DETAIL_LOAD_E);
}

/** Load the layers of `set` for a view whose pixels take `e` m where it `needs` them, as `detailSeen` says. */
function seen(set: LayerSet, e: number, needs: boolean): void {
  const want = sideFor(e / DETAIL_AHEAD), have = set.loading?.side ?? set.shown?.side;
  if (want === set.failedSide) return;
  if (have === undefined ? needs : want > have || want * SHRINK <= have) loadSide(set, want);
}

/** The animals can show in a view whose pixels take `e` m of the screen's, now or as it comes `DETAIL_AHEAD` times closer
 * (creatures.ts, bodies.ts): their sprites are loaded at the side the view needs. */
export function animalsWanted(e: number): void {
  seen(ANIMALS, e, true);
  animalsNearAt = performance.now();
}
/** When a frame last found animals that can show (`animalsWanted`). */
let animalsNearAt = -Infinity;

/** At each frame of the live layer, after its layers decided what they draw (live-pass.ts): the animals' sprites are let go
 * once no frame has found animals for `ANIMALS_IDLE_MS`. Judged by frames, not by a timer: a slow card draws a frame a
 * minute, and a timer would let the sprites go between two frames that both find animals (and load them again, for ever). */
export function animalsTrim(): void {
  if (performance.now() - animalsNearAt > ANIMALS_IDLE_MS) { stopLoading(ANIMALS); dropShown(ANIMALS); }
}

/** Load the layers of `set` at `side` texels a side; the array drawn from stays till they are whole (`sendSoon`). */
function loadSide(set: LayerSet, side: number): void {
  trace(`${set.label}-load`, { side, drawn_side: set.shown?.side ?? 0, ended_side: set.loading?.side ?? null });
  stopLoading(set);
  const l: Loading = { set, number: ++loads, side, worker: null, t: null, layers: 0, filled: 0, made: [], frame: 0, began: performance.now(), mb: 0, fetchMs: 0, sendMs: 0 };
  set.loading = l;
  fetchDetail(l).catch(e => {
    if (set.loading !== l) return;
    // The load stops (nothing more of it is waited for: the picture settles), said on the page once and kept for the
    // cost line: the ground is drawn without its detail, or with the set before.
    stopLoading(set);
    set.failedSide = side;
    if (!detailFailed) reportError(new Error(`${set.label}: ${e instanceof Error ? e.message : e}`));
    detailFailed = String(e instanceof Error ? e.message : e);
    trace(`${set.label}-failed`, { side, text: detailFailed, ms: Math.round(performance.now() - l.began) });
  });
}

/** Stop the load of `set` under way: its worker, its texture and its levels not yet sent let go. */
function stopLoading(set: LayerSet): void {
  const l = set.loading;
  if (!l) return;
  l.worker?.terminate();
  schedule.cancel(l.frame);
  if (l.t) sending?.gpu.drop(l.t);
  set.loading = null;
}

/** The array `set` is drawn from is let go (the blank one is drawn from instead). */
function dropShown(set: LayerSet): void {
  if (set.shown) sending?.gpu.drop(set.shown.t);
  set.shown = null;
}

/** The detail's layers sent to the GPU, and all of the set (none known before the strips' heads are read), and the
 * side of the layers drawn from (0: none). */
export function detailSent(): [number, number, number] {
  const { loading, shown } = DETAIL, whole = shown?.t.layers ?? 0;
  return loading ? [loading.filled, loading.layers, shown?.side ?? 0] : [whole, whole, shown?.side ?? 0];
}

/** Why the detail last failed to load (null: it did not). */
let detailFailed: string | null = null;
export function detailFailure(): string | null { return detailFailed; }

/** Whether detail the view asked for is still to come (map.ts `settled` waits for it). */
export function detailComing(): boolean { return LAYER_SETS.some(set => set.loading !== null); }

/** Send the detail to `gpu` as its layers come, `LAYERS_A_FRAME` a frame; `sent` hears once a set is whole. */
export function sendDetail(gpu: Gpu, sent: () => void): void {
  sending = { gpu, sent };
  for (const set of LAYER_SETS) if (set.loading) sendSoon(set.loading);
}

/** After the GPU lost what it held (its textures are empty again): the sets drawn, or being loaded, are loaded anew. */
export function detailLost(): void {
  for (const set of LAYER_SETS) {
    const side = set.loading?.side ?? set.shown?.side;
    stopLoading(set);
    dropShown(set);
    if (side !== undefined) loadSide(set, side);
  }
}

/** Whether the layers that came wait to be sent to the GPU (the map holds them while the view moves, map-frame.ts `hold`). */
let held = false;

/** Hold the layers that come (`held`), or send them again. */
export function detailHeld(hold: boolean): void {
  if (hold === held) return;
  held = hold;
  if (!held) for (const set of LAYER_SETS) if (set.loading) sendSoon(set.loading);
}

/** Send the next layers of load `l` that came, at the next frame, while they are not held; once all are, draw from
 * them. */
function sendSoon(l: Loading): void {
  const s = sending, set = l.set;
  if (!s || l.frame || !l.made.length || held) return;
  l.frame = schedule.next(() => timed('detail', () => {
    l.frame = 0;
    if (set.loading !== l || held) return;
    const t0 = performance.now();
    l.t ??= s.gpu.texture(set.label, l.side, l.side, DETAIL_FORMAT, l.layers, Math.log2(l.side) + 1);
    for (const { layer, levels } of l.made.splice(0, LAYERS_A_FRAME)) {
      levels.forEach((d, k) => s.gpu.write(l.t!, d, k, layer));
      l.filled++;
    }
    l.sendMs += performance.now() - t0;
    if (l.filled < l.layers) return sendSoon(l);
    dropShown(set);
    set.shown = { t: l.t, side: l.side };
    set.loading = null;
    const ms = (v: number) => Math.round(v);
    trace(`${set.label}-done`, { side: l.side, layers: l.layers, mb: Math.round(l.mb * 10) / 10, total_ms: ms(performance.now() - l.began), fetch_ms: ms(l.fetchMs), page_send_ms: ms(l.sendMs) });
    s.sent();
  }));
}

/** The array of `set` on `gpu`: the whole set drawn from, else one white texel a layer (no detail). */
function arrayOf(set: LayerSet, gpu: Gpu): Texture {
  if (sending?.gpu === gpu && set.shown) return set.shown.t;
  let t = set.blank.get(gpu);
  if (!t) {
    t = gpu.texture(set.label, 1, 1, DETAIL_FORMAT, BLANK_LAYERS, 1);
    gpu.write(t, new Uint8Array(4 * BLANK_LAYERS).fill(255));
    set.blank.set(gpu, t);
  }
  return t;
}

/** The ground's detail on `gpu`. */
export function groundDetail(gpu: Gpu): Texture { return arrayOf(DETAIL, gpu); }

/** The animals' sprites on `gpu`: the whole set once loaded, else a blank one of one texel (`animals.w` is 1). */
export function groundAnimals(gpu: Gpu): Texture { return arrayOf(ANIMALS, gpu); }
