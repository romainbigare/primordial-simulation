// The motion keys of the bodies in view, laid in a float texture the GPU plays (web/shaders/members.wgsl): `KEY_TEXELS` texels a
// key (walk-types.ts), `KEYS_ACROSS` keys to a row of the texture. `packKey` is the only writer of a key's texels; a key's rows
// are sent to the card only when its numbers change.
import type { Gpu, Texture } from '../gpu';
import { MotionKey, Pose } from './walk-types';
import { headDownFrames } from '../animal-form';
import { ANIMAL_CODE, GRAZE_CYCLES, GRAZE_HELD, GRAZE_UNITS, KEYS_ACROSS, KEYS_EPOCH_S, KEY_TEXELS, SWAY_GRAZE_CYCLES, SWAY_GRAZE_DIP, SWAY_LIE_CYCLES, SWAY_LIE_DIP, SWAY_STAND_CYCLES, SWAY_STAND_DIP } from '../layout';

/** The rows of the key texture (each `KEYS_ACROSS` keys of `KEY_TEXELS` texels: shader-consts.ts; `packKey` is the only writer of a key's
 * texels, members.wgsl the only reader), and the most keys it holds. */
const KEYS_HIGH = 512, KEYS_HELD_MOST = KEYS_ACROSS * KEYS_HIGH;
const WIDTH = KEYS_ACROSS * KEY_TEXELS, KEY_FLOATS = 4 * KEY_TEXELS;
/** The real times of keys are told to the GPU from an epoch, s, that moves on by `KEYS_EPOCH_S`: a 32-bit float then holds a time to
 * a tenth of a millisecond. */
const EPOCH_S = KEYS_EPOCH_S;

/** The epoch the times of keys at real time `t` are told from, s. */
const epochOf = (t: number): number => Math.floor(t / EPOCH_S) * EPOCH_S;

/** How fast the head end of a body that stays in its place sways at most, in its lengths a second (members.wgsl `sway_dip`: a dip of the
 * shares `SWAY_*_DIP` of its length, `SWAY_*_CYCLES` cycles in an epoch); none for a pose that walks or whose frames play (`grazing`). */
const swayRate = (pose: Pose, grazing: boolean): number => {
  const [dip, cycles] = pose === Pose.HeadDown && !grazing ? [SWAY_GRAZE_DIP, SWAY_GRAZE_CYCLES] : pose === Pose.Stand ? [SWAY_STAND_DIP, SWAY_STAND_CYCLES] : pose === Pose.Lie ? [SWAY_LIE_DIP, SWAY_LIE_CYCLES] : [0, 0];
  return (dip * 2 * Math.PI * cycles) / EPOCH_S;
};

/** The real time, s, the head of a grazing body (a key of a head down, its draw `phase0` told where its gait's phase would be) next changes frame after `t`:
 * the next end of a hold of its round (lib/herd_poses.wgsl `graze_level`) from the epoch `epoch`, s. */
export function nextGrazeS(phase0: number, t: number, epoch: number): number {
  const round = (GRAZE_CYCLES * (t - epoch)) / KEYS_EPOCH_S + phase0, at = (round - Math.floor(round)) * GRAZE_UNITS;
  let end = 0;
  for (const held of GRAZE_HELD) { end += held; if (end > at) break; }
  return t + ((end - at) * KEYS_EPOCH_S) / (GRAZE_CYCLES * GRAZE_UNITS);
}

/** Write key `k` into `out` at float `at`, its times from `epoch`. The only writer of a key's numbers. */
export function packKey(out: Float32Array, at: number, k: MotionKey, epoch: number): void {
  out[at] = k.p0[0]; out[at + 1] = k.p0[1]; out[at + 2] = k.v[0]; out[at + 3] = k.v[1];
  out[at + 4] = k.t0 - epoch; out[at + 5] = k.t1 - epoch; out[at + 6] = k.heading; out[at + 7] = k.phase0;
  out[at + 8] = k.stride; out[at + 9] = k.lengthM; out[at + 10] = k.alpha; out[at + 11] = k.animal * ANIMAL_CODE + k.pose;
}

/** What a body's keys are asked of: a group (walk-group.ts). */
interface Keyed { keyOf(rank: number, t: number): MotionKey; changing(rank: number, t: number): boolean }
/** A body: what asks its key, and its rank. */
export interface BodyRef { group: Keyed; rank: number }

