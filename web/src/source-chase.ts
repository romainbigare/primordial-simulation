// The bodies of the kills' scenes as a source of the sprite layer (live-source.ts): the prey and the hunters the scenes hold (walk-chases.ts), each
// drawn wherever it stands whether or not its group is in view. A scene gives a body its key while it lasts, else its group's timetable does.
import type { Creatures } from './creatures';
import { CHANGE_HZ, LiveBox, LiveItem, LiveSource, addItem } from './live-source';
import type { Lod } from './live-lod';
import { packMotion } from './sprite-keys';
import type { BodyRef } from './walk/walk-types';

export class ChaseSource implements LiveSource {
  private refs: BodyRef[] = [];
  private layout = '';
  private moved = 0;

  constructor(private readonly creatures: Creatures) {}

  /** Grows when the scenes change. */
  get version(): number {
    const layout = this.creatures.chases.layout();
    if (layout !== this.layout) { this.layout = layout; this.moved++; }
    return this.moved;
  }

  list(_box: LiveBox, lod: Lod, nowS: number, out: LiveItem[]): void {
    this.refs = this.creatures.chases.bodies();
    this.refs.forEach((ref, id) => addItem(out, id, ref.group.keyOf(ref.rank, nowS).lengthM / lod.mpp));
  }

  keyOf(id: number, nowS: number, out: Float32Array): number {
    const ref = this.refs[id], meta = this.creatures.meta();
    if (!ref || !meta) { out.fill(0); return Infinity; }
    return Math.min(packMotion(out, ref.group.keyOf(ref.rank, nowS), meta.cell_m, nowS), nowS + 1 / CHANGE_HZ);
  }
}
