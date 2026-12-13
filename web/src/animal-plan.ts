// Which packs of the animals' cells the array is to hold (animal-store.ts, animal-array.ts): what the animals in view need, the largest on the screen first, each at the size its length
// on the screen needs, as far as the array's room goes; the others get a size less. Pure: numbers in, numbers out.

/** The sizes a pack is baked at, how many texels long the animal's body is (web/textures/bake/animal-pack.cjs `SIZES`). */
export const SIZES = [48, 96, 192, 384];
/** How many texels of the sprite a device pixel needs at least (animal-pack.cjs `TEXELS_A_PIXEL`): a body this many device pixels long is drawn from the size that is
 * this much of them, or more. */
export const TEXELS_A_PIXEL = 1;
/** The share of the array's room the packs the plan asks for may take: the shelves leave some of it unused. */
export const ROOM_FILL = 0.85;

/** A pack of an animal: its walk and stand cells (`base`) or its run cells (`run`). */
export type PackName = 'base' | 'run';
/** An animal baked (web/textures/animals.json): its name, its first cell, how many it has, the sizes its packs are baked at, the ranges of cells ([first, count]) of each pack and each pack's cost at each size (the texels of its cells' boxes, the sum of their widths and heights, their number). */
export interface Baked { name: string; first: number; cells: number; sizes: number[]; packs: Partial<Record<PackName, [number, number][]>>; cost: Partial<Record<PackName, [number, number, number][]>> }

/** An animal in view: its number, how many pixels of the screen its longest body is, and whether a body of it runs (its run's pack is wanted). */
export interface Sight { ent: number; px: number; run: boolean }
/** A pack the array is to hold: the animal, its pack and the size (an index of `SIZES`). */
export interface Want { ent: number; pack: PackName; size: number }

/** What the plan reads of the animals baked: the largest size of each (an index of `SIZES`) and the texels (their rectangles, with the levels) a pack takes at each size. */
export interface Costs { largest(ent: number): number; texels(ent: number, pack: PackName, size: number): number; hasRun(ent: number): boolean }

/** The size (an index of `SIZES`) a body `px` pixels long needs, at most `largest`. */
export function sizeNeeded(px: number, largest: number): number {
  const at = SIZES.findIndex(s => s >= TEXELS_A_PIXEL * px);
  return Math.min(at < 0 ? SIZES.length - 1 : at, largest);
}

/** What the plan reads of `animals` when each cell keeps `gap` clear texels about it (its box's width and height each count once, its corner texels once). */
export function costsOf(animals: Baked[], gap: number): Costs {
  return {
    largest: ent => animals[ent].sizes.length - 1,
    texels: (ent, pack, size) => {
      const c = animals[ent].cost[pack];
      if (!c) return 0;
      const [box, edge, cells] = c[Math.min(size, c.length - 1)];
      return box + gap * edge + gap * gap * cells;
    },
    hasRun: ent => !!animals[ent].cost.run,
  };
}

/** The cells of animal `animal`'s pack `pack`, in the pack's order (the bake's: ascending). */
export function cellsOfPack(animal: Baked, pack: PackName): number[] {
  return (animal.packs[pack] ?? []).flatMap(([first, n]) => Array.from({ length: n }, (_, j) => first + j));
}

/** The size (an index of `SIZES`) a body is drawn from where the packs of the sizes `have` (ascending) are held and it needs `need`: the smallest that is `need` or larger, else the largest held (none: none held). */
export function sizeDrawn(have: number[], need: number): number | undefined {
  return have.find(s => s >= need) ?? have.at(-1);
}

/** What the array is to hold: the packs of the animals in view in the order to load them, and the kinds of the world whose smallest size stays loaded. */
export interface Plan { wants: Want[]; floors: number[] }

/** The packs to hold in an array of `room` texels. The smallest size of every kind in view and of the kinds that live in the world (`world`) is reserved first, so no kind is ever
 * missing (those of the world stay loaded: `floors`); then the animals in view (`sights`) from the largest on the screen get the size they need (their run's pack at the same size
 * where a body of it runs), a size less where it does not fit with those before it, and no run where even the smallest size does not fit. The sizes are at most `cap(ent)` (an index
 * of `SIZES`; below 0: none of that animal). */
export function plan(sights: Sight[], world: number[], costs: Costs, room: number, cap: (ent: number) => number): Plan {
  const wants: Want[] = [], floors: number[] = [], budget = room * ROOM_FILL, low = (ent: number) => costs.texels(ent, 'base', 0);
  const ordered = [...sights].filter(s => cap(s.ent) >= 0).sort((a, b) => b.px - a.px);
  let used = 0;
  for (const ent of world) if (cap(ent) >= 0 && !floors.includes(ent)) { floors.push(ent); used += low(ent); }
  for (const s of ordered) if (!floors.includes(s.ent)) used += low(s.ent);
  for (const s of ordered) {
    // (The smallest size is paid for already; where it is the world's it stays, where it is not the bigger size takes its place.)
    const stays = floors.includes(s.ent), run = s.run && costs.hasRun(s.ent);
    const extra = (z: number, withRun: boolean) => (stays ? (z > 0 ? costs.texels(s.ent, 'base', z) : 0) : costs.texels(s.ent, 'base', z) - low(s.ent)) + (withRun ? costs.texels(s.ent, 'run', z) : 0);
    let size = sizeNeeded(s.px, Math.min(costs.largest(s.ent), cap(s.ent)));
    while (size > 0 && used + extra(size, run) > budget) size--;
    const withRun = run && used + extra(size, true) <= budget;
    wants.push({ ent: s.ent, pack: 'base', size });
    if (withRun) wants.push({ ent: s.ent, pack: 'run', size });
    used += extra(size, withRun);
  }
  return { wants, floors };
}
