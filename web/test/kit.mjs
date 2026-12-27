// What the page's node tests share: the compiled modules as the page holds them, and the animals as a bake would write them.
import { readFileSync } from 'node:fs';

/** A compiled module as the page holds it: one scope, imports and exports taken out (build.mjs `plain`). */
export const plain = n => readFileSync(new URL(`../dist/.js/${n}.js`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export \{\};$/gm, '').replace(/^export /gm, '');
/** The frame's account (cost.ts) while no debug log records, for a module that is loaded without cost.ts. */
export const UNRECORDED = { inFrame: (_name, f) => f(), calling: () => 0, called() {} };
/** The baked animals, as the bake wrote them (`textures/animals.json`). */
export const ANIMALS = JSON.parse(readFileSync(new URL('../textures/animals.json', import.meta.url), 'utf8'));
export const BAKED = ANIMALS.entries.map(e => [e.name, e.length_m]);
/** A map with no ground known: no wall anywhere (the walk's `Nav`, walk-types.ts). */
const OPEN_NAV = { squares: [64, 64], version: 0, changes: 0, known: () => true, onKept: f => f(), texelM: 8, texelDepth: () => 0, pointDepth: () => 0, canopyAt: () => 0, wall: () => false, speedShare: () => 1, path: (_b, from, to) => [from, to], clear: () => true, shot: () => null };
const WALK = new Function('ANIMALS', `${['layout', 'data', 'fields', 'earth', 'between', 'gear-law', 'map-camera', 'live-lod', 'animal-form', 'kills', 'walk/walk-types', 'seed', 'walk/walk-budget', 'walk/walk-kinds', 'walk/walk-gait', 'walk/walk-idle', 'walk/walk-stance', 'walk/walk-layout', 'walk/walk-census', 'month-stage', 'herds', 'herd-cells', 'walk/walk-route', 'walk/walk-track', 'walk/walk-return', 'walk/walk-spec', 'walk/walk-day', 'walk/walk-places', 'walk/walk-forage', 'walk/walk-bouts', 'walk/walk-observe', 'walk/walk-group', 'walk/walk-meal', 'walk/walk-chase', 'walk/walk-chases', 'way-index', 'walk/walk-holes', 'path', 'walk/walk-reach', 'walk/walk-homes', 'walk/walk-lots', 'walk/walk-seek', 'walk/walk-sight', 'walk/walk-lattice', 'walk/walk-trail-lines', 'walk/walk-trails', 'walk/walk-timetable', 'herd-places'].map(plain).join('\n')}\nreturn { recut, rowKey, Day, HERD_CELL, HERD_SLOT, HERD_CELL_WORDS, HERD_SLOT_WORDS, layoutsOf, bank, drawnKind, lotOf, WayIndex, wanderAt, WANDER_SLOT_S, strideM, slowWalkMs, wholeStrideM, forageGait, stepOf, GRAVITY, herdsOfSquare, boutSOf, marksOfSquare, coarseHerds, cellsOfSquares, CellStore, TakerCells, slotRows, indexOf, readTakers, sameHerds, herdAt, bodiesOf, pickOf, pickOfSlot, herdSize, groupOf, browseShare, drinksADay, forageShare, canMove, keptShare, planChase, chargeM, eaterPlace, VIEW_SOUTH, Chases, lengthShareOf, seekHunt, seekHerd, seekDrink, Timetables, firstGroupOf, homeTry, HOME_TRIES, STALK_MOST_S, Holes, inShape, standing, victimsIn };`);
/** The walk's modules as the page holds them. `herdsOf`: the herds of every square of a map `w` x `h`; `boutAt`: the bout of group `g` that holds `t`, as its walk to its ground (activity -1), then what it is, with when it starts and ends. */
export const walkOf = () => {
  const walk = WALK(ANIMALS), store = new walk.CellStore(), holes = store.holes;
  /** The number of the reading of the list the next frame of cells is (a test moves it on with each frame it makes): the clock the holes are told by. */
  const frame = { get n() { return store.received; }, set n(v) { store.received = v; } };
  /** The frame of cells of a map of `w` squares each way after the list `after` is read, with the number `frame.n`, in the month `month`;
   * `before`: the cells the month before had (none: `after` is the world's first list). */
  const cellsFor = (before, after, w, slots, month, cellM) => {
    const shape = { w, h: w, cellM, slots }, ways = new walk.WayIndex(() => null), n = store.received;
    store.latest = null;
    store.made.clear(); // (A test numbers its own readings: the same number may come again.)
    store.received = n - 1;
    if (before) { store.received = n - 2; store.take({ cells: before, flows: [], kills: [] }, month - 1, shape, ways, 0); }
    return store.take(after, month, shape, ways, 0);
  };
  /** Every group of the squares (west, north to east, south, whole) of `table`, of bodies `least` m long or more. */
  const groupsOf = (table, west, north, east = west + 1, south = north + 1, least = 0) => table.look([west, north, east, south].map(v => v * table.cellM), least, Infinity, Infinity);
  const herdsOf = (table, w, h) => (groupsOf(table, 0, 0, w, h), Array.from({ length: w * h }, (_, i) => walk.herdsOfSquare(table, i % w, Math.floor(i / w), 0)).flat());
  const boutAt = (g, t) => { const p = g.planAt(t), walking = t < p.start + p.travelS; return { activity: walking ? -1 : p.activity, t0: p.start, t1: p.start + (walking ? p.travelS : walk.boutSOf(g.spec.adultKg)) }; };
  /** A timetable of its own for the frame `cellsFor` makes, asked at `nowS`. */
  const timetableFor = (before, after, w, slots, month, cellM, nav, nowS, planMs) => new walk.Timetables().of(cellsFor(before, after, w, slots, month, cellM), nav, nowS, planMs === undefined ? undefined : () => planMs);
  return { OPEN_NAV, ...walk, groupsOf, herdsOf, boutAt, cellsFor, timetableFor, holes, frame, chases: new walk.Chases() };
};
/** Takers of one cell of squares (west, north, east, south): its slots (slot number, adults) of a 60 kg kind that walks at `walk` m/s. */
export const takersOf = ([west, north, east, south], slots, walk = 1.2) => ({ cells: [{ cell: 0, west, north, east, south, slots: slots.map(([slot, adults]) => ({ slot, root: slot, adults, young: 0, adultKg: 60, youngKg: 5, genes: { reach: -0.5, keep: 311, coat: 0.5, enzyme: -6.5, strength: -0.5 }, roamM: 10 ** 2.89, walkMs: walk, forageMs: 0.1 * walk, standM: 1, perMJ: 3, work: 0.08, drinksPerDay: 1, sprintMs: 8 * walk, restW: 50, warmMs: walk })) }], flows: [], kills: [] });

/** The walk's ground (web/src/walk/walk-nav.ts), compiled as the page holds it. */
const NAV = new Function('NAV_DEPTH_STEPS', 'unhalf', 'half', `${['land-laws', 'walk/walk-search', 'walk/walk-spread', 'walk/walk-nav-law', 'walk/walk-nav-ground', 'walk/walk-nav-world', 'walk/walk-nav-shot', 'walk/walk-nav'].map(plain).join('\n')}\nreturn { WalkNav, beatenShare, passesToBeat };`)(8, x => x, x => x);
export const { beatenShare, passesToBeat } = NAV;
const SIDE = 256, CELL = 2000, TEXEL = CELL / SIDE, SAMPLE = 125, ACROSS = CELL / SAMPLE, STEP_MOST = 21;
const LAWS = { channel_width: 7.2, channel_width_exp: 0.5, channel_depth: 0.3, channel_depth_exp: 0.4, flood: 5, station: 0.26 };
/** One square of 2 km on the walk's ground: level, or rising `rise` (rise over run) to the east, or of the heights `height(x, y)` m; its undergrowth
 * `under(x, y)` closes; a river along x = 1000 m from the top to row `until` of texels, carrying `q` m³/s. */
export function navWorld(q = 0, until = SIDE, rise = 0, { under = () => 0, height = null, line = 1000 } = {}) {
  const n = SIDE * SIDE, lie = { x: 0, y: 0, texel: TEXEL, h: new Float32Array(n), sd: new Float32Array(n).fill(6e4), code: new Uint16Array(n), pond: new Int16Array(n).fill(-1) };
  const own = t => Math.floor((t + 0.5) * (TEXEL / SAMPLE));
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) lie.h[j * SIDE + i] = height ? height((i + 0.5) * TEXEL, (j + 0.5) * TEXEL) : rise * (i + 0.5) * TEXEL;
  for (let j = 0; j < until; j++) for (let i = 0; i < SIDE; i++) {
    const o = j * SIDE + i;
    lie.sd[o] = (i + 0.5) * TEXEL - line;
    lie.code[o] = 1 + (8 - own(i) + STEP_MOST) + (2 * STEP_MOST + 1) * STEP_MOST;
  }
  return new NAV.WalkNav({
    squares: [1, 1], cellM: CELL, texelM: TEXEL, across: ACROSS, sampleM: SAMPLE, stepMost: STEP_MOST, tileSide: SIDE, laws: LAWS,
    tile: () => lie, pondLevels: () => new Float32Array(0), flowAt: k => (k % ACROSS === 8 ? q : 0), floodAt: () => 0, field: () => null, canopy: () => 0, undergrowth: under, stamp: () => 0, edits: () => 0,
  });
}
/** A body as the walk reads it: a hare's size and a deer's (standing height 0.6 of the length). */
const bodyOf = (kg, lengthM) => ({ kg, lengthM, standM: 0.6 * lengthM, perMJ: 3 * kg, walkMs: 1, restW: 70 * (kg / 60) ** 0.75 });
export const hare = bodyOf(3, 0.4), deer = bodyOf(60, 1.5);
/** The trails' modules (web/src/walk/walk-trails.ts) as the page holds them, with the walk's ground. */
export const trailsOf = () => new Function('ANIMALS', `${['layout', 'data', 'fields', 'earth', 'between', 'map-camera', 'live-lod', 'animal-form', 'walk/walk-types', 'seed', 'walk/walk-budget', 'walk/walk-kinds', 'walk/walk-gait', 'walk/walk-idle', 'walk/walk-stance', 'walk/walk-layout', 'walk/walk-spec', 'walk/walk-day', 'walk/walk-places', 'walk/walk-forage', 'walk/walk-bouts', 'walk/walk-lattice', 'walk/walk-trail-lines', 'land-laws', 'walk/walk-search', 'walk/walk-spread', 'walk/walk-nav-law', 'walk/walk-nav-ground', 'walk/walk-nav-world', 'walk/walk-nav-shot', 'walk/walk-nav', 'walk/walk-trail-solve', 'walk/walk-trails', 'path-solver', 'way-route', 'path-lines'].map(plain).join('\n')}\nreturn { TrailPlan, TrailSolve, solveSquare, ROUNDS, trailInputs, PATH_SHOWS, TRAIL_SHOWS, pathLines };`)(ANIMALS);
/** A slot of takers as the walk reads it (herds.ts `SquareSlot`): `is` members of 60 kg that walk 1 m/s and drink once a day. */
export const slotOf = (row, is, ways = { out: 0, outWay: [0, 0], into: 0, intoWay: [0, 0] }) => ({ row, is, walkMs: 1, adultKg: 60, warmMs: 1, drinks: 1, work: 0.1, ways });
/** A group of a slot at `home` as the trails read it (walk-group.ts `WalkGroup`): its slot's row, its home, its body and its spec. */
export const groupAt = (row, home, body, i = 0, animal = 0) => ({ slot: row, home, body, reachM: 3 * body.lengthM, ranks: [6000 * i, 6000 * i + 6000], spec: { animal, size: 6000, seed: [7 + row, i], adultKg: body.kg, range: 900, walkMs: body.walkMs } });
