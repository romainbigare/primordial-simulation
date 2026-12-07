// What a kind's genes say of how its members go about: how many keep together (a herd, a pack, a mother with her young, or one
// alone). The rule is a stand-in (docs/numbers.md "The walk") until the genes of company are read here.

/** The members a group holds, as every kind has had them: a stand-in for the genes of company. */
const GROUP_SIZE = 12;
/** The body temperature, K, under which a kind is cold-bodied (its body keeps about the ground's usual temperature): such a kind
 * goes alone (a stand-in, docs/numbers.md "The walk"). */
const GROUND_USUAL_K = 288;

/** The members a group of a kind that keeps its body at `keepK` holds. */
export function groupSize(keepK: number): number {
  return keepK < GROUND_USUAL_K ? 1 : GROUP_SIZE;
}

/** The animals baked (web/textures/animals.json, animal-form.ts): by the library's order of the baked, the frames of its walk and
 * whether it grazes with its head down. */
declare const ANIMALS: { entries: { walk: number; graze: boolean }[] };
export const walkFrames = (animal: number): number => ANIMALS.entries[animal]?.walk ?? 0;
export const grazesAt = (animal: number): boolean => ANIMALS.entries[animal]?.graze ?? false;
