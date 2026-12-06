// Where the members of the takers that an edit killed stood (web/src/bodies.ts): the places of the herds' members are a pure
// function of seeds, ways and time that the GPU works out (lib/herd_flock.wgsl `member_stands`), so the page asks the GPU for those of the ranks that
// vanished from a slot at the frame the edit brought (the same functions the draw of the animals calls, web/shaders/bodies_place.wgsl)
// and reads the answer back, never a second copy of them.
import { Draw, Gpu, Uniforms } from './gpu';
import type { Creatures, HerdView } from './creatures';
import { SITES_SIDE, SLOT_TEXELS, SLOTS, SlotTable, TEXEL, TakerCell, WINDOW, windowOf } from './herds';

/** The members one draw of the places asks about at most (web/shaders/bodies_place.wgsl `PLACES_MOST`). */
export const PLACES_MOST = 64;
/** The texels a member's answer takes, the sites' sides a place is held over (a third of it below the site cell's corner), and
 * the length the length is held over, m (bodies_place.wgsl `PLACE_TEXELS`, `PLACE_SPAN`, `LENGTH_MOST_M`). */
const PLACE_TEXELS = 4, PLACE_SPAN = 3, LENGTH_MOST_M = 16;
/** The ages a member is asked for (lib/herd_marks.wgsl `AGE_ADULT`, `AGE_YOUNG`). */
const AGE_ADULT = 0, AGE_YOUNG = 1;

/** A member that vanished from a slot at a frame: the square it stood in, its slot's row in the table, its rank in the square, and
 * whether it is young. */
export interface Vanished { sx: number; sy: number; row: number; rank: number; young: boolean }
/** Where it stood: m from the map's north-west corner, the animal it is (the library's index) and its length, m. */
export interface Place { x: number; y: number; ent: number; len: number }

/** The members of slot row `row` of cell `cell` that vanished between the two frames of `table` (a map `w` squares across): the
 * ranks past those that stay, walk over an edge or are killed by a hunter (lib/herd_marks.wgsl `member_alive`, `prey_killed`), in
 * each square the cell holds, square after square. */
export function vanishedOf(table: SlotTable, w: number, cell: TakerCell, row: number, young: boolean): Vanished[] {
  const [west, north] = [Math.round(cell.west), Math.round(cell.north)], across = Math.round(cell.east) - west, squares = across * (Math.round(cell.south) - north);
  const out: Vanished[] = [];
  for (let j = 0; j < squares; j++) {
    const sx = west + (j % across), sy = north + Math.floor(j / across), at = ((sy * SLOTS + row) * w + sx) * SLOT_TEXELS * TEXEL, t = table.table;
    const [was, is, out_, killed] = [t[at], t[at + 1], t[at + 3 * TEXEL + 1], t[at + 4 * TEXEL]];
    for (let rank = is + out_ + killed; rank < was; rank++) out.push({ sx, sy, row, rank, young });
  }
  return out;
}

/** Ask the GPU where the members `asked` stood, at the moment `view` holds (the draw `creatures` makes): their places, in the
 * order asked (null: the member's herd had no dry home, or its animal is not baked). Members are asked about in draws of at most
 * `PLACES_MOST` that lie in one window of squares (lib/herd_marks.wgsl `WINDOW`). */
export async function vanishedPlaces(gpu: Gpu, creatures: Creatures, view: HerdView, binds: Draw['binds'], asked: Vanished[]): Promise<(Place | null)[]> {
  const table = creatures.slots(), world = creatures.meta();
  const out: (Place | null)[] = asked.map(() => null);
  if (!table || !world) return out;
  const grounds = creatures.groundsOf(), sp = world.cell_m / SITES_SIDE, left = asked.map((_, k) => k);
  while (left.length) {
    // The first member's square starts a window, with all that lie in it, as many as one draw holds.
    const first = asked[left[0]], here = left.filter(k => asked[k].sx - first.sx >= 0 && asked[k].sx - first.sx < WINDOW && asked[k].sy - first.sy >= 0 && asked[k].sy - first.sy < WINDOW).slice(0, PLACES_MOST);
    for (const k of here) left.splice(left.indexOf(k), 1);
    const near = windowOf(table, world.w, world.h, SLOTS, first.sx, first.sy, 0, 0);
    const u = creatures.uniforms(view, [first.sx, first.sy], near.slots);
    const ways = creatures.wayBinds(view, near, null, grounds, [first.sx, first.sy], [first.sx + WINDOW - 1, first.sy + WINDOW - 1]);
    const items = new Uniforms(PLACES_MOST);
    for (const k of here) { const a = asked[k]; items.ivec4(a.sx - first.sx + WINDOW * (a.sy - first.sy), a.row, a.rank, a.young ? AGE_YOUNG : AGE_ADULT); }
    const width = PLACES_MOST * PLACE_TEXELS, target = gpu.texture('bodies', width, 1, 'rgba8unorm', 1, 1, true);
    const p = gpu.pass(target, [0, 0, 0, 0]);
    p.draw('bodies_place', { rect: [0, 0, width, 1], binds: { ...binds, 3: u.buffer, ...ways, 4: items.buffer } }, false);
    p.end();
    const bytes = await gpu.read(target);
    gpu.drop(target);
    const byte = (texel: number, c: number) => bytes[4 * texel + c];
    here.forEach((k, i) => {
      const t = PLACE_TEXELS * i;
      if (byte(t + 1, 3) === 0) return;
      const held = (n: number) => ((byte(n, 0) << 16 | byte(n, 1) << 8 | byte(n, 2)) / 16777215) * PLACE_SPAN - PLACE_SPAN / 3;
      const site = [byte(t + 2, 0) << 8 | byte(t + 2, 1), byte(t + 2, 2) << 8 | byte(t + 2, 3)];
      out[k] = { x: (site[0] + held(t)) * sp, y: (site[1] + held(t + 1)) * sp, ent: byte(t, 3), len: ((byte(t + 3, 0) << 8 | byte(t + 3, 1)) / 65535) * LENGTH_MOST_M };
    });
  }
  return out;
}
