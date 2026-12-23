// Footfall observed on the page: only the elapsed part of a drawn body's real motion key.
import type { MotionKey } from './walk/walk-types';
import { bodyWidthM } from './walk/walk-nav-law';

/** Length of one recorded leg and bin used to collect repeated visits, m. */
const LEG_M = 4;
/** Size of a spatial bucket used to find legs near a plate, m. */
const BUCKET_M = 256;
/** A leg needs this many distinct body movements before it wears the ground. */
const VISITS_TO_SHOW = 2;
/** Bound the page's observed history and the bodies whose last key it remembers. */
const LEGS_MOST = 8192, BODIES_MOST = 8192, VISITS_MOST = 720;
/** Ignore a time gap longer than this: the body may have left the view, s. */
const GAP_S = 30;

export interface Footfall { a: [number, number]; b: [number, number]; width: number; visits: number }
interface Seen { key: MotionKey; at: number; bin: string | null; leg: Footfall | null; direction: [number, number] }

export class TrailHistory {
  private seen = new Map<number, Seen>();
  private legs = new Map<string, Footfall>();
  private latest = -Infinity;
  private buckets = new Map<string, Set<string>>();

  /** Observe a body's actual key at now, adding only the elapsed portion of its preceding key. */
  observe(id: number, key: MotionKey, now: number): Footfall[] {
    if (now < this.latest) this.clear();
    this.latest = now;
    const previous = this.seen.get(id);
    const current: Seen = previous ? { ...previous, key, at: now } : { key, at: now, bin: null, leg: null, direction: [0, 0] };
    this.seen.delete(id); this.seen.set(id, current);
    if (this.seen.size > BODIES_MOST) this.seen.delete(this.seen.keys().next().value!);
    if (!previous || now <= previous.at) return [];
    if (now - previous.at > GAP_S) { current.bin = null; return []; }
    const prev = previous.key, from = Math.max(previous.at, prev.t0), to = Math.min(now, prev.t1);
    if (to <= from || prev.alpha <= 0 || Math.hypot(...prev.v) === 0) { current.bin = null; return []; }
    const point = (t: number): [number, number] => [prev.p0[0] + prev.v[0] * (t - prev.t0), prev.p0[1] + prev.v[1] * (t - prev.t0)];
    const start = point(from), end = point(to), vx = end[0] - start[0], vy = end[1] - start[1];
    const length = Math.hypot(vx, vy), direction: [number, number] = [vx / length, vy / length];
    const crossings = [0, 1];
    for (const [origin, delta] of [[start[0], vx], [start[1], vy]]) {
      if (delta === 0) continue;
      const low = Math.min(origin, origin + delta), high = Math.max(origin, origin + delta);
      for (let grid = (Math.floor(low / LEG_M) + 1) * LEG_M; grid < high; grid += LEG_M) crossings.push((grid - origin) / delta);
    }
    crossings.sort((a, b) => a - b);
    const changed: Footfall[] = [], width = bodyWidthM({ lengthM: prev.lengthM });
    for (let i = 1; i < crossings.length; i++) {
      const f = crossings[i - 1], g = crossings[i];
      if (g - f < 1e-12) continue;
      const a: [number, number] = [start[0] + f * vx, start[1] + f * vy];
      const b: [number, number] = [start[0] + g * vx, start[1] + g * vy];
      const x = Math.floor((a[0] + b[0]) / (2 * LEG_M)), y = Math.floor((a[1] + b[1]) / (2 * LEG_M));
      const angle = Math.atan2(vy, vx), orientation = ((Math.round(angle * 4 / Math.PI) % 4) + 4) % 4;
      const bin = `${x}:${y}:${orientation}`;
      if (current.bin !== bin || current.direction[0] * direction[0] + current.direction[1] * direction[1] < 0) {
        current.bin = bin; current.leg = null;
      }
      current.direction = direction;
      const leg = this.legs.get(bin);
      if (leg) {
        const dx = leg.b[0] - leg.a[0], dy = leg.b[1] - leg.a[1], len = Math.hypot(dx, dy);
        const distance = Math.abs(dx * (a[1] - leg.a[1]) - dy * (a[0] - leg.a[0])) / Math.max(len, 1e-9);
        if (Math.abs(dx * direction[0] + dy * direction[1]) < 0.95 * len || distance > (leg.width + width) / 2) continue;
        if (current.leg === leg) {
          // Extend only along the actually observed first traversal, even across many keys.
          if (leg.visits === 1) leg.b = b;
          continue;
        }
        current.leg = leg;
        if (leg.visits >= VISITS_MOST) continue;
        leg.visits++; leg.width = Math.max(leg.width, width);
        if (leg.visits >= VISITS_TO_SHOW) changed.push(leg);
      } else {
        const added: Footfall = { a, b, width, visits: 1 };
        this.legs.set(bin, added); current.leg = added;
        const bucket = this.bucket(added);
        if (!this.buckets.has(bucket)) this.buckets.set(bucket, new Set());
        this.buckets.get(bucket)!.add(bin);
      }
      if (this.legs.size > LEGS_MOST) {
        const oldest = this.legs.keys().next().value!;
        const evicted = this.legs.get(oldest)!; this.remove(oldest);
        // (A leg let go is a leg no one treads: it is told as such.)
        if (evicted.visits >= VISITS_TO_SHOW) { evicted.visits = 0; changed.push(evicted); }
      }
    }
    // A later key can cover the elapsed part after the preceding key, if they join in time and place.
    if (now > prev.t1 + 1e-6 && key.t0 <= prev.t1 + 1e-6 && key.t1 > prev.t1) {
      const dt = prev.t1 - key.t0;
      const next: [number, number] = [key.p0[0] + key.v[0] * dt, key.p0[1] + key.v[1] * dt];
      if (Math.hypot(end[0] - next[0], end[1] - next[1]) <= 1e-4) {
        current.at = prev.t1;
        changed.push(...this.observe(id, key, now));
      } else current.bin = null;
    } else if (key.t0 > prev.t1 + 1e-6 || now > prev.t1 + 1e-6) current.bin = null;
    return changed;
  }

