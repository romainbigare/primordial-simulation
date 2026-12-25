// How a group's members stand about its middle: a herd grazes spread out and rests close, a pack keeps close, a body alone stands on
// the middle, a group at the water stands along the bank. A member's offset is a function of its rank and of the size of a full
// group, so it never moves as members come and go. The members of a group follow each other by fours: of every four, the first leads
// and the others stand within a few lengths of it (a mother and her young, a pair at a time), so a body born stands up beside a member
// that is there. No two places are nearer than a body's length, however a body is turned (walk-stance.ts).
import { unit } from '../seed';
import { shove } from './walk-idle';
import { Company } from './walk-kinds';
import type { V2 } from './walk-types';

/** The offsets of a group's members about its middle, how far each is turned from the group's way, rad, and how far the farthest stands, m. */
export interface Layout {
  radius: number;
  at(i: number): V2;
  turn(i: number): number;
  /** The members whose places are within `reach` m of (`x`, `y`), and maybe a few a little farther, in the order of their ranks. */
  near(x: number, y: number, reach: number): number[];
}

/** The lengths between neighbours as a herd grazes (least, most: a group draws between them), as a herd rests, as a pack goes about
 * and as a pack rests; and the lengths a follower stands from the member it follows. */
const HERD_SPACING_LENGTHS = [2, 5], HERD_REST_LENGTHS = 1.5, PACK_SPACING_LENGTHS = 2.5, PACK_REST_LENGTHS = 1.2, FOLLOW_LENGTHS = 1.3;
/** Members that follow each other: every this many ranks, one leads and the rest follow it. */
const FOLLOW_BY = 4;
/** The radius of the disc of unit area, and the golden angle, rad. */
const UNIT_DISC_RADIUS = 0.5641896, GOLDEN_ANGLE = 2.399963;
/** The lengths between the rows of members behind a bank's front, and the most lanes a row holds. */
const BANK_SPACING_LENGTHS = 1.4, BANK_LANES_MOST = 40;
/** How far a lane at a bank looks for its water's edge (the farther of so many body lengths and so many texels), the step
 * it looks by, m, and how close to the edge it stands: a body's length over `BANK_EDGE_SHARE`. */
const BANK_REACH_LENGTHS = 30, BANK_REACH_TEXELS = 2, BANK_STEP_M = 0.5, BANK_EDGE_SHARE = 8;

/** The places of a cluster are this many lengths apart at least, after `CLEAR_PASSES` passes of moving apart those that are nearer. */
const CLEAR_LENGTHS = 1.1, CLEAR_PASSES = 12;

/** A cell of the grid of places is this much wider than the reach asked about, so rounding loses no member at its edge. */
const CELL_SLACK = 1.01;
/** The cells of a grid are numbered by their place across times this, plus their place down. */
const GRID_ACROSS = 65536;

/** The layout of `size` members whose places `place` gives: each is worked out once, and those near a point are found by a grid of
 * cells as wide as the reach asked about, so a member looks at the 9 cells about it and not at the whole group. */
function placed(radius: number, size: number, place: (i: number) => V2): Layout {
  const places: V2[] = [], grids = new Map<number, Map<number, number[]>>();
  const at = (i: number): V2 => (places[i] ??= place(i));
  const gridOf = (cell: number): Map<number, number[]> => {
    let grid = grids.get(cell);
    if (grid) return grid;
    grids.set(cell, (grid = new Map()));
    for (let i = 0; i < size; i++) {
      const [x, y] = at(i), k = Math.floor(x / cell) * GRID_ACROSS + Math.floor(y / cell), of = grid.get(k);
      if (of) of.push(i); else grid.set(k, [i]);
    }
    return grid;
  };
  return {
    radius,
    at,
    turn: () => 0,
    near(x, y, reach) {
      const cell = reach * CELL_SLACK, grid = gridOf(cell), cx = Math.floor(x / cell), cy = Math.floor(y / cell), out: number[] = [];
      for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const m of grid.get(i * GRID_ACROSS + j) ?? []) out.push(m);
      return out.sort((a, b) => a - b);
    },
  };
}

/** `layout` with each member turned as `turn` says. */
export const withTurns = (layout: Layout, turn: (i: number) => number): Layout => ({ ...layout, turn });