/** The key texture and the keys it holds: a row a body, its key told again when its stretch is over or its looks change. */
export class KeyBook {
  readonly texture: Texture;
  private data = new Float32Array(WIDTH * KEYS_HIGH * 4);
  private scratch = new Float32Array(KEY_FLOATS);
  private rows: { ref: BodyRef; key: MotionKey | null }[] = [];
  private dirty: number[] = [];
  private epoch = NaN;
  private layout = '';
  /** What the bodies shown at the last update are doing: the fastest speed, m/s, the length of the longest body that is stepping, m, the
   * real time the soonest key ends or begins, s (Infinity: none), and whether the look of some body changes by the clock (a fade, a growth).
   * `swayMs` is the fastest a head end sways, m/s, and `swayingM` the length of the longest body that sways in its place, m, and `grazingM` that of the longest body whose frames of grazing play, `nextGrazeS` the soonest one changes frame. */
  fastestMs = 0;
  steppingM = 0;
  swayMs = 0;
  swayingM = 0;
  grazingM = 0;
  /** The real time, s, the soonest head of a body that grazes with frames changes frame (Infinity: none). */
  nextGrazeS = Infinity;
  /** The animals of the bodies shown at the last update: for each, the length of its longest body, m, and whether one of its bodies runs (the animals' sprites are loaded by it, animal-store.ts). */
  readonly seen = new Map<number, { lengthM: number; run: boolean }>();
  nextS = Infinity;
  changing = false;

  constructor(private gpu: Gpu) {
    this.texture = gpu.texture('keys', WIDTH, KEYS_HIGH, 'rgba32float');
    gpu.write(this.texture, this.data);
  }

  /** The epoch the times in the texture are from, s. */
  get epochS(): number { return this.epoch; }

  /** Set the bodies of the rows (`bodies`, named by `layout`: a new name is a new layout, every key told again) and tell each
   * key the time `t`; the changed rows are sent to the card. Answers the rows held. */
  update(bodies: BodyRef[], layout: string, t: number): number {
    const epoch = epochOf(t), fresh = layout !== this.layout, moved = epoch !== this.epoch;
    if (fresh) this.rows = bodies.slice(0, KEYS_HELD_MOST).map(ref => ({ ref, key: null }));
    this.layout = layout;
    this.epoch = epoch;
    this.fastestMs = this.steppingM = this.swayMs = this.swayingM = this.grazingM = 0;
    this.nextGrazeS = Infinity;
    this.seen.clear();
    this.nextS = Infinity;
    this.changing = false;
    this.rows.forEach((r, i) => {
      const changes = r.ref.group.changing(r.ref.rank, t), stale = !r.key || t > r.key.t1 || t < r.key.t0 || changes;
      if (stale) r.key = r.ref.group.keyOf(r.ref.rank, t);
      if (stale || moved || fresh) this.set(i, r.key!);
      this.show(r.key!, t, changes);
    });
    this.flush();
    return this.rows.length;
  }

  /** Take key `k` of a body shown at `t` (its look changing by the clock if `changes`) into what the bodies are doing. */
  private show(k: MotionKey, t: number, changes: boolean): void {
    if (k.alpha <= 0) return;
    const was = this.seen.get(k.animal);
    this.seen.set(k.animal, { lengthM: Math.max(k.lengthM, was?.lengthM ?? 0), run: !!was?.run || k.pose === Pose.Run });
    const speed = Math.hypot(k.v[0], k.v[1]);
    this.fastestMs = Math.max(this.fastestMs, speed);
    if (speed > 0 && t < k.t1) this.steppingM = Math.max(this.steppingM, k.lengthM);
    const grazing = k.pose === Pose.HeadDown && headDownFrames(k.animal) > 1, sway = swayRate(k.pose, grazing);
    if (sway > 0) { this.swayMs = Math.max(this.swayMs, sway * k.lengthM); this.swayingM = Math.max(this.swayingM, k.lengthM); }
    if (grazing) { this.grazingM = Math.max(this.grazingM, k.lengthM); this.nextGrazeS = Math.min(this.nextGrazeS, nextGrazeS(k.phase0, t, this.epoch)); }
    this.nextS = Math.min(this.nextS, t < k.t0 ? k.t0 : k.t1);
    this.changing ||= changes;
  }

  /** Tell row `i` its key; it is sent only if its numbers are not those the card holds. */
  private set(i: number, key: MotionKey): void {
    packKey(this.scratch, 0, key, this.epoch);
    const at = this.at(i);
    for (let k = 0; k < KEY_FLOATS; k++) {
      if (this.data[at + k] !== this.scratch[k]) { this.data.set(this.scratch, at); this.dirty.push(i); return; }
    }
  }

  /** The float a key's first texel starts at. */
  private at(i: number): number { return (Math.floor(i / KEYS_ACROSS) * WIDTH + (i % KEYS_ACROSS) * KEY_TEXELS) * 4; }

  /** Send the changed rows to the card, the keys that follow each other in a row of the texture in one box. */
  private flush(): void {
    this.dirty.sort((a, b) => a - b);
    for (let n = 0; n < this.dirty.length;) {
      const first = this.dirty[n], row = Math.floor(first / KEYS_ACROSS);
      let last = first;
      while (n + 1 < this.dirty.length && this.dirty[n + 1] - last <= 1 && Math.floor(this.dirty[n + 1] / KEYS_ACROSS) === row) last = this.dirty[++n];
      n++;
      this.gpu.writeBox(this.texture, this.data, [(first % KEYS_ACROSS) * KEY_TEXELS, row, (last - first + 1) * KEY_TEXELS, 1]);
    }
    this.dirty = [];
  }
}
