// Which packs of the animals' cells the array is to hold (animal-store.ts): what the animals in view need, the largest on the screen first, each at the size its length
// on the screen needs, as far as the array's room goes; the others get a size less. Pure: numbers in, numbers out.

/** The sizes a pack is baked at, how many texels long the animal's body is (web/textures/bake/animal-pack.cjs `SIZES`). */
export const SIZES = [48, 96, 192, 384];
/** How many texels of the sprite a pixel of the screen needs at least (animal-pack.cjs `TEXELS_A_PIXEL`): a body this many pixels long is drawn from the size that is
 * this much of them, or more. */
export const TEXELS_A_PIXEL = 0.7;
/** The share of the array's room the packs the plan asks for may take: the shelves leave some of it unused. */
export const FILL = 0.85;
/** The share of the array's room the smallest size of the kinds that live in the world may take. */
export const WORLD_SHARE = 0.5;

/** An animal in view: its number, how many pixels of the screen its longest body is, and whether a body of it runs (its run's pack is wanted). */
export interface Sight { ent: number; px: number; run: boolean }
/** A pack the array is to hold: the animal, its pack and the size (an index of `SIZES`). */
export interface Want { ent: number; pack: 'base' | 'run'; size: number }

/** What the plan reads of the animals baked: the largest size of each (an index of `SIZES`) and the texels (their rectangles, with the levels) a pack takes at each size. */
export interface Costs { largest(ent: number): number; texels(ent: number, pack: 'base' | 'run', size: number): number; hasRun(ent: number): boolean }

/** The size (an index of `SIZES`) a body `px` pixels long needs, at most `largest`. */
export function sizeNeeded(px: number, largest: number): number {
  const at = SIZES.findIndex(s => s >= TEXELS_A_PIXEL * px);
  return Math.min(at < 0 ? SIZES.length - 1 : at, largest);
}

/** What the array is to hold: the packs of the animals in view in the order to load them, and the kinds of the world whose smallest size stays loaded. */
export interface Plan { wants: Want[]; floors: number[] }

/** The packs to hold in an array of `room` texels: the smallest size of the kinds that live in the world (`world`) that fit in their share of the room stays loaded (`floors`); then
 * the animals in view (`sights`) from the largest on the screen, each at the size it needs (its run's pack at the same size where a body of it runs), a size less for an animal whose
 * size does not fit with those before it. The sizes are at most `cap(ent)` (an index of `SIZES`; below 0: none of that animal). */
export function plan(sights: Sight[], world: number[], costs: Costs, room: number, cap: (ent: number) => number): Plan {
  const wants: Want[] = [], floors: number[] = [], budget = room * FILL;
  let used = 0;
  for (const ent of world) {
    const cost = costs.texels(ent, 'base', 0);
    if (cap(ent) >= 0 && !floors.includes(ent) && used + cost <= room * WORLD_SHARE) { floors.push(ent); used += cost; }
  }
  for (const s of [...sights].sort((a, b) => b.px - a.px)) {
    // (The smallest size of a kind of the world is held already.)
    const held = floors.includes(s.ent) ? costs.texels(s.ent, 'base', 0) : 0;
    const run = s.run && costs.hasRun(s.ent);
    const cost = (z: number) => costs.texels(s.ent, 'base', z) - held + (run ? costs.texels(s.ent, 'run', z) : 0);
    const top = Math.min(costs.largest(s.ent), cap(s.ent));
    if (top < 0) continue;
    let size = sizeNeeded(s.px, top);
    while (size > 0 && used + cost(size) > budget) size--;
    if (used + cost(size) > budget) continue;
    wants.push({ ent: s.ent, pack: 'base', size });
    if (run) wants.push({ ent: s.ent, pack: 'run', size });
    used += cost(size);
  }
  return { wants, floors };
}
