// The bodies of the takers an edit killed, made from the core's records (`Slain`, god-types.ts): of each record the whole members
// that died (kills.ts `wholeMembers`: the floor and one more with the probability of the fraction), each at the place a member of its
// slot stood, found among the members that vanished from the slot in the frame the edit brought (the places of the groups' members
// are the walk's: walk-group.ts `keyOf`, a function of seeds and the page's real time, or the scene's that holds it, walk-chases.ts, so the page
// asks the group of the slot the member left, never a second copy of it), and the way each cause leaves it (source-slain.ts).
import { Body, DRIFT_BEND, DRIFT_LEAST_S, DRIFT_MOST_S, DRIFT_M_S, DRIFT_TURN, Drift, KILL_STREAM } from './body-types';
import type { WalkSource } from './walk-source';
import { YEAR_MONTHS } from './data';
import type { Fire } from './fire';
import type { Slain } from './god-types';
import { TakerCell, indexOf, rowKey } from './herds';
import type { MadeCell, SquareSlot, TakerCells } from './herd-cells';
import type { Steps } from './month-stage';
import type { Timetable } from './walk/walk-timetable';
import type { WalkGroup } from './walk/walk-group';
import { HERD_SLOTS } from './layout';
import { split, wholeMembers } from './kills';
import { seedOf, unit } from './seed';

/** A body that struck the ground: where (m from the map's corner) and the radius of its crater, m. */
export interface Impact { x: number; y: number; r: number }

/** What the bodies are made with: the animals' groups, the strokes' impacts, the Fire look, the time the edit's frame of takers
 * was first seen (scene clock, ms, and the world's, s), and the squares in sight then (west, north, east, south). */
export interface Making { walk: WalkSource; impacts: Impact[]; fire: Fire; now: number; worldS: number; sight: number[] }

/** The members one record asks the places of at most. */
const PLACES_MOST = 64;
/** A member that vanished from a slot at a frame: the square it stood in, its slot's row in the table, its rank in the square, and
 * whether it is young. */
interface Vanished { sx: number; sy: number; row: number; rank: number; young: boolean }
/** The vanished members of one square: `count` ranks from `first` on. */
interface Span { sx: number; sy: number; first: number; count: number }
/** Where it stood: m from the map's north-west corner, the animal it is (the library's index) and its length, m. */
interface Place { x: number; y: number; ent: number; len: number }
/** One record to make bodies of: how many, the members asked about, and how far its cell lies from the view's middle, squares. */
interface Plan { rec: Slain; need: number; asked: Asked[]; away: number }
/** A member asked about, with the group that holds it (none: its slot has no group there, or no dry home). */
type Asked = Vanished & { g: WalkGroup | null };
/** The groups asked for places, by their slot: each is made and planned once, however many of its members are asked. */
type Groups = Map<SquareSlot, WalkGroup[]>;


/** The most bodies one record makes (a herd's dead on one patch are as many as this at most), so a stroke over a great herd costs
 * what a few score cost; the rest are not drawn. */
const BODIES_PER_RECORD = 24;
/** The blanket of ejecta of a crater reaches this many of its radii (the core's `BLANKET_RADII`, core/src/edit/impact.rs): what lies
 * under it is buried, and is not drawn. */
const BURIED_RADII = 2.5;
/** A body thrown down by a blast lies at least this far past the buried ground, in its own lengths, and is pushed out by up to this
 * share of the crater's radius more (the blast's throw). */
const THROWN_CLEAR_LENGTHS = 0.5, THROWN_PUSH = 0.2;

/** The bodies of the records `records` of stroke `stroke`, `most` at most, given to `give` record by record as they are made.
 * What the frame of takers that the edit brought says of them, down to the group of each member asked about, is taken in the first
 * step, so the steps after may run on while later frames come; each of them asks one member's place. */
export function slainBodies(ctx: Making, stroke: number, records: Slain[], most: number, give: (bodies: Body[]) => void): Steps {
  const meta = ctx.walk.meta(), timetable = ctx.walk.walk(ctx.now / 1000), cells = timetable?.cells;
  return (function* () {
    if (!meta || !timetable || !cells) return () => {};
    const plans = plansOf(ctx, timetable, cells, Math.round(meta.frames[0].year * YEAR_MONTHS), records);
    yield 1;
    let room = most;
    for (const plan of plans.sort((a, b) => a.away - b.away)) {
      if (room <= 0) break;
      const found: { p: Place | null; v: Vanished }[] = [];
      for (const v of plan.asked) {
        found.push({ p: placeOfVanished(ctx, v), v });
        yield 1;
      }
      const bodies = made(ctx, meta.cell_m, meta.w, { rec: plan.rec, stroke, need: plan.need }, found).slice(0, room);
      room -= bodies.length;
      give(bodies);
    }
    return () => {};
  })();
}

