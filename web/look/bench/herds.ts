// Herds made by the page's own walk planner (walk-group.ts) on the bench's flat ground (flat-nav.ts): a group of an animal of the bake, its
// members and home, whose day the planner plans as it does in the page. The scene says what the film shows (`does`); the group's seed is
// searched, from the scene's, until the group does that on the film's whole stretch of the real clock (a group's day is a function of its
// seed alone), so the film is the planner's own graze, walk or drink, never one drawn by hand.
import { LIBRARY } from '../../src/animal-form';
import { Budget } from '../../src/walk/walk-budget';
import { Census } from '../../src/walk/walk-census';
import { Company, KindOf, grazesAt } from '../../src/walk/walk-kinds';
import { G } from '../../src/walk/walk-nav-law';
import { GroupSpec, boutSOf, stepDutyOf } from '../../src/walk/walk-spec';
import { WalkGroup } from '../../src/walk/walk-group';
import { Activity, Nav, Pose, V2 } from '../../src/walk/walk-types';
import type { Does, HerdScene } from './scene';

declare const ANIMALS: { entries: { name: string; length_m: number }[] };

/** The seeds tried for one herd before the scene is refused. */
const SEEDS_TRIED = 4000;
/** The share of a body's standing height a Froude number of this makes its walking speed (v = sqrt(Fr g h)): a cow's 1.3 m gives 1.4 m/s. */
const WALK_FROUDE = 0.15;
/** The share of its length a body stands high, where the scene gives no height (a cow stands 0.57 of its 2.3 m). */
const STAND_SHARE = 0.55;
/** The speed a forager makes good, m/s, where the scene gives none (the core's cattle: about a tenth of a metre a second). */
const FORAGE_MS = 0.1;
/** The share of the day a group is out eating, and the drinks a day of a group that drinks (a day's two active windows hold 0.4 of it). */
const FORAGE_WORK = 0.4, DRINKS_A_DAY = 3;
/** The body's warmth, K (a mammal's). */
const KEEP_K = 311;
/** The radius of a home range, m: the planner walks no farther from home than a share of a bout's walk. */
const RANGE_M = 1500;
/** A young member's length over an adult's. */
const YOUNG_SHARE = 0.5;
/** Kleiber's rest upkeep (W of a body of 1 kg, and its mass's power) and the work of a metre of walk (J of a body of 1 kg, and its power: Taylor and others 1982). */
const REST_W = 3.4, REST_EXP = 0.75, STEP_J = 10.7, STEP_EXP = 0.684;
/** A travel film wants a way at least this long, m, and a stretch of the walk with every member moving at least this many times the film's length. */
const TRAVEL_LEAST_M = 60, TRAVEL_ROOM = 1.5;
/** A graze film shows at least this many members stepping at some second. */
const GRAZE_STEPS = 2;
/** A rest film shows at least this many members on their feet. */
const REST_STANDERS = 3;

/** The real time the bench's clock starts at, s: the planner's day has hours before it. */
export const CLOCK_S = 3 * 86400;

/** The index of animal `name` in the bake. */
export function animalIndex(name: string | number): number {
  if (typeof name === 'number') return name;
  const k = ANIMALS.entries.findIndex(e => e.name === name);
  if (k < 0) throw new Error(`no animal ${name} in the bake (${ANIMALS.entries.map(e => e.name).join(', ')})`);
  return k;
}

/** The kind of a herd: the numbers the core would give it, made up from its animal's mass. */
function kindOf(h: HerdScene, kg: number): KindOf {
  const standM = h.standM ?? STAND_SHARE * ANIMALS.entries[animalIndex(h.animal)].length_m, walkMs = h.walkMs ?? Math.sqrt(WALK_FROUDE * G * standM);
  return { adultKg: kg, keep: KEEP_K, reach: 0, strength: 0, work: FORAGE_WORK, drinks: h.does === 'drink' ? DRINKS_A_DAY : 0, walkMs, forageMs: h.forageMs ?? FORAGE_MS, warmMs: walkMs };
}

