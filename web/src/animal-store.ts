// The animals' sprites on the card, by need. One array of a fixed size for the device (`SPRITE_SIDE`, `SPRITE_LAYERS`: the room it has) holds the cells of the packs of the animals in view
// (web/textures/bake/animals.cjs: for each animal a `base` pack and a `run` pack, each at sizes of 48, 96, 192 and 384 texels of its body's length, in files beside the page
// `animals/<name>-<pack>-<size>.png`); the packs are shelved in it (animal-shelves.ts), three mip levels of each cell made by the detail's worker (detail-worker.ts) and written
// level by level, and a lookup texture (animal-lookup.ts) tells the shaders where each cell lies. Each frame the live layer says which animals are in view and how long their
// longest body is on the screen (`animalsSeen`); `animalsStep` asks the plan (animal-plan.ts) which packs to hold, loads those that are missing, the largest on the screen first,
// and draws each animal from the smallest pack it has that is at least as large as it needs, else the largest it has. A pack that is not wanted stays till the room is
// needed: then the least used leaves first, never one that is drawn from now or the smallest size of a kind that lives in the world. All is let go once no animal has been in
// view for a while (`IDLE_MS`).
import { Gpu, TOUCH_SCREEN, Texture } from './gpu';
import { Book, Size } from './animal-shelves';
import { Lookup } from './animal-lookup';
import { Costs, SIZES, Sight, plan, sizeNeeded } from './animal-plan';
import { schedule } from './schedule';
import { trace } from './trace';

type PackName = 'base' | 'run';
/** An animal baked (web/textures/animals.json): its first cell, how many it has, the sizes its packs are baked at, the ranges of cells ([first, count]) of each pack and each pack's cost at each size (the texels of its cells' boxes, the sum of their widths and heights, their number). */
interface Entry { name: string; first: number; cells: number; sizes: number[]; packs: Partial<Record<PackName, [number, number][]>>; cost: Partial<Record<PackName, [number, number, number][]>> }
declare const ANIMALS: { entries: Entry[] };

/** The side of a layer of the array, texels, the layers and the mip levels each cell keeps. A screen touched with a finger (whose browser gives a page little memory) has 19 layers of 512 with 2 levels (23.75 MiB),
 * any other 18 of 1024 with 3 (94.5 MiB). A body drawn smaller than its size's texels reads the lower levels; its size is chosen to be no more than about twice as large as the body. */
const SPRITE_SIDE = TOUCH_SCREEN ? 512 : 1024, SPRITE_LAYERS = TOUCH_SCREEN ? 19 : 18, SPRITE_LEVELS = TOUCH_SCREEN ? 2 : 3;
/** The clear texels about a cell in its rectangle, in all: one texel of the lowest level on each side, so the sampler's reads at any level never reach another cell's texels. */
const SPRITE_GAP = 2 ** SPRITE_LEVELS;
/** The largest size (texels of the body's length) loaded where the card has little room: a screen touched with a finger gets no more than this. */
const SIZE_MOST_TOUCH = 192;
/** Packs fetched and decoded at once. */
const LOADS_AT_ONCE = 2;
/** The texels of cells written to the card a frame at most (each frame sends 1 MB at the most), so no frame stops for a pack. */
const TEXELS_A_FRAME = 1 << 18;
/** The sprites are let go once no frame has found an animal in view for this long, ms. Judged by frames (`animalsStep`), not by a timer: a slow card draws a frame a minute. */
const IDLE_MS = 60000;
/** A size whose pack found no room is not asked for again for this long, ms. */
const RETRY_MS = 5000;

/** What a pack's worker sends: its cells' table, then each cell's levels. */
interface Head { frame: number; cells: { x: number; y: number; w: number; h: number; lox: number; loy: number }[] }
/** A pack in the array: its animal, pack and size (an index of `SIZES`), its frame's side and its cells (in the pack's order). */
interface Resident { ent: number; pack: PackName; size: number; frame: number; cells: Head['cells'] }
/** A pack on its way: its job's number, what it is, what the worker made of it so far and how many cells are written. */
interface Load { job: number; key: string; ent: number; pack: PackName; size: number; head: Head | null; made: { i: number; levels: Uint8Array[] }[]; written: number; began: number }

const animalEntries = (): Entry[] => ANIMALS.entries;
const spritePackKey = (ent: number, pack: PackName, size: number) => `${ent}/${pack}/${size}`;
const PACK_NAMES: PackName[] = ['base', 'run'];

const packCosts: Costs = {
  largest: ent => animalEntries()[ent].sizes.length - 1,
  texels: (ent, pack, size) => {
    const c = animalEntries()[ent].cost[pack];
    if (!c) return 0;
    const [box, edge, cells] = c[Math.min(size, c.length - 1)];
    return box + SPRITE_GAP * edge + SPRITE_GAP * SPRITE_GAP * cells;
  },
  hasRun: ent => !!animalEntries()[ent].cost.run,
};

