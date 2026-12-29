// Which real animal a kind of taker is drawn as (web/shaders/lib/herd_marks.wgsl draws its sprite): a rule from its kind's genes and
// its members' mass alone (view/src/herds.rs), as a tree's crown form is from its kind's genes (form.ts), the one place
// the animal is chosen. Each animal of the library (`LIBRARY`) scores the numbers that favour it, the departure of each from
// its own anchor over a span; the best score wins, as surely as it leads the next (`ANIMAL_SURE`): that share of the
// kind's animals are drawn as the best, each by its own draw, the rest as the next, so a kind that evolves from one animal
// to the other passes through both animal by animal and never jumps. Only the animals whose sprites are baked
// (`ANIMALS`, web/textures/animals.json, written by web/textures/bake/animals.cjs) can be drawn: with none, no single animal is.
// A kind whose adults are too short to be seen at the closest zoom (`drawnKind`) has no bodies, signs or treks; the library's
// animals of that size have no sprites, only an icon for the Animals panel (`cells` 0), and each side of that line is drawn
// among the animals of its own side.
// The animal's mass comes first: the departure of the kind's mass from an animal's has no cap, so a kind is drawn as an animal
// near its mass, and its other genes only tell among the animals near it. A kind that keeps no heat of its own (its `keep`
// under `COLD_BELOW_K`) is drawn among the animals that keep none (the reptiles), never as a mammal or a bird; one that takes
// prey (its `strength` over 0) among the animals that hunt, any other among those that do not. The herd a kind keeps
// (walk-kinds.ts `herdSize`) is scored against the groups an animal feeds in, so a herd of grazers is drawn as a herding animal,
// never as a bear, and a kind that grows into herds passes from one to the other animal by animal.
// A drawn animal's size is its own mass's (`lengthOf`), never its library animal's: the library's length only gives the
// shape's proportion (`shapeOf`).
import { clamp, smooth } from './earth';
import { seenAtClosest } from './live-lod';

/** What the page reads of a slot of takers to tell its animal by: the living mass of an adult, kg, and its kind's genes: the
 * middle of the band of heights it searches, log10 m (`fauna::REACH`), the body temperature it keeps, K (`KEEP`), the
 * insulation of its coat, a share of the core's (`COAT`), and the capacity of its gut to split walls, log10 mol per kg
 * living per s (`ENZYME`), and its strength (`STRENGTH`: over 0, it takes prey). */
export interface Genes { kg: number; reach: number; keep: number; coat: number; enzyme: number; strength: number }

/** An animal of the library: its adult mass, kg; the middle of the heights it feeds at, m; the body temperature it keeps, K;
 * the insulation of its coat, a share of the core's (`Physics::r_coat` at 1); and how much more of the walls its gut
 * splits than a taker of its mass does, log10 (`FIBRE_AT_1KG`; negative: it picks soft food, as a boar or a bear); the members
 * of the group it feeds in, typically (`group`: 1 alone; a hunter's pack is not a herd, and every hunter's is 1, as the walk
 * gives a hunter's kind no herd); whether it keeps no heat of its own (`cold`: a tortoise, a lizard); and whether it
 * hunts (a wolf, a hyena, a tiger, a fox: a kind whose `strength` is over 0 is drawn as an animal that hunts, any other kind as one that does not;
 * the grizzly is among those that do not, a bear being told by its body, and the core's strength alone says who takes prey). */
interface Anchor { name: string; kg: number; feed_m: number; keep: number; coat: number; fibre: number; group: number; cold: boolean; hunts: boolean }

/** The library, by mass (docs/numbers.md "The animals"). Masses are adult means of the species named (Jones and others 2009,
 * PanTHERIA); the rest, the groups too, is from field guides (from memory). */
