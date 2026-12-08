// What the page's node tests share: the compiled modules as the page holds them, and the animals as a bake would write them.
import { readFileSync } from 'node:fs';

/** A compiled module as the page holds it: one scope, imports and exports taken out (build.mjs `plain`). */
export const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
/** The baked animals, as the bake wrote them (`textures/animals.json`). */
export const ANIMALS = JSON.parse(readFileSync(new URL('../textures/animals.json', import.meta.url), 'utf8'));
export const BAKED = ANIMALS.entries.map(e => [e.name, e.length_m]);
/** The walk's modules as the page holds them: what a test of the walk asks for. */
/** A map with no ground known: no wall anywhere (the walk's `Nav`, walk-types.ts). */
const OPEN_NAV = { version: 0, known: () => true, depthAt: () => 0, canopyAt: () => 0, wall: () => false, speedShare: () => 1, path: (_b, from, to) => [from, to] };
export const walkOf = () => ({ OPEN_NAV, ...new Function('ANIMALS', `${['data', 'fields', 'earth', 'between', 'animal-form', 'kills', 'walk-types', 'walk-seed', 'walk-kinds', 'walk-layout', 'walk-census', 'herds', 'walk-route', 'walk-bouts', 'walk-group', 'walk-chase', 'walk-chases', 'walk-timetable', 'herd-places'].map(plain).join('\n')}\nreturn { timetableFor, herdsOf, herdAt, pickOf, pickOfSlot, herdSize, groupOf, browseShare, drinksADay, forageShare, canMove, keptShare, planChase, chases, chaseKey, STALK_MOST_S };`)(ANIMALS) });
/** Takers of one cell of squares (west, north, east, south): its slots (slot number, adults) of a 60 kg kind that walks at `walk` m/s. */
export const takersOf = ([west, north, east, south], slots, walk = 1.2) => ({ cells: [{ cell: 0, west, north, east, south, slots: slots.map(([slot, adults]) => ({ slot, root: slot, adults, young: 0, adultKg: 60, youngKg: 5, genes: { reach: -0.5, keep: 311, coat: 0.5, enzyme: -6.5, strength: -0.5 }, roamM: 10 ** 2.89, walkMs: walk, forageMs: 0.1 * walk, runMs: 4 * walk, standM: 1, perMJ: 3, work: 0.08, drinksPerDay: 1, sprintMs: 8 * walk, restW: 50, drinkFrom: 0, warmMs: walk })) }], flows: [], kills: [] });
