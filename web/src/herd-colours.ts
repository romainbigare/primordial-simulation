// How the page names a herd's animal on the map and in the Animals panel: its colour, and a count in few characters.

/** The colours of the animals' marks, by the animal's number in the baked order (`colourOf`). */
export const COLOURS = ['#f4a340', '#4fd1e8', '#f472b6', '#a78bfa', '#7dd36f', '#f87171'];

/** The colour animal `k` (its number in the baked order) is marked in, on the map and in the Animals panel. */
export const colourOf = (k: number): string => COLOURS[((k % COLOURS.length) + COLOURS.length) % COLOURS.length];

/** A count in few characters: 48, 1.2k, 3.4M. */
export function shortCount(n: number): string {
  const r = Math.round(n);
  if (r < 1000) return String(r);
  if (r < 1e6) return `${(r / 1e3).toFixed(r < 1e4 ? 1 : 0)}k`;
  return `${(r / 1e6).toFixed(r < 1e7 ? 1 : 0)}M`;
}
