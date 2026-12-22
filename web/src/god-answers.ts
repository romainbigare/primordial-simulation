// What the core's answers to a stroke mean for the player (events.ts holds when they come): the reason a paint edited no
// cell, the heat under the brush, and what a settled stroke says it did.
import { UNCHANGED, type Brushed, type GodTool, type Settled } from './god-types';
import { mostWhy, planted } from './god-controls';
import type { Stroke } from './god-paint';

/** A stroke that filled at least this much open water with ground, m², says so (`Settled.filled`): less is the
 * liquid settling a little elsewhere over the new ground. */
const FILLED_LEAST_M2 = 1e4;
const FILLED = 'This buried water under land. Undo brings it back.';

/** The plain reason a paint of `tool` edited none of the cells under the brush ('': it did). The ground's tools and a lake
 * answer no cells: only whether they changed the world. */
export function paintWhy(tool: GodTool, r: Brushed): string {
  if (!r.cells.length) return r.changed ? '' : tool.reason(UNCHANGED);
  const done = (c: Brushed['cells'][number]) => c.done!.every(d => d);
  return r.cells.some(done) ? '' : tool.reason(mostWhy(r.cells.filter(c => !done(c))));
}

/** Heat's answer: the most progress of the cells that can light, and why none would light there ('' where one can). */
export function heatOf(tool: GodTool, cells: Brushed['cells']): { progress: number; lights: boolean; why: string } {
  const can = cells.filter(c => !c.why);
  return { progress: can.reduce((most, c) => Math.max(most, c.progress!), 0), lights: can.some(c => c.progress! >= 1), why: can.length ? '' : tool.reason(mostWhy(cells)) };
}

/** What the last stroke `st` did besides the counts of the result line (event-result.ts) that the player should know, as it settled with `r` ('': nothing). */
export function settledNote(st: Stroke, r: Settled): string {
  if (st.tool.trails && r.planted > 0) return planted(st.tool, r.planted, r.roots);
  return r.filled >= FILLED_LEAST_M2 ? FILLED : '';
}