/** What each record in sight asks about, among the members that vanished: its own draws put them in an order that is not the ranks'.
 * Read in the records' order, which says who asks a member first (`reserved`). */
function plansOf(ctx: Making, timetable: Timetable, cells: TakerCells, month: number, records: Slain[]): Plan[] {
  const plans: Plan[] = [], reserved = new Set<string>(), now = indexOf(cells.readings.now.takers).cells, groups: Groups = new Map();
  const [midX, midY] = [(ctx.sight[0] + ctx.sight[2]) / 2, (ctx.sight[1] + ctx.sight[3]) / 2];
  for (const rec of records) {
    const cell = now.get(rec.cell);
    if (!cell || cell.east < ctx.sight[0] || cell.west > ctx.sight[2] || cell.south < ctx.sight[1] || cell.north > ctx.sight[3]) continue;
    const made = cells.cell(rec.cell)!, slot = rec.group % HERD_SLOTS, row = made.rows.get(rowKey(rec.cell, slot, rec.root));
    if (row === undefined) continue;
    const need = Math.min(wholeMembers(rec.members, rec.cell, rec.group, KILL_STREAM[rec.cause], month), BODIES_PER_RECORD);
    // (A broken body is chosen by how near it lay to the blow, so as many as one record may are asked; the others a few more than needed, as a herd with no dry home has no place.)
    const most = rec.cause === 'broken' ? PLACES_MOST : Math.min(2 * need + 2, PLACES_MOST);
    const spans = vanishedOf(cells.map.w, made, cell, row, cells.tops(rec.cell, slot, rec.root));
    const asked = drawn(spans, most, seedOf(rec.cell, rec.group, rec.root), row, rec.group >= HERD_SLOTS, reserved);
    const held = asked.map(a => ({ ...a, g: heldGroup(timetable, cells, groups, a) }));
    if (need > 0 && asked.length) plans.push({ rec, need, asked: held, away: Math.hypot((cell.west + cell.east) / 2 - midX, (cell.north + cell.south) / 2 - midY) });
  }
  return plans;
}

/** The bodies of one record: of the places `found` (a member that vanished and where it stood), `plan.need` of them. */
function made(ctx: Making, cellM: number, w: number, plan: { rec: Slain; stroke: number; need: number }, found: { p: Place | null; v: Vanished }[]): Body[] {
  const { rec, stroke } = plan;
  const body = (p: Place, v: Vanished, angle: number, x: number, y: number, born: number | null): Body => ({
    id: 0, x, y, ent: p.ent, len: p.len, angle, cause: rec.cause, born: born ?? ctx.now, worldS: ctx.worldS, stroke, seed: unit(seedOf(rec.cell, v.sx, v.sy, v.rank), 9), drift: null, frozen: null, flight: null, look: 'animal', leaf: [0, 0, 0], sinks: false,
  });
  const turn = (v: Vanished) => 2 * Math.PI * unit(seedOf(rec.cell, v.sx, v.sy, v.rank), 3);
  const placed = found.filter((f): f is { p: Place; v: Vanished } => f.p !== null);
  if (rec.cause === 'broken') {
    // The nearest to the blow first: those under its blanket are buried; the rest lie thrown down, heading away from it.
    const near = placed.map(f => ({ ...f, hit: nearest(ctx.impacts, f.p.x, f.p.y) })).sort((a, b) => a.hit.d - b.hit.d).slice(0, plan.need);
    return near.flatMap(({ p, v, hit }) => {
      if (!hit.at) return [body(p, v, turn(v), p.x, p.y, null)];
      const buried = BURIED_RADII * hit.at.r, away = [(p.x - hit.at.x) / Math.max(hit.d, 1e-6), (p.y - hit.at.y) / Math.max(hit.d, 1e-6)];
      if (hit.d < buried) return [];
      const d = Math.max(hit.d, buried + THROWN_CLEAR_LENGTHS * p.len) + THROWN_PUSH * hit.at.r * unit(seedOf(rec.cell, v.sx, v.sy, v.rank), 4);
      return [body(p, v, Math.atan2(away[0], -away[1]), hit.at.x + away[0] * d, hit.at.y + away[1] * d, null)];
    });
  }
  return placed.slice(0, plan.need).map(({ p, v }) => {
    if (rec.cause === 'flame') {
      const front = ctx.fire.arrival(Math.floor(p.y / cellM) * w + Math.floor(p.x / cellM), p.x, p.y);
      return body(p, v, turn(v), p.x, p.y, front);
    }
    const b = body(p, v, turn(v), p.x, p.y, null);
    if (rec.lies) b.drift = driftOf(b, [rec.lies[0] * cellM, rec.lies[1] * cellM], unit(seedOf(rec.cell, v.sx, v.sy, v.rank), 5));
    return b;
  });
}

