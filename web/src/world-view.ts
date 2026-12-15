// What the page reads of a world to frame and time it: the squares that hold land (a phone's fit) and the world's time.
import { type World, YEAR_SEASONS } from './data';
import { wetOf } from './earth';
import { DAY_S } from './between';

/** The squares that hold land in the first frame of world `w` (x0, y0, x1, y1), what a fit frames on a phone; null:
 * none. */
export function landBox(w: World): [number, number, number, number] | null {
  const { sea } = wetOf(w, 0), W = w.meta.w;
  let x0 = W, y0 = w.meta.h, x1 = 0, y1 = 0;
  sea.forEach((s, i) => {
    if (s) return;
    const x = i % W, y = (i / W) | 0;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  });
  return x1 > x0 ? [x0, y0, x1, y1] : null;
}

/** The world time of frame `f` of world `w`, s (between.ts). */
/** The season frame `f` of world `w` stands in: the number of seasons since the start, from the first month (a month's year is its start, as `YEAR_MONTHS` months a year). */
export const seasonOf = (w: World, f: number) => Math.floor(w.meta.frames[f].year * YEAR_SEASONS + 1e-6);

/** The years between two frames of world `w`, on the mean (1 where it has under two). */
export const frameSpacing = (w: World): number => {
  const f = w.meta.frames;
  return f.length < 2 ? 1 : (f[f.length - 1].year - f[0].year) / (f.length - 1);
};

export const worldSeconds = (w: World, f: number) => w.meta.frames[f].year * w.meta.days_per_year * DAY_S;
