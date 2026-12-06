// The bodies of the takers an edit killed, made from the core's records (`Slain`, god-types.ts): of each record the whole members
// that died (kills.ts `wholeMembers`: the floor and one more with the probability of the fraction), each at the place a member of its
// slot stood, found among the members that vanished from the slot in the frame the edit brought (body-places.ts), and the way
// each cause leaves it (bodies.ts).
import { Body, DRIFT_BEND, DRIFT_LEAST_S, DRIFT_MOST_S, DRIFT_M_S, DRIFT_TURN, Drift, BODY_KIND } from './body-types';
import { PLACES_MOST, Place, Vanished, vanishedPlaces, vanishedOf } from './body-places';
import type { Creatures, HerdView } from './creatures';
import { YEAR_MONTHS } from './data';
import type { Fire } from './fire';
import type { Draw, Gpu } from './gpu';
import type { Slain } from './god-types';
import { SLOTS, rowKey } from './herds';
import { unitOf, wholeMembers } from './kills';

/** A body that struck the ground: where (m from the map's corner) and the radius of its crater, m. */
export interface Impact { x: number; y: number; r: number }

/** What the bodies are made with: the GPU and the animals' draw, the view and the bindings of the places' draw, the strokes' impacts, the
 * Fire look, the time (performance.now, ms, and the world's, s), and the squares in sight (west, north, east, south). */
export interface Making { gpu: Gpu; creatures: Creatures; view: HerdView; binds: Draw['binds']; impacts: Impact[]; fire: Fire; now: number; worldS: number; sight: number[] }

/** The most bodies one record makes (a herd's dead on one patch are as many as this at most), so a stroke over a great herd costs
 * what a few score cost; the rest are not drawn. */
const BODIES_PER_RECORD = 24;
/** The blanket of ejecta of a crater reaches this many of its radii (the core's `BLANKET_RADII`, core/src/edit/impact.rs): what lies
 * under it is buried, and is not drawn. */
const BURIED_RADII = 2.5;
/** A body thrown down by a blast lies at least this far past the buried ground, in its own lengths, and is pushed out by up to this
 * share of the crater's radius more (the blast's throw). */
const THROWN_CLEAR_LENGTHS = 0.5, THROWN_PUSH = 0.2;

/** The bodies of the records `jobs` (each with the stroke it belongs to). */
export async function slainBodies(ctx: Making, jobs: { rec: Slain; stroke: number }[]): Promise<Body[]> {
  const meta = ctx.creatures.meta(), table = ctx.creatures.slots();
  if (!meta || !table) return [];
  const month = Math.round(meta.frames[0].year * YEAR_MONTHS);
  // The members each record asks about, among those that vanished: its own draws put them in an order that is not the ranks'.
  const asked: Vanished[] = [], plans: { rec: Slain; stroke: number; need: number; from: number; to: number }[] = [], reserved = new Set<string>();
  for (const { rec, stroke } of jobs) {
    const cell = ctx.creatures.cellOf(rec.cell), row = table.rows.get(rowKey(rec.cell, rec.group % SLOTS, rec.root));
    if (!cell || row === undefined || cell.east < ctx.sight[0] || cell.west > ctx.sight[2] || cell.south < ctx.sight[1] || cell.north > ctx.sight[3]) continue;
    const need = Math.min(wholeMembers(rec.members, rec.cell, rec.group, BODY_KIND[rec.cause], month), BODIES_PER_RECORD);
    const key = (v: Vanished) => `${v.row}:${v.sx}:${v.sy}:${v.rank}`;
    const all = vanishedOf(table, meta.w, cell, row, rec.group >= SLOTS).filter(v => !reserved.has(key(v)));
    all.sort((a, b) => unitOf(rec.cell, rec.group, a.sx, a.sy, a.rank) - unitOf(rec.cell, rec.group, b.sx, b.sy, b.rank));
    // (A broken body is chosen by how near it lay to the blow, so all are asked; the others by their own draws, and a few more than needed, as a herd with no dry home has no place.)
    const take = all.slice(0, rec.cause === 'broken' ? PLACES_MOST : Math.min(2 * need + 2, PLACES_MOST));
    take.forEach(v => reserved.add(key(v)));
    if (need > 0 && take.length) plans.push({ rec, stroke, need, from: asked.length, to: asked.push(...take) });
  }
  if (!asked.length) return [];
  const places = await vanishedPlaces(ctx.gpu, ctx.creatures, ctx.view, ctx.binds, asked);
  const out: Body[] = [];
  for (const plan of plans) out.push(...made(ctx, meta.cell_m, meta.w, plan, places.slice(plan.from, plan.to).map((p, k) => ({ p, v: asked[plan.from + k] }))));
  return out;
}

/** The bodies of one record: of the places `found` (a member that vanished and where it stood), `plan.need` of them. */
function made(ctx: Making, cellM: number, w: number, plan: { rec: Slain; stroke: number; need: number }, found: { p: Place | null; v: Vanished }[]): Body[] {
  const { rec, stroke } = plan;
  const body = (p: Place, v: Vanished, angle: number, x: number, y: number, born: number | null): Body => ({
    x, y, ent: p.ent, len: p.len, angle, cause: rec.cause, born: born ?? ctx.now, worldS: ctx.worldS, stroke, seed: unitOf(rec.cell, v.sx, v.sy, v.rank, 9), drift: null, frozen: null,
  });
  const turn = (v: Vanished) => 2 * Math.PI * unitOf(rec.cell, v.sx, v.sy, v.rank, 3);
  const placed = found.filter((f): f is { p: Place; v: Vanished } => f.p !== null);
  if (rec.cause === 'broken') {
    // The nearest to the blow first: those under its blanket are buried; the rest lie thrown down, heading away from it.
    const near = placed.map(f => ({ ...f, hit: nearest(ctx.impacts, f.p.x, f.p.y) })).sort((a, b) => a.hit.d - b.hit.d).slice(0, plan.need);
    return near.flatMap(({ p, v, hit }) => {
      if (!hit.at) return [body(p, v, turn(v), p.x, p.y, null)];
      const buried = BURIED_RADII * hit.at.r, away = [(p.x - hit.at.x) / Math.max(hit.d, 1e-6), (p.y - hit.at.y) / Math.max(hit.d, 1e-6)];
      if (hit.d < buried) return [];
      const d = Math.max(hit.d, buried + THROWN_CLEAR_LENGTHS * p.len) + THROWN_PUSH * hit.at.r * unitOf(rec.cell, v.sx, v.sy, v.rank, 4);
      return [body(p, v, Math.atan2(away[0], -away[1]), hit.at.x + away[0] * d, hit.at.y + away[1] * d, null)];
    });
  }
  return placed.slice(0, plan.need).map(({ p, v }) => {
    if (rec.cause === 'flame') {
      const front = ctx.fire.arrival(Math.floor(p.y / cellM) * w + Math.floor(p.x / cellM), p.x, p.y);
      return body(p, v, turn(v), p.x, p.y, front);
    }
    const b = body(p, v, turn(v), p.x, p.y, null);
    if (rec.ashore) b.drift = driftOf(b, [rec.ashore[0] * cellM, rec.ashore[1] * cellM], unitOf(rec.cell, v.sx, v.sy, v.rank, 5));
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
