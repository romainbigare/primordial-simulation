// The one line an event leaves behind (handover 11.2): what the core says it did, gathered from all the answers to its
// strokes, in plain words. It counts only what the core gives: the takers that died and the land the flames reached.
import type { Slain } from './god-types';

/** What the answers to a stroke have told so far: the members that died (real counts) and the squares burnt. */
export interface Toll { died: number; burnt: Set<number> }
export const noToll = (): Toll => ({ died: 0, burnt: new Set() });

/** Add what an answer of the core says to the toll of a stroke. */
export function tally(t: Toll, r: { slain?: Slain[]; squares?: number[] }): void {
  for (const s of r.slain ?? []) t.died += s.members;
  for (const sq of r.squares ?? []) t.burnt.add(sq);
}

/** An area `m2` (m²) in words: km² from a tenth of one, else hectares. */
export const areaText = (m2: number) => (m2 >= 1e5 ? `${(m2 / 1e6).toPrecision(2)} km²` : `${Math.max(Math.round(m2 / 1e4), 1)} ha`);

/** The line of an event of the strokes' tolls `tolls` on a map of squares `squareM` m a side, `note` what else it did
 * ('': nothing). A count of members is never rounded up, and none is said under one. */
export function resultLine(tolls: Toll[], note: string, squareM: number): string {
  const died = Math.floor(tolls.reduce((n, t) => n + t.died, 0)), burnt = new Set(tolls.flatMap(t => [...t.burnt])).size;
  return [
    died >= 1 ? `${died.toLocaleString('en-US')} ${died === 1 ? 'animal' : 'animals'} died.` : '',
    burnt ? `${areaText(burnt * squareM * squareM)} of land burned.` : '',
    note,
  ].filter(Boolean).join(' ');
}

/** Show `line` in `box` ('': nothing): it fades by itself (style.css `.result`). */
export function showResult(box: HTMLElement, line: string): void {
  box.hidden = true;
  box.textContent = line;
  if (!line) return;
  // (A box seen again after a layout plays its fade from the start.)
  void box.offsetWidth;
  box.hidden = false;
}