/** The spec of a herd's group, drawn from `seed`. */
function specOf(h: HerdScene, kind: KindOf, seed: number, side: number): GroupSpec {
  const animal = animalIndex(h.animal), adultM = ANIMALS.entries[animal].length_m, kg = kind.adultKg, standM = h.standM ?? STAND_SHARE * adultM;
  return {
    sx: 0, sy: 0, side, slot: 0, index: 0, company: h.members > 1 ? Company.Herd : Company.Alone, size: h.members, ranks: [0, h.members], seed: [seed, 0], range: RANGE_M, animal,
    grazes: grazesAt(animal), stepDuty: stepDutyOf(false), adultKg: kg, adultM, youngM: YOUNG_SHARE * adultM, standM, walkMs: kind.walkMs, perMJ: STEP_J * kg ** STEP_EXP, restW: REST_W * kg ** REST_EXP,
  };
}

/** Whether at least `GRAZE_STEPS` of the members of `g` step (the pose Walk) at some whole second of the real times `from` to `to`. */
function stepping(g: WalkGroup, from: number, to: number): boolean {
  const most = Math.max(...Array.from({ length: Math.floor(to - from) + 1 }, (_, k) => {
    let n = 0;
    for (let rank = 0; rank < g.spec.size; rank++) n += g.keyOf(rank, from + k).pose === Pose.Walk ? 1 : 0;
    return n;
  }));
  return most >= Math.min(GRAZE_STEPS, g.spec.size);
}

/** Whether `g` does `does` from real time `from` to `to` s: all of it inside one bout, and in the stretch of it that is that (a graze film shows
 * a few members stepping, a travel film a way long enough). */
function doesIn(g: WalkGroup, does: Does, from: number, to: number): boolean {
  const plan = g.planAt(from), main = plan.main, start = plan.start, end = start + boutSOf(g.spec.adultKg);
  if (from < start || to >= end) return false;
  if (does === 'graze') return plan.activity === Activity.Forage && !main.drink && from >= start + main.trackLocal && stepping(g, from, to);
  if (does === 'wait') return plan.activity === Activity.Forage && !main.drink && from >= start + plan.walkS + plan.lagS && to < start + main.trackLocal;
  if (does === 'rest') return plan.activity === Activity.Rest && from >= start + plan.walkS + plan.lagS && Array.from({ length: g.spec.size }, (_, rank) => g.keyOf(rank, from).pose).filter(pose => pose !== Pose.Lie).length >= Math.min(REST_STANDERS, g.spec.size);
  if (does === 'drink') return !!main.drink && from >= start + plan.walkS + plan.lagS && to < start + main.trackLocal - main.drink.regroupS;
  return plan.way.length >= TRAVEL_LEAST_M && from >= start + plan.lagS && to <= start + plan.walkS && TRAVEL_ROOM * (to - from) <= plan.walkS - plan.lagS;
}

/** The group of herd `h` on `nav`, standing at `origin` + its place, that does what the scene says from `CLOCK_S` for `seconds` s (the seed
 * searched from the scene's); throws where no seed does. */
export function groupOf(h: HerdScene, nav: Nav, origin: V2, side: number, seconds: number): WalkGroup {
  const kg = h.kg ?? LIBRARY.find(l => l.name === h.animal)?.kg, kind = kg === undefined ? null : kindOf(h, kg);
  if (!kind) throw new Error(`no mass for ${h.animal}: give kg`);
  const home: V2 = [origin[0] + h.at[0], origin[1] + h.at[1]];
  for (let k = 0; k < SEEDS_TRIED; k++) {
    const spec = specOf(h, kind, (h.seed ?? 1) + k, side);
    const census = new Census({ n: h.members, young: 0, leaving: 0, leavingWay: [0, 0], arriving: 0, arrivingWay: [0, 0] });
    const g = new WalkGroup(spec, nav, home, RANGE_M, 1, census, kind, new Budget(() => Infinity));
    if (g.settle(CLOCK_S) && doesIn(g, h.does, CLOCK_S, CLOCK_S + seconds)) return g;
  }
  throw new Error(`no seed of ${SEEDS_TRIED} makes a herd of ${h.animal} that does \`${h.does}\` for ${seconds} s (give water, or a longer range)`);
}