/** The cells of an animal's pack, in the pack's order (the bake's: ascending). */
const packCells = (ent: number, pack: PackName): number[] => (animalEntries()[ent].packs[pack] ?? []).flatMap(([first, n]) => Array.from({ length: n }, (_, j) => first + j));

/** What the store holds on `gpu`: the array, the packs in it and where each cell is; `held` while the view moves. */
let spriteCard: { gpu: Gpu; sent: () => void } | null = null;
let spriteArray: Texture | null = null, blankArray: Texture | null = null, packBook: Book | null = null, cellLookup: Lookup | null = null, packWorker: Worker | null = null;
let cellsHeld = false, writeFrame = 0, jobsMade = 0, packClock = 0, packsLacking = false, animalsSeenAt = -Infinity;
const packsIn = new Map<string, Resident>();
const packsComing = new Map<number, Load>();
/** The size each pack is drawn from now (an index of `SIZES`), and the size each animal in view needs, as the last step found. */
const drawnSize = new Map<string, number>(), sizesNeeded = new Map<number, number>();
/** The sizes that found no room, till when. */
const sizesCapped = new Map<number, { size: number; until: number }>();
/** The packs that failed to load (not asked for again). */
const packsFailed = new Set<string>();
/** What a frame found in view (`animalsSeen`), and the kinds that live in the world (`animalsWorld`), and of them those whose smallest size is held. */
const animalsInView = new Map<number, Sight>();
let worldEnts: number[] = [], worldFloors: number[] = [], packsKept = new Set<string>();

const cellLookupOf = (): Lookup => (cellLookup ??= new Lookup(animalEntries().reduce((n, e) => n + e.cells, 0)));

/** Animal `ent`'s longest body, `lengthM` m, is in view where a pixel of the screen takes `e` m; `run`: some body of it runs. */
export function animalsSeen(ent: number, lengthM: number, run: boolean, e: number): void {
  const was = animalsInView.get(ent), px = lengthM / e;
  animalsInView.set(ent, { ent, px: Math.max(px, was?.px ?? 0), run: run || !!was?.run });
}

/** The animals the kinds of the world are drawn as (their smallest size stays loaded). */
export function animalsWorld(ents: number[]): void { worldEnts = ents; }

/** The card the sprites are sent to, and what hears that a pack came into use. */
export function animalsAttach(gpu: Gpu, sent: () => void): void { spriteCard = { gpu, sent }; }

/** Hold the cells that come (the map holds them while the view moves), or write them. */
export function animalsHold(hold: boolean): void {
  if (hold === cellsHeld) return;
  cellsHeld = hold;
  if (!cellsHeld) writeCellsSoon();
}

/** Whether packs are on their way, or an animal in view still lacks the size it needs. */
export function animalsComing(): boolean { return packsComing.size > 0 || packsLacking; }

/** The array of sprites on `gpu`: once a pack is loading, else a blank one of one texel (`animals.w` is 1: no animal is drawn). */
export function groundAnimals(gpu: Gpu): Texture {
  if (spriteCard?.gpu === gpu && spriteArray) return spriteArray;
  return (blankArray ??= gpu.texture('animals', 1, 1, 'rgba8unorm-srgb', 2, 1));
}

/** The lookup of the cells on `gpu` (animal-lookup.ts). */
export function animalLookup(gpu: Gpu): Texture { return cellLookupOf().texture(gpu); }

/** The largest size an animal is loaded at on this card (an index of `SIZES`). */
const sizeMostOnCard = (): number => (TOUCH_SCREEN ? SIZES.indexOf(SIZE_MOST_TOUCH) : SIZES.length - 1);

/** Whether pack `pack` of animal `ent` is in the array at `size` or larger. */
const hasPack = (ent: number, pack: PackName, size: number): boolean => SIZES.some((_, s) => s >= size && packsIn.has(spritePackKey(ent, pack, s)));

/** Point the lookup's cells of animal `ent`'s pack `pack` at its pack of size `size`, or at none. */
function pointCells(ent: number, pack: PackName, r: Resident | null): void {
  const at = r ? packBook!.packs.get(spritePackKey(ent, pack, r.size))!.places : [];
  packCells(ent, pack).forEach((cell, j) => {
    const c = r?.cells[j], p = at[j];
    cellLookupOf().set(animalEntries()[ent].first + cell, c ? { layer: p.layer, x: p.x + SPRITE_GAP / 2, y: p.y + SPRITE_GAP / 2, frame: r!.frame, lox: c.lox, loy: c.loy, w: c.w, h: c.h } : null);
  });
}