  private bucket(l: Footfall): string { return `${Math.floor((l.a[0] + l.b[0]) / (2 * BUCKET_M))}:${Math.floor((l.a[1] + l.b[1]) / (2 * BUCKET_M))}`; }
  private remove(key: string): void {
    const leg = this.legs.get(key); if (!leg) return;
    const bucket = this.bucket(leg), list = this.buckets.get(bucket);
    list?.delete(key); if (!list?.size) this.buckets.delete(bucket);
    this.legs.delete(key);
  }
  /** Visible legs near a plate, with an extra bucket for segment widths and boundary crossings. */
  near(box: [number, number, number, number]): Footfall[] {
    const out: Footfall[] = [];
    const x0 = Math.floor(box[0] / BUCKET_M) - 1, x1 = Math.floor(box[2] / BUCKET_M) + 1;
    const y0 = Math.floor(box[1] / BUCKET_M) - 1, y1 = Math.floor(box[3] / BUCKET_M) + 1;
    const add = (keys: Set<string> | undefined): void => {
      for (const key of keys ?? []) { const leg = this.legs.get(key)!; if (leg.visits >= VISITS_TO_SHOW) out.push(leg); }
    };
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > this.buckets.size * 2) {
      for (const [key, keys] of this.buckets) {
        const [x, y] = key.split(':').map(Number);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) add(keys);
      }
    } else for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) add(this.buckets.get(`${x}:${y}`));
    return out;
  }
  /** Forget the legs that touch `box` (none: all of them) and the outstanding keys, so no old key writes back over an edit. The visible legs forgotten, in map metres. */
  clear(box?: [number, number, number, number]): Footfall[] {
    this.seen.clear(); this.latest = -Infinity;
    const gone: Footfall[] = [];
    for (const [k, l] of this.legs) {
      if (box && (Math.max(l.a[0], l.b[0]) < box[0] || Math.min(l.a[0], l.b[0]) > box[2] || Math.max(l.a[1], l.b[1]) < box[1] || Math.min(l.a[1], l.b[1]) > box[3])) continue;
      if (l.visits >= VISITS_TO_SHOW) gone.push(l);
      this.remove(k);
    }
    return gone;
  }
}