/** Move apart the places nearer than `keepM` m, two by two in the order of their ranks, pass after pass. */
function keptClear(places: V2[], keepM: number): V2[] {
  for (let pass = 0; pass < CLEAR_PASSES; pass++) {
    const grid = new Map<number, number[]>(), key = (x: number, y: number) => Math.floor(x / keepM) * GRID_ACROSS + Math.floor(y / keepM);
    places.forEach(([x, y], i) => { const k = key(x, y), of = grid.get(k); if (of) of.push(i); else grid.set(k, [i]); });
    let moved = false;
    places.forEach((p, i) => {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(key(p[0] + a * keepM, p[1] + b * keepM)) ?? []) {
        if (j <= i) continue;
        const [dx, dy] = shove(p, places[j], keepM, false);
        if (dx === 0 && dy === 0) continue;
        p[0] += dx; p[1] += dy; places[j][0] -= dx; places[j][1] -= dy; moved = true;
      }
    });
    if (!moved) break;
  }
  return places;
}

/** Whether member `i` follows another (and does not lead). */
export const follows = (i: number, size: number): boolean => size > 1 && i % FOLLOW_BY !== 0;

/** The leaders about the middle in a spiral of `spacingM` m between neighbours, the followers about their leader. */
function cluster(spacingM: number, lengthM: number, size: number, seed: [number, number]): Layout {
  const turn = 2 * Math.PI * unit(seed[0], seed[1], 3), radiusOf = (k: number) => spacingM * UNIT_DISC_RADIUS * Math.sqrt(FOLLOW_BY * k + 0.5);
  const leader = (k: number): V2 => { const a = GOLDEN_ANGLE * k + turn, r = radiusOf(k); return [r * Math.cos(a), r * Math.sin(a)]; };
  const about = (i: number): V2 => {
    if (size === 1) return [0, 0];
    const k = Math.floor(i / FOLLOW_BY), base = leader(k);
    if (!follows(i, size)) return base;
    const a = 2 * Math.PI * unit(seed[0], i, 4);
    return [base[0] + FOLLOW_LENGTHS * lengthM * Math.cos(a), base[1] + FOLLOW_LENGTHS * lengthM * Math.sin(a)];
  };
  let all: V2[] | null = null;
  return placed(radiusOf(Math.ceil(size / FOLLOW_BY)) + FOLLOW_LENGTHS * lengthM, size, i => (all ??= keptClear(Array.from({ length: size }, (_, j) => about(j)), CLEAR_LENGTHS * lengthM))[i]);
}

/** The layout of a group of company `company` and `size` members of length `lengthM` as it grazes (or goes about) and as it rests,
 * its draw `draw` (0..1) of how far apart a herd keeps. */
export function layoutsOf(company: Company, size: number, lengthM: number, seed: [number, number], draw: number): { about: Layout; rest: Layout } {
  if (company === Company.Alone) { const one = cluster(0, lengthM, 1, seed); return { about: one, rest: one }; }
  const herd = company === Company.Herd, apart = HERD_SPACING_LENGTHS[0] + (HERD_SPACING_LENGTHS[1] - HERD_SPACING_LENGTHS[0]) * draw;
  return {
    about: cluster((herd ? apart : PACK_SPACING_LENGTHS) * lengthM, lengthM, size, seed),
    rest: cluster((herd ? HERD_REST_LENGTHS : PACK_REST_LENGTHS) * lengthM, lengthM, size, seed),
  };
}

/** What each member at the water has of its own (walk-stance.ts): how far it is turned from the way to the water, rad, and the lengths
 * from its lane to the next. */
export interface BankStance { turn(i: number): number; gap(i: number): number }

/** The members of a group at a bank `at`, the water `heading` from it: the first `BANK_LANES_MOST` side by side at the water's edge, the
 * others behind (away from the water), in lanes `own.gap` lengths apart, each member turned `own.turn` from the heading. A lane's edge
 * is its own, as the bank does not run square to the heading: the first of its places, back from the bank's line or on toward the
 * water, whose first member's mouth (half a length ahead the way it faces) is at water (`wet`, asked of the point); a lane that meets no
 * water stays in line. A member behind whose place is wet steps back till it is dry. Each walk goes `BANK_REACH_LENGTHS` lengths at most,
 * `BANK_REACH_TEXELS` texels of `texelM` m where that is farther: the bank's line is found by texels, which show water well beyond its
 * edge. */