/** Draw animal `ent`'s pack `pack` from the smallest size it has that is `need` or larger, else the largest it has; whether that changed what is drawn. */
function drawFrom(ent: number, pack: PackName, need: number): boolean {
  const have = SIZES.map((_, s) => s).filter(s => packsIn.has(spritePackKey(ent, pack, s)));
  const size = have.find(s => s >= need) ?? have.at(-1), was = drawnSize.get(`${ent}/${pack}`);
  if (size === was) return false;
  pointCells(ent, pack, size === undefined ? null : packsIn.get(spritePackKey(ent, pack, size))!);
  if (size === undefined) drawnSize.delete(`${ent}/${pack}`); else drawnSize.set(`${ent}/${pack}`, size);
  return true;
}

/** Packs `keys` left the array: all of them leave first, then each animal whose pack left is drawn from what stays (so none is pointed at a pack that is leaving). */
function packsLeft(keys: string[]): void {
  const gone = keys.flatMap(key => packsIn.get(key) ?? []);
  for (const r of gone) { const key = spritePackKey(r.ent, r.pack, r.size); packsIn.delete(key); packBook!.remove(key); }
  for (const r of gone) drawFrom(r.ent, r.pack, sizesNeeded.get(r.ent) ?? 0);
}

/** Start the pack of animal `ent` at `size`: fetch it and hand it to the worker. */
function beginPack(ent: number, pack: PackName, size: number): void {
  const key = spritePackKey(ent, pack, size), job = ++jobsMade, load: Load = { job, key, ent, pack, size, head: null, made: [], written: 0, began: performance.now() };
  packsComing.set(job, load);
  const file = `animals/${animalEntries()[ent].name}-${pack}-${SIZES[size]}.png`;
  fetch(file).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${file}: ${r.status}`)))).then(bytes => {
    if (packsComing.get(job) !== load) return;
    if (!packWorker) {
      const source = document.getElementById('detail-src')?.textContent ?? '';
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      packWorker = new Worker(url);
      URL.revokeObjectURL(url);
      packWorker.onmessage = packHeard;
    }
    packWorker.postMessage({ pack: bytes, levels: SPRITE_LEVELS, job }, [bytes]);
  }).catch(e => giveUp(load, String(e instanceof Error ? e.message : e), true));
}

/** The worker said something of a pack. */
function packHeard(e: MessageEvent<{ job: number; frame?: number; cells?: Head['cells']; cell?: number; levels?: Uint8Array[]; packWhole?: boolean; error?: string }>): void {
  const m = e.data, load = packsComing.get(m.job);
  if (!load) return;
  if (m.error) return giveUp(load, m.error, true);
  if (m.cells) return roomFor(load, { frame: m.frame!, cells: m.cells });
  if (m.levels) { load.made.push({ i: m.cell!, levels: m.levels }); writeCellsSoon(); }
}

/** The pack's cells are known: find them room (the least used packs that are not kept leave if it takes it; the last base pack of a kind never). */
function roomFor(load: Load, head: Head): void {
  const sizes: Size[] = head.cells.map(c => [c.w + SPRITE_GAP, c.h + SPRITE_GAP]);
  const got = (packBook ??= new Book(SPRITE_LAYERS, SPRITE_SIDE)).add(load.key, load.pack === 'base' ? `${load.ent}` : null, sizes, ++packClock, k => packsKept.has(k) || [...packsComing.values()].some(l => l.key === k));
  packsLeft(got.evicted);
  if (!got.places) return giveUp(load, 'no roomFor', false);
  spriteArray ??= spriteCard!.gpu.texture('animals', SPRITE_SIDE, SPRITE_SIDE, 'rgba8unorm-srgb', SPRITE_LAYERS, SPRITE_LEVELS);
  load.head = head;
}

/** A pack is given up: its room is given back; where `broken`, it is not asked for again, else its size is not asked for for a while. */
function giveUp(load: Load, why: string, broken: boolean): void {
  if (!packsComing.delete(load.job)) return;
  packBook?.remove(load.key);
  if (broken) packsFailed.add(load.key); else sizesCapped.set(load.ent, { size: load.size - 1, until: performance.now() + RETRY_MS });
  trace('animals-packsFailed', { key: load.key, why });
}

/** Write the cells that came, at the next frame. */
function writeCellsSoon(): void {
  if (!writeFrame && !cellsHeld) writeFrame = schedule.next(() => { writeFrame = 0; writeCellsNow(); });
}

/** Write the cells that came to the card, `TEXELS_A_FRAME` texels at the most: each level of a cell is a box of its place. */
function writeCellsNow(): void {
  if (cellsHeld || !spriteCard || !spriteArray) return;
  let budget = TEXELS_A_FRAME;
  for (const load of [...packsComing.values()]) {
    const laid = packBook!.packs.get(load.key);
    while (load.head && laid && load.made.length && budget > 0) {
      const { i, levels } = load.made.shift()!, c = load.head.cells[i], p = laid.places[i];
      levels.forEach((d, k) => spriteCard!.gpu.writeBox(spriteArray!, d, [(p.x + SPRITE_GAP / 2) >> k, (p.y + SPRITE_GAP / 2) >> k, c.w >> k, c.h >> k], k, p.layer));
      budget -= c.w * c.h;
      if (++load.written === load.head.cells.length) packWhole(load);
    }
  }
  if ([...packsComing.values()].some(l => l.made.length)) writeCellsSoon();
}

/** Pack `load` is whole in the array: the animal is drawn from it where it is the size it needs, and the sizes below it that nothing holds are let go. */
function packWhole(load: Load): void {
  packsComing.delete(load.job);
  packsIn.set(load.key, { ent: load.ent, pack: load.pack, size: load.size, frame: load.head!.frame, cells: load.head!.cells });
  drawFrom(load.ent, load.pack, sizesNeeded.get(load.ent) ?? 0);
  const drawn = drawnSize.get(`${load.ent}/${load.pack}`), floor = load.pack === 'base' && worldFloors.includes(load.ent);
  packsLeft(Array.from({ length: load.size }, (_, s) => s).filter(s => !(floor && s === 0) && s !== drawn).map(s => spritePackKey(load.ent, load.pack, s)));
  trace('animals-packWhole', { key: load.key, ms: Math.round(performance.now() - load.began) });
  spriteCard?.sent();
}

/** The sizes asked for now, in the order to load them: what the plan says, then the smallest size of the kinds of the world. */
function packsAsked(): { ent: number; pack: PackName; size: number }[] {
  const now = performance.now(), cap = (ent: number) => { const c = sizesCapped.get(ent); return c && c.until > now ? c.size : sizeMostOnCard(); };
  const p = plan([...animalsInView.values()], worldEnts, packCosts, SPRITE_LAYERS * SPRITE_SIDE * SPRITE_SIDE, ent => Math.min(cap(ent), sizeMostOnCard()));
  worldFloors = p.floors;
  return [...p.wants, ...p.floors.map(ent => ({ ent, pack: 'base' as PackName, size: 0 }))];
}

/** At each frame of the live layer, after its layers said what is in view (`animalsSeen`): draw each animal from the pack that suits its size, start the loads that are missing (the
 * largest on the screen first, the smallest size first where an animal has nothing yet), and let all go once no animal has been in view for `IDLE_MS`. */
export function animalsStep(): void {
  const now = performance.now();
  if (animalsInView.size) animalsSeenAt = now;
  else if (now - animalsSeenAt > IDLE_MS && (spriteArray || packsIn.size)) return releaseSprites();
  if (!spriteCard) return;
  const wanted = packsAsked();
  sizesNeeded.clear();
  for (const s of animalsInView.values()) sizesNeeded.set(s.ent, sizeNeeded(s.px, packCosts.largest(s.ent)));
  packsKept = new Set(worldFloors.map(ent => spritePackKey(ent, 'base', 0)));
  let changed = false;
  for (const [ent, need] of sizesNeeded) {
    for (const pack of PACK_NAMES) {
      changed = drawFrom(ent, pack, need) || changed;
      const size = drawnSize.get(`${ent}/${pack}`);
      if (size !== undefined) { packBook?.touch(spritePackKey(ent, pack, size), ++packClock); }
    }
  }
  if (changed) spriteCard.sent();
  packsLacking = false;
  for (const w of wanted) {
    if (hasPack(w.ent, w.pack, w.size) || packsFailed.has(spritePackKey(w.ent, w.pack, w.size))) continue;
    packsLacking = true;
    const size = w.pack === 'base' && !hasPack(w.ent, 'base', 0) ? 0 : w.size;
    if (packsComing.size >= LOADS_AT_ONCE || [...packsComing.values()].some(l => l.ent === w.ent && l.pack === w.pack) || packsFailed.has(spritePackKey(w.ent, w.pack, size))) continue;
    beginPack(w.ent, w.pack, size);
  }
  animalsInView.clear();
}

/** Everything is let go: the array, the packs and the lookup. */
function releaseSprites(): void {
  packsComing.clear();
  packWorker?.terminate();
  packWorker = null;
  if (spriteArray) spriteCard?.gpu.drop(spriteArray);
  spriteArray = null; packBook = null; cellLookup = null; packsLacking = false;
  packsIn.clear(); drawnSize.clear(); sizesNeeded.clear();
  trace('animals-released', {});
}

/** After the GPU lost what it held: the packs are loaded anew where animals are in view. */
export function animalsLost(): void {
  spriteArray = null; blankArray = null; packBook = null; cellLookup = null; packsLacking = false;
  packsComing.clear();
  packWorker?.terminate();
  packWorker = null;
  packsIn.clear(); drawnSize.clear(); packsFailed.clear();
}