export const LIBRARY: Anchor[] = [
  { name: 'tortoise', kg: 2, feed_m: 0.05, keep: 285, coat: 0.0, fibre: 0.3, group: 1, cold: true, hunts: false },
  { name: 'lizard', kg: 0.02, feed_m: 0.02, keep: 285, coat: 0.0, fibre: -0.6, group: 1, cold: true, hunts: false },
  { name: 'mouse', kg: 0.03, feed_m: 0.05, keep: 311, coat: 0.5, fibre: -0.3, group: 1, cold: false, hunts: false },
  { name: 'squirrel', kg: 0.4, feed_m: 1.5, keep: 311, coat: 0.4, fibre: -0.6, group: 1, cold: false, hunts: false },
  { name: 'monitor', kg: 3, feed_m: 0.1, keep: 285, coat: 0.0, fibre: -0.8, group: 1, cold: true, hunts: true },
  { name: 'rabbit', kg: 2, feed_m: 0.1, keep: 311, coat: 0.5, fibre: 0.2, group: 1, cold: false, hunts: false },
  { name: 'wolf', kg: 35, feed_m: 0.3, keep: 311, coat: 0.7, fibre: -0.8, group: 1, cold: false, hunts: true },
  { name: 'hyena', kg: 60, feed_m: 0.3, keep: 311, coat: 0.4, fibre: -0.6, group: 1, cold: false, hunts: true },
  { name: 'gazelle', kg: 25, feed_m: 0.4, keep: 311, coat: 0.2, fibre: -0.2, group: 20, cold: false, hunts: false },
  { name: 'roe_deer', kg: 24, feed_m: 0.6, keep: 311, coat: 0.5, fibre: -0.3, group: 2, cold: false, hunts: false },
  { name: 'fallow_deer', kg: 70, feed_m: 0.5, keep: 311, coat: 0.5, fibre: 0.0, group: 20, cold: false, hunts: false },
  { name: 'white_tail', kg: 90, feed_m: 0.7, keep: 311, coat: 0.5, fibre: -0.2, group: 4, cold: false, hunts: false },
  { name: 'red_deer', kg: 180, feed_m: 0.6, keep: 311, coat: 0.6, fibre: 0.1, group: 15, cold: false, hunts: false },
  { name: 'sheep', kg: 60, feed_m: 0.15, keep: 311, coat: 0.9, fibre: 0.4, group: 30, cold: false, hunts: false },
  { name: 'ibex', kg: 80, feed_m: 0.5, keep: 311, coat: 0.8, fibre: 0.2, group: 10, cold: false, hunts: false },
  { name: 'boar', kg: 100, feed_m: 0.1, keep: 311, coat: 0.5, fibre: -0.5, group: 10, cold: false, hunts: false },
  { name: 'cow', kg: 600, feed_m: 0.15, keep: 311, coat: 0.4, fibre: 0.5, group: 30, cold: false, hunts: false },
  { name: 'bison', kg: 700, feed_m: 0.2, keep: 311, coat: 0.9, fibre: 0.4, group: 50, cold: false, hunts: false },
  { name: 'wildebeest', kg: 200, feed_m: 0.25, keep: 311, coat: 0.3, fibre: 0.3, group: 100, cold: false, hunts: false },
  { name: 'horse', kg: 300, feed_m: 0.3, keep: 311, coat: 0.5, fibre: 0.3, group: 10, cold: false, hunts: false },
  { name: 'grizzly', kg: 250, feed_m: 0.3, keep: 310, coat: 0.8, fibre: -0.6, group: 1, cold: false, hunts: false },
  { name: 'tiger', kg: 190, feed_m: 0.3, keep: 311, coat: 0.6, fibre: -0.7, group: 1, cold: false, hunts: true },
  { name: 'goat', kg: 50, feed_m: 0.6, keep: 311, coat: 0.7, fibre: 0.3, group: 15, cold: false, hunts: false },
  { name: 'pig', kg: 120, feed_m: 0.05, keep: 311, coat: 0.3, fibre: -0.4, group: 8, cold: false, hunts: false },
  { name: 'donkey', kg: 200, feed_m: 0.3, keep: 311, coat: 0.4, fibre: 0.4, group: 5, cold: false, hunts: false },
  { name: 'red_fox', kg: 4.8, feed_m: 0.3, keep: 311, coat: 0.6, fibre: -0.8, group: 1, cold: false, hunts: true },
  { name: 'chicken', kg: 2.5, feed_m: 0.05, keep: 314, coat: 0.4, fibre: -0.3, group: 1, cold: false, hunts: false },
  { name: 'ostrich', kg: 110, feed_m: 0.5, keep: 313, coat: 0.1, fibre: 0.0, group: 5, cold: false, hunts: false },
  { name: 'giraffe', kg: 1100, feed_m: 3.5, keep: 311, coat: 0.1, fibre: -0.2, group: 10, cold: false, hunts: false },
  { name: 'elephant', kg: 3500, feed_m: 2.0, keep: 311, coat: 0.0, fibre: 0.3, group: 15, cold: false, hunts: false },
];

