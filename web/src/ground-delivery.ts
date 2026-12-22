// Follow one request through the worker, upload and the first screen that uses its plate.
// Slots and requests are identities. An old plate cannot acknowledge a replacement tile at the same place.
import { spend } from './cost';
import { keyOf, type PlateAt } from './ground-types';
import type { Slot } from './plate-store';

interface Delivery { start: number }

export class GroundDelivery {
  private pending = new Map<number, Delivery>();
  private builtFrom = new WeakMap<Slot, [number, Delivery][]>();

  get reporting(): boolean { return this.pending.size > 0; }
  since(key: number): number | undefined { return this.pending.get(key)?.start; }

  want(tiles: PlateAt[], made: (p: PlateAt) => boolean, keep: (key: number) => boolean): void {
    const wanted = new Set<number>();
    for (const p of tiles) {
      const key = keyOf(p.depth, p.x, p.y);
      wanted.add(key);
      if (!made(p) && !this.pending.has(key)) {
        this.pending.set(key, { start: performance.now() });
        spend('ground request', 1);
      }
    }
    for (const key of this.pending.keys()) if (!wanted.has(key) && !keep(key)) this.pending.delete(key);
  }

  uploaded(key: number): void {
    const start = this.since(key);
    if (start !== undefined) spend('ground request upload ms', performance.now() - start);
    spend('ground upload', 1);
  }

  evicted(key: number): void {
    if (this.pending.has(key)) spend('ground unused eviction', 1);
    this.pending.delete(key);
  }

  /** No charge on context loss. No old plate can report against a later request. */
  clear(): void { this.pending.clear(); }

  builtPlate(slot: Slot, tiles: PlateAt[]): void {
    const inputs: [number, Delivery][] = [];
    for (const t of tiles) {
      const key = keyOf(t.depth, t.x, t.y), request = this.pending.get(key);
      if (request) inputs.push([key, request]);
    }
    if (inputs.length) this.builtFrom.set(slot, inputs);
  }

  displayed(slot: Slot): void {
    const inputs = this.builtFrom.get(slot);
    if (!inputs) return;
    this.builtFrom.delete(slot);
    for (const [key, request] of inputs) {
      if (this.pending.get(key) !== request) continue;
      spend('ground first visible', 1);
      spend('ground request visible ms', performance.now() - request.start);
      this.pending.delete(key);
    }
  }
}
