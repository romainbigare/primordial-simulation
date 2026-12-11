// A long way cut at the squares whose paths are built (lines.ts): where the way runs inside one it is a line of its own, of the class `LINE_WAY_UNDER` (it shows as a
// way alone, for the paths stand in for it there); the rest of the way keeps its class. A way that runs through no built square is not cut.
import { LINE_WAY_UNDER } from './layout';
import type { Line } from './line-list';
import type { V2 } from './walk/walk-types';

/** `line` cut where it enters and leaves the squares `built` (`x:y`, of `cellM` m): its pieces, each from one vertex to the next vertex that lies in the other kind of square (a segment is taken by its middle). */
export function cutAt(line: Line, cellM: number, built: Set<string>): Line[] {
  const under = (a: V2, b: V2): boolean => built.has(`${Math.floor((a[0] + b[0]) / 2 / cellM)}:${Math.floor((a[1] + b[1]) / 2 / cellM)}`);
  const pts = line.points, inside = pts.slice(1).map((p, i) => under(pts[i], p));
  if (!inside.some(Boolean)) return [line];
  const pieces: Line[] = [];
  for (let from = 0; from < inside.length;) {
    let to = from + 1;
    while (to < inside.length && inside[to] === inside[from]) to++;
    pieces.push({ ...line, key: `${line.key}~${pieces.length}`, points: pts.slice(from, to + 1), kind: inside[from] ? LINE_WAY_UNDER : line.kind });
    from = to;
  }
  return pieces;
}
