// What a kind's genes and the core's numbers say of how its members go about: how many keep together (a herd, a pack, or one
// alone), how a group's day divides, and whether a cold body can move. One rule for every kind (docs/numbers.md "The walk").
import { coldBodied, lengthOf } from '../animal-form';
import type { SquareSlot } from '../herd-cells';

/** A body of this mass, kg, or under lives alone: small bodies hide, and their food is spread too thin to share (Jarman 1974 class A). */
const SMALL_BODY_KG = 5;
/** A kind browses wholly where it feeds this many of its body lengths up or more, and grazes wholly where it feeds no higher than
 * the first (cattle, sheep and wildebeest feed under an eighth of their length up; roe deer, goats and giraffes from four tenths of it). */
const BROWSE_FROM = [0.15, 0.45];
/** A browser of under this mass, kg, that browses at least `BROWSER_SHARE` lives alone, or with its young: the small selective
 * browsers of Jarman 1974 class A (under about 20 kg). Larger browsers keep groups, smaller as they browse more: a pure browser keeps
 * `BROWSER_KEEPS` of the herd of a grazer of its mass (class B, 20 to 100 kg, groups of a few; Jarman 1974, the shares from memory). */
const SMALL_BROWSER_KG = 20, BROWSER_SHARE = 0.5, BROWSER_KEEPS = 0.25;
/** The most members of a drawn herd (Jarman 1974 class E, the very large unselective feeders: herds of hundreds; from memory). A
 * larger count goes in several groups. */
const HERD_MOST = 300;
/** The members of a herd of a pure grazer of 20 kg in country half open and half closed, and the power of its mass the herd grows as:
 * 3 at 20 kg, 30 at 100 kg and hundreds at 500 kg (Jarman 1974 classes C to E: 2 to 6, then 6 to 30, then hundreds). */
const HERD_AT_20KG = 3, HERD_EXP = 1.4, HERD_REF_KG = 20;
/** The fewest members a herd holds: fewer go alone. The land a kind's own herd is told in (`herdSize`). */
const HERD_LEAST = 2, HALF_OPEN = 0.5;
/** A herd is this many times as large in wholly open land as in half-open land and `HERD_CLOSED` times in wholly closed (Brashares,
 * Garland and Arcese 2000: group size follows openness), and the openness is told in steps of `OPEN_STEP` (a group's size does not
 * wander with the month's canopy). */
const HERD_OPEN = 1.6, HERD_CLOSED = 0.4, OPEN_STEP = 0.25;
/** A hunter hunts in a pack where the prey it can take, the heaviest in its square, weighs at least this share of its own mass and
 * the land is open at least `PACK_OPEN_LEAST` (Gittleman 1989: carnivores that take large prey hunt together; Packer, Scheel and
 * Pusey 1990). A pack is `PACK_AT_EQUAL` members where prey weighs as much as the hunter, as the square root of that ratio, and
 * as large again in open land as in half-open. */
const PACK_PREY_SHARE = 0.5, PACK_OPEN_LEAST = 0.5, PACK_AT_EQUAL = 4, PACK_LEAST = 2;
/** The share of a cold body's walking speed at its full work under which it rests (a body at under this share of its work is too
 * slow to feed or flee: Bennett 1990, from memory). */
const COLD_ACTIVE_KEPT = 0.5;
/** The share of the day a group is out eating where the core knows none yet (the middle of what its months say). */
const FORAGE_UNREAD = 0.1;
/** The drinks a day a group takes at most (a drink is a bout in an active window). */
const DRINKS_MOST = 4;
/** The share of its time a lone member stands head up watching, and the least a member of a group does (Elgar 1989: vigilance falls
 * as the group grows, about with the square root of its size). */
const VIGIL_ALONE = 0.4, VIGIL_LEAST = 0.05;

/** The share of a kind's browse, 0..1, of its `REACH` gene (log10 m) and its adult length, m. */
export function browseShare(reachLog: number, lengthM: number): number {
  const up = (10 ** reachLog / Math.max(lengthM, 1e-6) - BROWSE_FROM[0]) / (BROWSE_FROM[1] - BROWSE_FROM[0]), t = Math.min(Math.max(up, 0), 1);
  return t * t * (3 - 2 * t);
}

/** How a group of a kind keeps together: a herd that spreads out grazing, a pack that goes in a tight file, or one alone (with
 * its young: the young stand within a few lengths of the member they follow). */
export const enum Company { Alone, Herd, Pack }

/** What the walk needs of a kind to size and time its groups, from a square's slot. */
export type KindOf = Pick<SquareSlot, 'adultKg' | 'keep' | 'reach' | 'strength' | 'work' | 'drinks' | 'walkMs' | 'forageMs' | 'warmMs'>;

