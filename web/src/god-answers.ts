// What the core's answers to a stroke mean for the player (events.ts holds when they come): the reason a paint edited no
// cell, the heat under the brush, and what a settled event says it did.
import { UNCHANGED, heldOf, type Brushed, type GodPage, type GodTool, type Settled } from './god-types';
import { resultLine, tally } from './event-result';
import { mostWhy, planted } from './god-controls';
import type { Stroke } from './god-paint';

/** A stroke that filled at least this much open water with ground, m², says so (`Settled.filled`): less is the
 * liquid settling a little elsewhere over the new ground. */
const FILLED_LEAST_M2 = 1e4;
const FILLED = 'This buried water under land. Undo brings it back.';

/** The plain reason a paint of `tool` edited none of the cells under the brush ('': it did). The ground's tools and a lake
 * answer no cells: only whether they changed the world, and a lake why not. */
export function paintWhy(tool: GodTool, r: Brushed): string {
  if (!r.cells.length) return r.changed ? '' : tool.reason(r.why || UNCHANGED);
  const done = (c: Brushed['cells'][number]) => c.done!.every(d => d);
  return r.cells.some(done) ? '' : tool.reason(mostWhy(r.cells.filter(c => !done(c))));
}

/** Heat's answer: the most progress of the cells that can light, and why none would light there ('' where one can). */
export function heatOf(tool: GodTool, cells: Brushed['cells']): { progress: number; lights: boolean; why: string } {
  const can = cells.filter(c => !c.why);
  return { progress: can.reduce((most, c) => Math.max(most, c.progress!), 0), lights: can.some(c => c.progress! >= 1), why: can.length ? '' : tool.reason(mostWhy(cells)) };
}

/** What the last stroke `st` did besides the counts of the result line (event-result.ts) that the player should know, as it settled with `r` ('': nothing). */
function settledNote(st: Stroke, r: Settled): string {
  if (st.tool.trails && r.planted > 0) return planted(st.tool, r.planted, r.roots);
  return r.filled >= FILLED_LEAST_M2 ? FILLED : '';
}

/** What the settled event of the strokes `list` (oldest first) says, and the bodies it killed. Its result line is told
 * where `lined`: the event stands (it is not undone) and no newer one goes on. */
export function tellSettled(page: GodPage, said: (why: string) => void, list: Stroke[], r: Settled, lined: boolean): void {
  const newest = [...list].reverse(), last = newest[0], planting = newest.find(st => st.tool.trails) ?? last;
  if (r.unplanted) said(planting.tool.reason(r.unplanted));
  if (r.unrained) said((newest.find(st => heldOf(st.tool)?.storm) ?? last).tool.reason(r.unrained));
  if (r.slain.length) page.slain(r.slain, last.id);
  tally(last.toll, r);
  if (lined) page.told(resultLine(list.map(st => st.toll), settledNote(planting, r), page.squareM()));
}
