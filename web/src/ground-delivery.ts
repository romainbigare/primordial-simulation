// Follow one request through the worker, upload and the first screen that uses its plate.
// Slots and requests are identities. An old plate cannot acknowledge a replacement tile at the same place.
import { spend } from './cost';
import { keyOf, type PlateAt } from './ground-types';
import type { Slot } from './plate-store';

/** Weight of the latest completed prediction in the share worth prefetching. */
const PREDICTION_WEIGHT = 0.125;
/** Maximum adjacent-depth tiles requested ahead of visible demand. */
const PREDICTION_LIMIT = 4;
/** One terrain dispatch in this many can serve an eligible waiting version blocker. */
const URGENT_DISPATCH_INTERVAL = 6;
interface Delivery { start: number; predicted: boolean }

/** Keep the arrival order of admitted, unfinished version blockers. */
export class GroundDispatch {
  private urgent = new Set<number>();
  private sent = 0;

  want(tiles: PlateAt[], urgent: ReadonlySet<number>, unavailable: (p: PlateAt) => boolean): void {
    if (!urgent.size) { this.urgent.clear(); return; }
    const waiting = new Set<number>();
    for (const tile of tiles) {
      const key = keyOf(tile.depth, tile.x, tile.y);
      if (urgent.has(key) && !unavailable(tile)) waiting.add(key);
    }
    for (const key of this.urgent) if (!waiting.has(key)) this.urgent.delete(key);
    for (const key of waiting) this.urgent.add(key);
  }

  choose(queue: PlateAt[], eligible: (p: PlateAt) => boolean, rootDepth: number): number {
    const first = queue.findIndex(eligible);
    if (first < 0 || !this.urgent.size || (this.sent + 1) % URGENT_DISPATCH_INTERVAL !== 0) return first;
    const root = queue.findIndex(p => p.depth <= rootDepth && eligible(p));
    if (root >= 0) return root;
    for (const key of this.urgent) {
      const index = queue.findIndex(p => keyOf(p.depth, p.x, p.y) === key && eligible(p));
      if (index >= 0) return index;
    }
    return first;
  }

  dispatched(tile: PlateAt): void {
    this.sent = (this.sent + 1) % URGENT_DISPATCH_INTERVAL;
    this.urgent.delete(keyOf(tile.depth, tile.x, tile.y));
  }
}

export class GroundDelivery {
  private pending = new Map<number, Delivery>();
  private builtFrom = new WeakMap<Slot, [number, Delivery][]>();
  private predictions = new Set<number>();
  private reuse = 1;

  /** Budget only the extra adjacent-depth requests. Keep one probe even after a run of misses. */
  predict(extra: PlateAt[]): PlateAt[] {
    const take = extra.slice(0, Math.max(1, Math.ceil(this.reuse * Math.min(PREDICTION_LIMIT, extra.length))));
    this.predictions = new Set(take.map(p => keyOf(p.depth, p.x, p.y)));
    return take;
  }

  get reporting(): boolean { return this.pending.size > 0; }
  since(key: number): number | undefined { return this.pending.get(key)?.start; }

  want(tiles: PlateAt[], made: (p: PlateAt) => boolean, keep: (key: number) => boolean): void {
    const wanted = new Set<number>();
    for (const p of tiles) {
      const key = keyOf(p.depth, p.x, p.y);
      wanted.add(key);
      if (!made(p) && !this.pending.has(key)) {
        this.pending.set(key, { start: performance.now(), predicted: this.predictions.has(key) });
        spend('ground request', 1);
      }
    }
    // A cancelled request that never ran cost no worker time. It does not count as a miss.
    for (const key of this.pending.keys()) if (!wanted.has(key) && !keep(key)) this.pending.delete(key);
  }

  uploaded(key: number): void {
    const start = this.since(key);
    if (start !== undefined) spend('ground request upload ms', performance.now() - start);
    spend('ground upload', 1);
  }

  private finish(key: number, used: boolean): void {
    if (this.pending.get(key)?.predicted) {
      this.reuse += PREDICTION_WEIGHT * (Number(used) - this.reuse);
      spend(used ? 'ground prediction used' : 'ground prediction missed', 1);
    }
    this.pending.delete(key);
  }

  evicted(key: number): void {
    if (this.pending.has(key)) spend('ground unused eviction', 1);
    this.finish(key, false);
  }

  /** No charge on context loss. No old plate can report against a later request. */
  clear(): void { this.pending.clear(); this.predictions.clear(); }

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
      this.finish(key, true);
    }
  }
}