/** Whether a kind lives alone whatever it eats: a cold-bodied one (it moves only while its body keeps `COLD_ACTIVE_KEPT` of its
 * work), or a small one. */
const livesAlone = (k: Pick<KindOf, 'adultKg' | 'keep'>): boolean => coldBodied(k.keep) || k.adultKg <= SMALL_BODY_KG;

/** The members of a herd of a warm kind of over `SMALL_BODY_KG` that takes no prey, in land open `stepped` (in `OPEN_STEP`s): none
 * where it is a small browser. */
function herdOf(k: Pick<KindOf, 'adultKg' | 'reach'>, stepped: number): number {
  const browse = browseShare(k.reach, lengthOf(k.adultKg));
  if (browse >= BROWSER_SHARE && k.adultKg < SMALL_BROWSER_KG) return 0;
  return HERD_AT_20KG * (k.adultKg / HERD_REF_KG) ** HERD_EXP * (1 - browse * (1 - BROWSER_KEEPS)) * (HERD_CLOSED + (HERD_OPEN - HERD_CLOSED) * stepped);
}

/** The herd a kind keeps in land `HALF_OPEN`, from its genes and mass alone, members: 1 where it lives alone or takes prey (the
 * animal it is drawn as feeds in groups of about it: `pickOf`). It grows smoothly with the mass: a herd under one member is one. */
export const herdSize = (k: Pick<KindOf, 'adultKg' | 'keep' | 'reach' | 'strength'>): number =>
  livesAlone(k) || k.strength > 0 ? 1 : Math.max(herdOf(k, HALF_OPEN), 1);

/** The kind of company and the members of a group of kind `k` in country `open` (0 closed, 1 open: one minus the canopy over its
 * ground), where the heaviest prey it can take in its square weighs `preyKg` kg (0: none). The same for every group of the slot in
 * the square, whatever the count. */
export function groupOf(k: KindOf, open: number, preyKg: number): { company: Company; size: number } {
  const alone = { company: Company.Alone, size: 1 }, stepped = Math.round(open / OPEN_STEP) * OPEN_STEP;
  if (livesAlone(k)) return alone;
  if (k.strength > 0) {
    const ratio = preyKg / k.adultKg;
    if (ratio < PACK_PREY_SHARE || stepped < PACK_OPEN_LEAST) return alone;
    return { company: Company.Pack, size: Math.max(PACK_LEAST, Math.round(PACK_AT_EQUAL * Math.sqrt(ratio) * (0.5 + stepped))) };
  }
  const herd = herdOf(k, stepped);
  return herd < HERD_LEAST ? alone : { company: Company.Herd, size: Math.min(Math.round(herd), HERD_MOST) };
}

/** The share of its day a kind is out eating (the core's, `work`; a stand-in where it has none yet). */
export const forageShare = (k: Pick<KindOf, 'work'>): number => (k.work > 0 ? k.work : FORAGE_UNREAD);

/** The drinks a day of a kind, the core's (a share of a day's drink where it is under 1), at most `DRINKS_MOST`. */
export const drinksADay = (k: Pick<KindOf, 'drinks'>): number => Math.min(Math.max(k.drinks, 0), DRINKS_MOST);

/** The speed over the ground a forager makes good, m/s, as a mean over the time it is out eating: a grazer's is the core's `forageMs`
 * (its measured day range over its working time); a kind that takes prey searches at its walk (the strip of its sight, core `take`). */
export const foragePace = (k: Pick<KindOf, 'strength' | 'walkMs' | 'forageMs'>): number => (k.strength > 0 ? k.walkMs : k.forageMs);

/** The share of its work a body keeps now (its walk over its walk at full work, the core's), 1 where the core sent no full walk. */
export const keptShare = (k: Pick<KindOf, 'walkMs' | 'warmMs'>): number => (k.warmMs > 0 ? Math.min(k.walkMs / k.warmMs, 1) : 1);

/** Whether the kind can move now: a warm body always, a cold one while it keeps `COLD_ACTIVE_KEPT` of its work. */
export const canMove = (k: KindOf): boolean => !coldBodied(k.keep) || keptShare(k) >= COLD_ACTIVE_KEPT;

/** The share of its time a member of a group of `size` stands head up in the middle of foraging. */
export const vigilShare = (size: number): number => Math.max(VIGIL_ALONE / Math.sqrt(size), VIGIL_LEAST);

/** The animals baked (web/textures/animals.json, animal-form.ts): by the library's order of the baked, whether it grazes with its
 * head down. */
declare const ANIMALS: { entries: { graze: boolean }[] };
export const grazesAt = (animal: number): boolean => ANIMALS.entries[animal]?.graze ?? false;
