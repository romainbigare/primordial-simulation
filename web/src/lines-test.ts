// A made-up set of lines for the page, in place of the ways the world's herds went (the lines' layer draws what a source gives it, lines.ts): two long ways
// that cross, one with a loop, and a path inside the middle square, all curved, about the middle of the map.
import { LINE_PATH, LINE_WAY } from './layout';
import type { Herd } from './herd-places';
import type { Line } from './line-list';
import type { V2 } from './walk/walk-types';

/** A point of each curve is this many squares from the next, along the curve, and the curves wander by this share of their length. */
const STEP_SQUARES = 0.25, WANDER = 0.12;

/** The points of a curve from `from` to `to` (squares) that sways by `wander` of its length with `turns` half waves. */
function curve(from: V2, to: V2, turns: number, wander: number, cellM: number): V2[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]), n = Math.max(2, Math.ceil(length / STEP_SQUARES));
  const across: V2 = [-(to[1] - from[1]) / length, (to[0] - from[0]) / length];
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n, sway = wander * length * Math.sin(Math.PI * turns * u) * Math.sin(Math.PI * u);
    return [(from[0] + (to[0] - from[0]) * u + across[0] * sway) * cellM, (from[1] + (to[1] - from[1]) * u + across[1] * sway) * cellM] as V2;
  });
}

/** The made-up lines of a map of `w` x `h` squares of `cellM` m, each carrying a herd of `herds` (in turn) for its rider. */
export function testLines(map: { w: number; h: number; cellM: number }, herds: Herd[]): Line[] {
  const { w, h, cellM } = map, mid: V2 = [w / 2, h / 2], reach = Math.min(w, h) / 4;
  const loop = Array.from({ length: 33 }, (_, i) => {
    const a = (2 * Math.PI * i) / 32;
    return [(mid[0] + 0.5 * reach + reach * 0.35 * Math.cos(a)) * cellM, (mid[1] - 0.2 * reach + reach * 0.35 * Math.sin(a)) * cellM] as V2;
  });
  const lines = [
    { key: 'way-a', points: curve([mid[0] - reach, mid[1] + 0.2 * reach], [mid[0] + reach, mid[1] - 0.3 * reach], 2, WANDER, cellM), seed: 0.1, used: 0.8, animal: 0, kind: LINE_WAY, herd: null },
    { key: 'way-b', points: curve([mid[0] - 0.4 * reach, mid[1] - reach], [mid[0] + 0.6 * reach, mid[1] + reach], 3, WANDER, cellM), seed: 0.55, used: 0.3, animal: 0, kind: LINE_WAY, herd: null },
    { key: 'loop', points: loop, seed: 0.8, used: 0.5, animal: 0, kind: LINE_WAY, herd: null },
    { key: 'path', points: curve([Math.floor(mid[0]) + 0.1, Math.floor(mid[1]) + 0.2], [Math.floor(mid[0]) + 0.9, Math.floor(mid[1]) + 0.75], 4, 0.08, cellM), seed: 0.3, used: 0.6, animal: 0, kind: LINE_PATH, herd: null },
  ];
  return lines.map((l, i) => { const herd = herds.length ? herds[(i * 7) % herds.length] : null; return { ...l, herd, animal: herd?.animal ?? 0 }; });
}
