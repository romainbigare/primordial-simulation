// The bodies of the groups in view as a source of the sprite layer (live-source.ts): the members of the groups the walk's timetable holds
// (walk-timetable.ts) that stand in the squares in sight, but not those a kill's scene holds (source-chase.ts). A body's key is its group's
// (walk-group.ts `keyOf`), a function of the page's real clock and the group's seeds alone.
import type { Creatures } from './creatures';
import { CHANGE_HZ, LiveBox, LiveItem, LiveSource, addItem } from './live-source';
import type { Lod } from './live-lod';
import { packMotion } from './sprite-keys';
import { placeOf } from './walk/walk-chase';
import type { WalkGroup } from './walk/walk-group';

/** The bodies of one group have ids this far apart at least: a group's id times this, plus the body's place in the group. */
const GROUP_IDS = 4096;
export class WalkSource implements LiveSource {
  /** Grows when the groups in view, their censuses or the scenes change. */
  version = 0;
  private readonly byId = new Map<number, WalkGroup>();
  private groups: WalkGroup[] | null = null;
  private signature = NaN;
  private scenes = '';

  constructor(private readonly creatures: Creatures) {}

  /** Take the groups in view of the frame at real time `t`; the version moves on where the bodies they hold may differ from the last frame's. */
  use(groups: WalkGroup[], t: number): void {
    let word = groups.length;
    for (const g of groups) word = Math.imul(word, 31) + (g.id % 2147483647) + Math.imul(g.census.revision, 7) + (g.fading(t) ? 1 : 0) | 0;
    const scenes = this.creatures.chases.any() ? this.creatures.chases.layout() : '';
    if (word === this.signature && scenes === this.scenes) return;
    this.signature = word;
    this.scenes = scenes;
    this.groups = groups.slice();
    this.version++;
  }

  list(_box: LiveBox, lod: Lod, nowS: number, out: LiveItem[]): void {
    this.byId.clear();
    const held = this.creatures.chases.any();
    for (const g of this.groups ?? []) {
      this.byId.set(g.id, g);
      const sizePx = g.spec.adultM / lod.mpp;
      for (let rank = g.ranks[0]; rank < g.ranks[0] + g.census.most && rank - g.ranks[0] < GROUP_IDS; rank++) {
        if ((held && this.creatures.chases.holds(placeOf(g, rank))) || !g.visible(rank, nowS)) continue;
        addItem(out, g.id * GROUP_IDS + (rank - g.ranks[0]), sizePx);
      }
    }
  }

  keyOf(id: number, nowS: number, out: Float32Array): number {
    const first = Math.floor(id / GROUP_IDS), g = this.byId.get(first), meta = this.creatures.meta();
    if (!g || !meta) { out.fill(0); return Infinity; }
    const rank = g.ranks[0] + (id - first * GROUP_IDS), due = packMotion(out, g.keyOf(rank, nowS), meta.cell_m, nowS);
    return g.changing(rank, nowS) ? Math.min(due, nowS + 1 / CHANGE_HZ) : due;
  }
}
