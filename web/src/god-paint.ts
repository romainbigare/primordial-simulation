// What a paint of a stroke of god mode adds (god-brushwork.ts `paint`): the stroke under way and the amount a tool's paint lays.
import { amountOf, heldOf, type GodTool } from './god-types';
import type { Point } from './stroke';
import type { Toll } from './event-result';

/** A stroke under way: its tool, the place and time of its last paint (squares, ms), when it began (ms), where the
 * brush is now (squares) and where it was since its last paint, in order (of a tool that follows the path), the paints
 * sent, when its brush was let go (ms; 0: not yet), and whether a paint of it waits for the core's answer (a tool with a rate paints again only once answered, with the time since and
 * the path since: the core may take longer over a paint than a frame). */
export interface Stroke {
  /** Of a tap that grew while held: by how many sizes (god.ts). */
  grown: number;
  /** What the core's answers to it have told (event-result.ts). */
  toll: Toll;
  tool: GodTool; last: [number, number, number]; began: number; now: [number, number]; path: [number, number][];
  sent: number; letGo: number; waiting: boolean;
  /** Of a tool that comes in waves: when its last wave was launched (ms). */
  waved: number;
  /** Of a tool with a rate: the time its paints covered, ms (the last covers what a tap lacks, `HeldRun.tapS`), and
   * what they added at the brush's centre, in its unit (`HeldRun.strokeMost`). */
  covered: number; added: number;
  /** Of heat: how much of the heat that lights it the cell under the brush nearest to lighting holds, of those that can
   * light (-1: no heat asked): the stroke ends as it lights (`HeldRun.settlesLit`), so its ring is full then; and when
   * (ms) the ground first lit under it (0: not yet), as its fire bursts (shaders/brushfire.wgsl: the burst). */
  progress: number; lit: number;
  /** Its number among the strokes of the page (the bodies of what it killed carry it, `GodPage.slain`), the number of the
   * event it is part of (stroke.ts), and whether the fire it lit was settled while the event goes on. */
  id: number; event: number; stirred: boolean;
  /** Of a fingertip that a thumb on the big button moves (a phone): where the thumb came down, css px, and where on the map the fingertip was then
   * (squares; null: the finger or the mouse is on the map itself). */
  grip: { x: number; y: number; at: Point } | null;
}

/** The brush of stroke `st` is at `at` (squares) now: of a tool that follows the path, where it was is kept. */
export function follow(st: Stroke, at: Point): void {
  if (at[0] === st.now[0] && at[1] === st.now[1]) return;
  if (heldOf(st.tool)?.follows) st.path.push(st.now);
  st.now = at;
}

/** What the paint at `now` (ms) of stroke `st`, in a brush of radius `radius` m, adds: the amount asked and the amount
 * the stroke may still add (`HeldRun.strokeMost`). A tool with a rate adds what the time since its last paint covers
 * (no more than `HeldRun.mostS`; of the `last` paint, no less than what its tap lacks), its rate doubling every `doubling`
 * s it has been held, at most `doublings` times; another its amount. The stroke's `covered` time grows by what it covers. */
export function paintOf(st: Stroke, radius: number, now: number, last: boolean): { asked: number; amount: number } {
  const t = st.tool, held = heldOf(t);
  const ms = Math.max(Math.min(now - st.last[2], 1000 * (held?.mostS ?? Infinity)), last && held?.tapS ? 1000 * held.tapS - st.covered : 0);
  st.covered += ms;
  const rate = held ? held.rate(radius) * (held.doubling ? 2 ** Math.min((now - st.began) / 1000 / held.doubling, held.doublings ?? Infinity) : 1) : 0;
  const left = held?.strokeMost ? Math.max(held.strokeMost(radius) - Math.abs(st.added), 0) : Infinity;
  const asked = amountOf(t)?.() ?? (rate * ms) / 1000;
  return { asked, amount: Math.sign(asked) * Math.min(Math.abs(asked), left) };
}
