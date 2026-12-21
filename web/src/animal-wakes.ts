// Short-lived visible traces of observed animals. The pool holds no simulated state.
import type { MotionKey } from './walk/walk-types';

/** Stable codes shared with the live renderer. */
export const enum WakeKind { Drink = 1, Crossing = 2, Wading = 3, Grass = 4, Dust = 5, Leaves = 6, Snow = 7, Ground = 8 }
export interface AnimalWake { id: number; kind: WakeKind; x: number; y: number; dx: number; dy: number; born: number; strength: number; size: number }
/** A sampler must return null on unread or unsupported ground, never an invented surface. */
export interface WakePlace { kind: WakeKind; x: number; y: number; strength: number }
export type WakeSample = (id: number, x: number, y: number, key: MotionKey, moving: boolean, previousX: number, previousY: number, observedAt: number) => WakePlace | null;
type Box = readonly [number, number, number, number];
interface Seen { key: MotionKey; at: number; last: number }

/** Maximum metres per pixel to observe or draw foot interactions. */
export const WAKE_FAR_M = 2;
/** Maximum simultaneous visual events and tracked visible animals. */
export const WAKE_CAPACITY = 128, WAKE_BODIES = 512;
/** Events fade within this many real seconds; no history is carried through a pause. */
export const WAKE_LIFE_S = 5, WAKE_GAP_S = 2;
/** Bound both ground reads and emitted events per frame. */
const WAKE_READS_PER_FRAME = 32, WAKE_MIN_INTERVAL_S = 0.5, WAKE_MIN_DISTANCE_M = 0.08;
const insideWakeView = (x: number, y: number, box: Box): boolean => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
const wakePoint = (k: MotionKey, t: number): [number, number] => {
  const dt = Math.min(Math.max(t, k.t0), k.t1) - k.t0;
  return [k.p0[0] + k.v[0] * dt, k.p0[1] + k.v[1] * dt];
};

export class AnimalWakes {
  /** Stable live entries; born and the consumer's clock use the same real seconds. */
  readonly events: AnimalWake[] = [];
  revision = 0;
  private readonly free: AnimalWake[] = [];
  private readonly seen = new Map<number, Seen>();
  private box: Box = [0, 0, 0, 0];
  private now = -Infinity;
  private reads = 0;
  private nextId = 1;
  private readonly emitted = new Uint32Array(9);
  private enabled = false;

  constructor() {
    // A hidden page may not draw another frame until it reappears.
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
  }

  /** Start a visible frame, dropping expired and no-longer-visible effects. */
  begin(now: number, box: Box, enabled: boolean): void {
    if (!enabled || !Number.isFinite(now) || now < this.now || now - this.now > WAKE_GAP_S) {
      this.clear();
      if (!enabled || !Number.isFinite(now)) return;
    }
    this.enabled = true; this.now = now; this.box = box; this.reads = 0;
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i];
      if (now - e.born >= WAKE_LIFE_S || !insideWakeView(e.x, e.y, box)) {
        this.free.push(e); this.events.splice(i, 1); this.revision++;
      }
    }
  }

  /** Whether this body is on screen in the active frame. */
  accepts(key: MotionKey, now: number): boolean {
    if (!this.enabled || now !== this.now || key.alpha <= 0) return false;
    const [x, y] = wakePoint(key, now);
    return insideWakeView(x, y, this.box);
  }

  /** Observe the elapsed part of a real key; first observations and gaps cannot lay a trail. */
  observe(id: number, key: MotionKey, now: number, sample: WakeSample): void {
    if (!this.enabled || now !== this.now || key.alpha <= 0) return;
    const [x, y] = wakePoint(key, now);
    if (!insideWakeView(x, y, this.box)) { this.seen.delete(id); return; }
    const prev = this.seen.get(id);
    const next: Seen = { key, at: now, last: prev?.last ?? -Infinity };
    this.seen.delete(id); this.seen.set(id, next);
    if (this.seen.size > WAKE_BODIES) this.seen.delete(this.seen.keys().next().value!);
    if (!prev || now <= prev.at || now - prev.at > WAKE_GAP_S || now - prev.last < WAKE_MIN_INTERVAL_S) return;
    const from = Math.max(prev.at, prev.key.t0), to = Math.min(now, prev.key.t1);
    if (to <= from || prev.key.alpha <= 0) return;
    const [ax, ay] = wakePoint(prev.key, from), [bx, by] = wakePoint(prev.key, to);
    // Do not bridge an unseen discontinuity, replacement, or teleport.
    if (to < now && Math.hypot(x - bx, y - by) > 1e-3) return;
    const dx = bx - ax, dy = by - ay, distance = Math.hypot(dx, dy);
    const moving = distance >= WAKE_MIN_DISTANCE_M;
    if (!insideWakeView(bx, by, this.box) || this.reads >= WAKE_READS_PER_FRAME) return;
    this.reads++;
    const place = sample(id, bx, by, prev.key, moving, ax, ay, to);
    if (!place || !insideWakeView(place.x, place.y, this.box) || !Number.isFinite(place.strength) || place.strength <= 0) return;
    // A stationary animal can leave a trace only when an actual drinking bout is reported.
    if (!moving && place.kind !== WakeKind.Drink) return;
    next.last = now;
    if (this.events.length === WAKE_CAPACITY) this.free.push(this.events.shift()!);
    const event = this.free.pop() ?? { id: 0, kind: WakeKind.Grass, x: 0, y: 0, dx: 0, dy: 0, born: 0, strength: 0, size: 0 };
    event.id = this.nextId++ >>> 0; event.kind = place.kind; event.x = place.x; event.y = place.y;
    event.dx = moving ? dx / distance : Math.cos(prev.key.heading); event.dy = moving ? dy / distance : Math.sin(prev.key.heading);
    event.born = to; event.strength = Math.min(place.strength, 1); event.size = prev.key.lengthM;
    this.events.push(event); this.emitted[event.kind]++; this.revision++;
  }

  /** A read-only diagnostic snapshot, created only when explicitly requested. */
  debug(now: number): { active: number; revision: number; emitted: number[]; events: (AnimalWake & { age: number })[] } {
    return { active: this.events.length, revision: this.revision, emitted: Array.from(this.emitted),
      events: this.events.map(event => ({ ...event, age: Math.max(0, now - event.born) })) };
  }

  /** A new world must not inherit even diagnostic counts or event identifiers. */
  reset(): void { this.clear(); this.emitted.fill(0); this.nextId = 1; }

  /** Forget observations and effects on hidden, layer, world or clock changes. */
  clear(): void {
    if (this.events.length) { this.free.push(...this.events); this.events.length = 0; this.revision++; }
    this.seen.clear(); this.enabled = false; this.now = -Infinity; this.reads = 0;
  }
}