/** The animals the page holds (web/textures/animals.json, in the order of their cells, the shader's `animal_*`): the
 * library's name, the real length of the sprite's long axis, m, the cells of its sprites (0: an icon only), and, for each pose (`Pose` of walk-types.ts, by its name), the
 * first frame of it and the frames it has (none: the model has no such pose, and the page draws the nearest it has). */
declare const ANIMALS: { animal_count: number; icon_count: number; entries: { name: string; length_m: number; cells: number; poses: Record<string, { first: number; frames: number }> }[] };
/** The head-down frames of animal `animal` (an index of the baked animals): a grazer's round plays them (members.wgsl); with one or none it sways instead. */
export const headDownFrames = (animal: number) => ANIMALS.entries[animal].poses.head_down.frames;
/** How many animals the page holds (none: no single animal is drawn). */
export const baked = () => ANIMALS.animal_count;
/** How many icons the signs and cards share. */
export const iconCount = () => ANIMALS.icon_count;
/** How many sprite entries the shared body renderer can draw. */
export const spriteCount = () => ANIMALS.entries.length;

/** The body length of an animal of 1 kg, m: a body's length is this times its mass in kg to the power 1/3 (an animal
 * of 70 kg is 1.6 m, of 4 kg 0.6 m, as the animals the numbers of the core's takers are fitted to). */
export const BODY_LENGTH_M = 0.4;
/** The body length of an animal of `kg` kg, m. */
export const lengthOf = (kg: number) => BODY_LENGTH_M * Math.cbrt(kg);
/** Whether a kind whose adults weigh `adultKg` kg is shown on the map: by its size alone (live-lod.ts `seenAtClosest`). */
export const drawnKind = (adultKg: number): boolean => seenAtClosest(lengthOf(adultKg));

/** The capacity of the gut to split walls of a taker of 1 kg and how fast it falls with the mass, log10 mol per kg living per
 * s and per decade (the starting kinds', worldgen/src/life/takers.rs: each splits the walls its mass takes a day). */
const FIBRE_AT_1KG = -6.67, FIBRE_SLOPE = -0.244;
/** The weights of the numbers a score reads, in the order: mass, how high it feeds over its own length (log10), how much
 * more of the walls its gut splits (log10), body temperature, coat, the herd it keeps (log10). Mass weighs most: it is what a kind of taker
 * is first, and what the eye tells first. */
const WEIGHTS = { mass: 3, browse: 1, fibre: 0.7, keep: 2, coat: 1, herd: 0.5 };
/** The span of each number (the departure of one span costs one weight): the mass's in decades; the heights' (log10), the
 * gut's and the herd's (log10); the temperature's, K; the coat's, a share. The mass's span is short: an animal a factor of 4 off in
 * mass costs more than the other genes can ever pay (`GENE_SPANS_MOST`). */
const SPANS = { mass: 0.2, browse: 0.4, fibre: 0.5, keep: 15, coat: 0.35, herd: 0.5 };
/** A gene other than the mass counts in a score as far as this many spans from its anchor, no farther: one gene far out
 * does not outvote all the others. The mass has no such cap: a kind is drawn as an animal near its mass. */
const GENE_SPANS_MOST = 4;
/** A kind that keeps a body temperature under this, K, keeps none of its own (the core's cold-bodied kind starts at 250 K,
 * a mammal's at 311 K: the middle of the two): it is drawn as an animal that keeps none, and goes about as one (walk-kinds.ts). */
