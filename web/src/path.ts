// A path: the way the middle of a boot's sole or of a fingertip went, as places joined by straight legs. With a width it is
// the one shape of the small god tools (blow.ts), from the hand to the core (core/src/edit/path.rs): all within half the
// width of the path. The unit is the caller's.
import type { Point } from './stroke';

/** How far the place `p` lies from the leg from `a` to `b`. */
export function offLeg(p: Point, a: Point, b: Point): number {
  const wx = b[0] - a[0], wy = b[1] - a[1], x = p[0] - a[0], y = p[1] - a[1], far2 = wx * wx + wy * wy;
  const t = far2 > 0 ? Math.min(Math.max((x * wx + y * wy) / far2, 0), 1) : 0;
  return Math.hypot(x - t * wx, y - t * wy);
}

/** How far the place `p` lies from `path` (at least one place). */
export function offPath(path: readonly Point[], p: Point): number {
  let off = Math.hypot(p[0] - path[0][0], p[1] - path[0][1]);
  for (let i = 1; i < path.length; i++) off = Math.min(off, offLeg(p, path[i - 1], path[i]));
  return off;
}

/** How far along `path` each of its places lies, from its first. */
export function alongPath(path: readonly Point[]): number[] {
  let far = 0;
  return path.map((p, i) => (far += i ? Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0));
}

/** The rectangle about `path` (west, north, east, south), `aside` farther to each side. */
export function pathBox(path: readonly Point[], aside: number): [number, number, number, number] {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of path) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  return [box[0] - aside, box[1] - aside, box[2] + aside, box[3] + aside];
}

/** The places of `path` (by number, the first and the last among them) that alone keep it within `most` of where it goes (Douglas and Peucker 1973). */
export function plainPath(path: readonly Point[], most: number): number[] {
  const kept = [0], last = path.length - 1;
  const keep = (from: number, to: number): void => {
    let far = most, at = -1;
    for (let i = from + 1; i < to; i++) { const off = offLeg(path[i], path[from], path[to]); if (off > far) { far = off; at = i; } }
    if (at > 0) { keep(from, at); keep(at, to); } else kept.push(to);
  };
  if (last > 0) keep(0, last);
  return kept;
}