export function bank(size: number, lengthM: number, heading: number, at: V2, wet: (x: number, y: number) => boolean, texelM: number, own: BankStance): Layout {
  const lanes = Math.min(size, BANK_LANES_MOST), row = BANK_SPACING_LENGTHS * lengthM, along: V2 = [-Math.sin(heading), Math.cos(heading)], back: V2 = [-Math.cos(heading), -Math.sin(heading)];
  const reach = Math.max(BANK_REACH_LENGTHS * lengthM, BANK_REACH_TEXELS * texelM), fine = lengthM / BANK_EDGE_SHARE;
  const across = [0];
  for (let i = 1; i < lanes; i++) across.push(across[i - 1] + own.gap(i - 1) * lengthM);
  const place = (lane: number, behind: number): V2 => { const side = across[lane] - across[lanes - 1] / 2; return [along[0] * side + back[0] * behind, along[1] * side + back[1] * behind]; };
  const wetAt = (lane: number, behind: number, ahead = 0, facing = heading): boolean => { const [x, y] = place(lane, behind); return wet(at[0] + x + ahead * Math.cos(facing), at[1] + y + ahead * Math.sin(facing)); };
  const edgeOf = (lane: number): number => {
    // (At the water with its mouth, or in it: a body that straddles a narrow channel is in it, not past it.)
    const facing = heading + own.turn(lane), touches = (behind: number): boolean => wetAt(lane, behind, lengthM / 2, facing) || wetAt(lane, behind);
    const inWater = touches(0), step = inWater ? BANK_STEP_M : -BANK_STEP_M;
    let behind = 0;
    while (Math.abs(behind) < reach && touches(behind) === inWater) behind += step;
    if (touches(behind) === inWater) return inWater ? behind : 0;
    // (Between a place that touches water and a dry one: the one that touches, once they are close.)
    let atWater = inWater ? behind - step : behind, dry = inWater ? behind : behind - step;
    while (Math.abs(dry - atWater) > fine) { const mid = (atWater + dry) / 2; if (touches(mid)) atWater = mid; else dry = mid; }
    return atWater;
  };
  const layout = placed(row * Math.max(lanes, Math.ceil(size / lanes)) + reach, size, i => {
    const lane = i % lanes, first = edgeOf(lane) + Math.floor(i / lanes) * row;
    let behind = first;
    while (behind < first + reach && wetAt(lane, behind)) behind += lengthM;
    return place(lane, behind);
  });
  return withTurns(layout, i => own.turn(i));
}

/** The farthest two layouts' members stand from each other's places, m (for the time a regroup takes). */
export const regroupM = (a: Layout, b: Layout): number => a.radius + b.radius;

/** Liquid is open where it is `OPEN_LIQUID_M` m deep or more. The bank is looked for in rings from `SHORE_FIRST_M` m out, each
 * `SHORE_GROWTH` times as far, `SHORE_ANGLES` points a ring. */
export const OPEN_LIQUID_M = 0.05;
const SHORE_FIRST_M = 5, SHORE_GROWTH = 1.4, SHORE_ANGLES = 16;
/** A bank: the dry point at the water's edge and the heading from it to the liquid, rad. */
export interface Shore { at: V2; heading: number }

/** The bank a group at `home` drinks at, if open liquid lies within `reach` m: the first point of the nearest ring (the rings start at
 * angle `turn`) that is open liquid and `allowed`, backed off to dry ground in steps of half a body length of `lengthM` m, and that
 * `accept` takes; none where there is none. The one rule for where a group drinks: its bouts and the trails to its banks read it. */
export function shoreFrom(texelDepth: (x: number, y: number) => number, home: V2, reach: number, lengthM: number, turn: number, allowed: (p: V2) => boolean, accept: (shore: Shore) => boolean): Shore | null {
  const step = Math.max(lengthM / 2, 0.25), open = (x: number, y: number) => texelDepth(x, y) >= OPEN_LIQUID_M;
  for (let r = SHORE_FIRST_M; r <= reach; r *= SHORE_GROWTH) {
    for (let a = 0; a < SHORE_ANGLES; a++) {
      const heading = turn + (2 * Math.PI * a) / SHORE_ANGLES, dir: V2 = [Math.cos(heading), Math.sin(heading)], wet: V2 = [home[0] + dir[0] * r, home[1] + dir[1] * r];
      if (!allowed(wet) || !open(wet[0], wet[1])) continue;
      let back = r;
      while (back > 0 && open(home[0] + dir[0] * back, home[1] + dir[1] * back)) back -= step;
      const shore = { at: [home[0] + dir[0] * (back - lengthM / 2), home[1] + dir[1] * (back - lengthM / 2)] as V2, heading };
      if (back > 0 && accept(shore)) return shore;
    }
  }
  return null;
}