const COLD_BELOW_K = 280;
/** Whether a kind that keeps the body temperature `keep` K keeps no heat of its own. */
export const coldBodied = (keep: number): boolean => keep < COLD_BELOW_K;
/** An animal leading the next by this much of a score or more is drawn by all of the kind's animals that are not the
 * next's: by none of them below that, the two share the kind equally at no lead. */
const ANIMAL_SURE = 5;

/** How an animal of a slot is drawn: the baked animal of most of them and the one of the rest (their numbers in the
 * baked order, the same where one is baked), the share that are drawn as the first, and each one's shape factor
 * (`shapeOf`). */
export interface Pick { first: number; second: number; share: number; shapes: [number, number] }

/** The score of an animal of the library for genes `g` of a kind that keeps a herd of `herd` members: 0 at the animal itself,
 * less the farther the genes lie from it. */
function scoreOf(a: Anchor, g: Genes, herd: number): number {
  const off = (x: number, anchor: number, span: number) => Math.min(((x - anchor) / span) ** 2, GENE_SPANS_MOST ** 2);
  const massOff = ((Math.log10(g.kg) - Math.log10(a.kg)) / SPANS.mass) ** 2;
  const browse = g.reach - Math.log10(lengthOf(g.kg)), fibre = g.enzyme - FIBRE_AT_1KG - FIBRE_SLOPE * Math.log10(g.kg);
  return -(WEIGHTS.mass * massOff
    + WEIGHTS.browse * off(browse, Math.log10(a.feed_m / lengthOf(a.kg)), SPANS.browse)
    + WEIGHTS.fibre * off(fibre, a.fibre, SPANS.fibre)
    + WEIGHTS.keep * off(g.keep, a.keep, SPANS.keep)
    + WEIGHTS.coat * off(clamp(g.coat, 0, 1.2), a.coat, SPANS.coat)
    + WEIGHTS.herd * off(Math.log10(herd), Math.log10(a.group), SPANS.herd));
}

/** The proportion of baked animal `k`: its length over the body length its adult mass gives (`lengthOf`), so an animal of
 * any mass is drawn at its own mass's length with the library animal's shape. */
function shapeOf(k: number): number {
  const baked = ANIMALS.entries[k], a = LIBRARY.find(l => l.name === baked.name)!;
  return baked.length_m / lengthOf(a.kg);
}

/** The animals of the baked order that `g`, a kind keeping a herd of `herd` members (walk-kinds.ts `herdSize`), is drawn as, none
 * where nothing is baked. The animals are those of the kind's side of the line of sight (`drawnKind`). A kind that keeps no heat
 * of its own is drawn among the baked animals that keep none, any other among those that keep it; within them, a kind that takes prey (`strength` over 0)
 * among those that hunt, any other among those that do not. Where no baked animal is of the kind's whole sort, the sort loses its
 * hunting first, then its warmth (no cold animal baked), so a kind is drawn as some animal. */
export function pickOf(g: Genes, herd: number): Pick | null {
  const baked = ANIMALS.entries.slice(0, ANIMALS.animal_count).map(e => LIBRARY.find(l => l.name === e.name)!);
  if (!baked.length) return null;
  const cold = coldBodied(g.keep), hunts = g.strength > 0, seen = drawnKind(g.kg);
  const side = baked.map(a => drawnKind(a.kg) === seen);
  const sorts = [baked.map((a, k) => side[k] && a.cold === cold && a.hunts === hunts), baked.map((a, k) => side[k] && a.cold === cold), side, baked.map(() => true)];
  const of = sorts.find(sort => sort.some(Boolean))!;
  const scores = baked.map((a, k) => (of[k] ? scoreOf(a, g, herd) : -Infinity));
  const first = scores.indexOf(Math.max(...scores));
  const rest = scores.map((s, k) => (k === first ? -Infinity : s));
  const second = of.filter(Boolean).length > 1 ? rest.indexOf(Math.max(...rest)) : first;
  const lead = second !== first ? scores[first] - rest[second] : Infinity;
  return { first, second, share: 0.5 + 0.5 * smooth(0, ANIMAL_SURE, lead), shapes: [shapeOf(first), shapeOf(second)] };
}
