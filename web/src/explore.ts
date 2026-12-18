// Landmarks on the live map. Read the same leaf cover and tree heights as the drawing.
import type { CellTable } from './cell-table';
import type { CoverField } from './canopy';
import type { IconName } from './icons';
import type { Meta } from './data';
import type { Wet } from './earth';
import { FIELD, STANDS, TABLE_ROW, TREE_M } from './layout';
import { closedBy } from './paint';

export interface Place { label: string; icon: IconName; x: number; y: number; width: number }

/** Minimum leaf closure for a forest, and mean tree height in metres for a separate tall grove. */
const WOODS = 0.35, TALL_M = 10;
/** Minimum average elevation of high ground, m. */
const HIGH_M = 300;
/** Frame a stand in metres and a landform in squares so that the shore includes dry land and sea. */
const GROVE_M = 140, LANDSCAPE_SQUARES = 2;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Find the most closed woodland and tallest grove of the current season, the highest land and the
 * warmest dry square beside the sea. The coast view straddles the edge between the two squares. */
export function explorePlaces(m: Meta, t: CellTable, water: Wet, cover: CoverField | null): Place[] {
  const { w, h, globe } = m, n = w * h, wide = LANDSCAPE_SQUARES * m.cell_m;
  const layer = (l: number, i: number) => 4 * (l * n + i);
  let forest = -1, tall = -1, high = -1, coast = -1;
  let closed = WOODS, height = TALL_M, summit = HIGH_M, warmth = -Infinity;
  let coastX = 0, coastY = 0;
  for (let i = 0; i < n; i++) {
    if (water.wet[i]) continue;
    const row = t.of[i] * t.len, z = t.rows[row + TABLE_ROW.z], temp = t.rows[row + TABLE_ROW.t];
    if (z > summit) { summit = z; high = i; }
    if (cover && cover.w === w && cover.h === h) {
      const leaves = closedBy(cover.data, i, layer, STANDS);
      const metres = cover.data[layer(FIELD.tall, i) + STANDS];
      if (leaves > closed && metres >= TREE_M) { closed = leaves; forest = i; }
      if (leaves > WOODS && metres > height) { height = metres; tall = i; }
    }
    if (temp <= warmth) continue;
    const x = i % w, y = Math.floor(i / w);
    for (const [dx, dy] of SIDES) {
      const nx = globe ? (x + dx + w) % w : x + dx, ny = y + dy;
      if (nx < 0 || nx >= w || ny < 0 || ny >= h || !water.sea[ny * w + nx]) continue;
      warmth = temp; coast = i; coastX = dx; coastY = dy;
      break;
    }
  }
  const out: Place[] = [];
  const add = (label: string, icon: IconName, i: number, width: number, dx = 0, dy = 0) => {
    if (i >= 0) out.push({ label, icon, x: i % w + 0.5 + dx * 0.5, y: Math.floor(i / w) + 0.5 + dy * 0.5, width });
  };
  add('Forest', 'nature', forest, GROVE_M);
  if (tall !== forest) add('Tall trees', 'plant', tall, GROVE_M);
  add('High ground', 'mountains', high, wide);
  add('Coast', 'wave', coast, wide, coastX, coastY);
  return out;
}