/** The impact nearest to a place and its distance, m (none: infinity). */
function nearest(impacts: Impact[], x: number, y: number): { at: Impact | null; d: number } {
  let best: { at: Impact | null; d: number } = { at: null, d: Infinity };
  for (const i of impacts) { const d = Math.hypot(x - i.x, y - i.y); if (d < best.d) best = { at: i, d }; }
  return best;
}

/** How floating body `b` goes to the place `to` (m): at `DRIFT_M_S` at most, turning slowly either way, its path bending a little to one side. */
function driftOf(b: Body, to: [number, number], draw: number): Drift {
  const away = Math.hypot(to[0] - b.x, to[1] - b.y), side = draw < 0.5 ? -1 : 1;
  return { x: to[0], y: to[1], seconds: Math.min(Math.max(away / DRIFT_M_S, DRIFT_LEAST_S), DRIFT_MOST_S), turn: side * DRIFT_TURN, bend: side * DRIFT_BEND };
}

/** The members of slot row `row` of cell `cell` (as made: `made`; a map `w` squares across) that vanished in the list the edit brought,
 * by the squares the cell holds: of its ranks in the list before (`tops`), those past the ones that stay and the ones a hunter is
 * seen to kill (the members a tool named dead are not among them: their bodies are the tool's, source-slain.ts `lay`). */
function vanishedOf(w: number, made: MadeCell, cell: TakerCell, row: number, tops: { was: number; is: number }): Span[] {
  const [west, north] = [Math.round(cell.west), Math.round(cell.north)], across = Math.round(cell.east) - west, squares = across * (Math.round(cell.south) - north);
  const out: Span[] = [];
  for (let j = 0; j < squares; j++) {
    const sx = west + (j % across), sy = north + Math.floor(j / across), was = split(tops.was, squares, j);
    const hunted = made.kills.filter(k => k.sy * w + k.sx === sy * w + sx && k.preyRow === row && k.preyRank < was).length;
    const first = split(tops.is, squares, j) + hunted;
    if (was > first) out.push({ sx, sy, first, count: was - first });
  }
  return out;
}

/** Up to `most` members of `spans` not yet `reserved` (and reserved now), each as likely as any other, in the order of the draws of
 * `seed`: a shuffle of their numbers as far as it is read, so a herd of millions costs what a few do. */
function drawn(spans: Span[], most: number, seed: number, row: number, young: boolean, reserved: Set<string>): Vanished[] {
  const total = spans.reduce((n, s) => n + s.count, 0), moved = new Map<number, number>(), out: Vanished[] = [];
  for (let i = 0; i < total && out.length < most; i++) {
    const j = i + Math.floor(unit(seed, i) * (total - i));
    let nth = moved.get(j) ?? j;
    moved.set(j, moved.get(i) ?? i);
    const span = spans.find(s => { if (nth < s.count) return true; nth -= s.count; return false; })!;
    const rank = span.first + nth, key = `${row}:${span.sx}:${span.sy}:${rank}`;
    if (reserved.has(key)) continue;
    reserved.add(key);
    out.push({ sx: span.sx, sy: span.sy, row, rank, young });
  }
  return out;
}

/** The group that holds the member `a`, made once for all the members asked of it (`groups`). */
function heldGroup(timetable: Timetable, cells: TakerCells, groups: Groups, a: Vanished): WalkGroup | null {
  const slot = cells.square(a.sy * timetable.w + a.sx).find(s => s.row === a.row);
  if (!slot) return null;
  const kept = groups.get(slot) ?? [];
  let g = kept.find(k => a.rank >= k.ranks[0] && a.rank < k.ranks[1]);
  if (!g) {
    g = timetable.groupOfRank(slot, a.rank) ?? undefined;
    if (!g) return null;
    groups.set(slot, kept);
    kept.push(g);
  }
  return g;
}

/** Where the member `a` stood when the edit's frame was first seen (null: it has no group, or its animal is not baked). */
function placeOfVanished(ctx: Making, a: Asked): Place | null {
  const t = ctx.now / 1000, g = a.g;
  if (!g) return null;
  const key = ctx.walk.chases.keyOf(g, a.rank, t) ?? g.keyOf(a.rank, t), s = Math.min(Math.max(t, key.t0), key.t1) - key.t0;
  return { x: key.p0[0] + key.v[0] * s, y: key.p0[1] + key.v[1] * s, ent: key.animal, len: a.young ? g.spec.youngM : g.spec.adultM };
}
