// The one key of every body of the live map: 20 floats (`KEY_TEXELS` texels of four) in a row of the live row table (live-rows.ts),
// played by the GPU (shaders/members.wgsl `key_at`). `packMotion` writes the key of a living body from a motion key (walk-types.ts),
// `packDead` that of a body an edit killed; they are the only writers of a key's floats.
//
//   0-3    square x, y of the map and metres x, y from its corner (a place is a square and the metres into it, so it keeps its
//          fine detail however far from the map's corner: a 32-bit float holds 2000 m to a tenth of a millimetre)
//   4-7    velocity x, y (m/s), start t0 and end t1 (wrapped real seconds, live-time.ts)
//   8-11   heading (radians, 0 east, π/2 south), the body's own draw (a walking body: its gait's phase at t0, strides), the metres of a
//          stride (a dead body: the rate it turns at, radians a second), its length (m)
//   12-15  how much of it shows, its code (`animal * ANIMAL_CODE + cause * CAUSE_CODE + pose`), how far its decay has gone (0..1), and
//          the time it appeared (wrapped real seconds; a dead body)
//   16-19  its flight: the height of its foot over the ground at t0 (m), the speed it rises at then (m/s), the rate its picture rolls at about its middle
//          (radians a second), and its look (0: an animal; else a tree, its leaf colour in the number, `leafPacked`). It rises and falls under
//          `GRAVITY` from t0 until t1 and lies from t1 on, so the key of a body that lies has none of it.
import { ANIMAL_CODE, CAUSE_CODE, GRAVITY, LEAF_GAMMA, LEAF_STEPS, GRAZE_CYCLES, GRAZE_HELD, GRAZE_UNITS, KEY_TEXELS, REAL_WRAP_S, SWAY_GRAZE_CYCLES, SWAY_GRAZE_DIP, SWAY_LIE_CYCLES, SWAY_LIE_DIP, SWAY_STAND_CYCLES, SWAY_STAND_DIP } from './layout';
import { clipKey, liveDiff, liveS } from './live-time';
import { MotionKey, Pose } from './walk/walk-types';

/** The floats of a key. */
export const KEY_FLOATS = 4 * KEY_TEXELS;

/** The places of a key's floats the layer reads for what the live layer does (`KeyLooks`). */
const AT = { speedX: 4, speedY: 5, t1: 7, draw: 9, lengthM: 11, alpha: 12, code: 13, since: 15, z0: 16, vz: 17, look: 19 } as const;

/** How a body that is dead lies and goes: where it lies at `t0` (m from the map's corner), the velocity it drifts at (m/s), the real time
 * its stretch of a drift runs from and to (s), the way it lies at `t0` (radians clockwise from north) and the rate it turns at, its
 * animal and length, how it died (`CAUSE_*`), how far its decay has gone, the real time it appeared (s) and its draw (0..1); its flight (`z0`, `vz`, `roll`) and its look
 * (`leaf`: none for an animal, else a tree whose leaves are this colour, linear). A flight ends at `t1` with the body on the ground (`z0 + vz s - GRAVITY s^2 / 2` is 0 there). */
export interface DeadKey { p0: [number, number]; v: [number, number]; t0: number; t1: number; angle: number; turn: number; animal: number; lengthM: number; cause: number; decay: number; bornS: number; draw: number; z0: number; vz: number; roll: number; leaf: [number, number, number] | null }

/** The look number of a tree whose leaves are `rgb` (linear): 1 and each channel encoded with `LEAF_GAMMA` in `LEAF_STEPS` steps (lib/body_tree.wgsl `leaf_of`). */
export function leafPacked(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(c => Math.round(LEAF_STEPS * Math.pow(Math.min(Math.max(c, 0), 1), 1 / LEAF_GAMMA)));
  return 1 + r + (LEAF_STEPS + 1) * (g + (LEAF_STEPS + 1) * b);
}

/** The speed a body leaves the ground at (m/s) so that it comes down `seconds` later, from the height `z0` (m): the flight's `vz`. */
export function riseOf(z0: number, seconds: number): number { return (GRAVITY * seconds) / 2 - z0 / seconds; }

/** The square and the metres into it of the place `m` (m from the map's corner), written at `at` of `out`. */
function putPlace(out: Float32Array, at: number, x: number, y: number, cellM: number): void {
  const sx = Math.floor(x / cellM), sy = Math.floor(y / cellM);
  out[at] = sx; out[at + 1] = sy; out[at + 2] = x - sx * cellM; out[at + 3] = y - sy * cellM;
}

/** Write the key of the living body `k` (a square is `cellM` m across), made at the real time `nowS`, into `out`; answers the real time it is to be made again by. A key that moves does not begin more than half a wrap
 * (2048 s) before the start the clip leaves it: a leg of the walk lasts minutes. */
export function packMotion(out: Float32Array, k: MotionKey, cellM: number, nowS: number): number {
  const c = clipKey(k.t0, k.t1, nowS), moved = liveDiff(c.t0, liveS(k.t0 * 1000)), cycle = k.pose === Pose.Walk || k.pose === Pose.Run;
  putPlace(out, 0, k.p0[0] + k.v[0] * moved, k.p0[1] + k.v[1] * moved, cellM);
  out[4] = k.v[0]; out[5] = k.v[1]; out[6] = c.t0; out[7] = c.t1;
  out[8] = k.heading; out[9] = cycle ? k.phase0 + (Math.hypot(k.v[0], k.v[1]) * moved) / Math.max(k.stride, 1e-6) : k.phase0; out[10] = k.stride; out[11] = k.lengthM;
  out[12] = k.alpha; out[13] = k.animal * ANIMAL_CODE + k.pose; out[14] = 0; out[15] = 0;
  out[16] = out[17] = out[18] = out[19] = 0;
  return c.dueS;
}

/** Write the key of the dead body `d` (a square is `cellM` m across), made at the real time `nowS`, into `out`; answers the real time it is to be made again by. */
export function packDead(out: Float32Array, d: DeadKey, cellM: number, nowS: number): number {
  const c = clipKey(d.t0, d.t1, nowS), moved = liveDiff(c.t0, liveS(d.t0 * 1000));
  putPlace(out, 0, d.p0[0] + d.v[0] * moved, d.p0[1] + d.v[1] * moved, cellM);
  out[4] = d.v[0]; out[5] = d.v[1]; out[6] = c.t0; out[7] = c.t1;
  // (The shader's heading is a vector east and south; a body lies by its angle clockwise from north.)
  out[8] = d.angle + d.turn * moved - Math.PI / 2; out[9] = d.draw; out[10] = d.turn; out[11] = d.lengthM;
  out[12] = 1; out[13] = d.animal * ANIMAL_CODE + d.cause * CAUSE_CODE + Pose.Dead; out[14] = d.decay; out[15] = liveS(Math.max(d.bornS, nowS - REAL_WRAP_S / 4) * 1000);
  out[16] = d.z0; out[17] = d.vz; out[18] = d.roll; out[19] = d.leaf ? leafPacked(d.leaf) : 0;
  return c.dueS;
}

/** What a told key shows of its body: the animal (or the tree's sprite), how it died, the pose, the length (m), the speed (m/s) and how much of it shows; whether it is a
 * tree and whether it is in the air until the key's end (`t1`: real s, wrapped). */
export interface KeyLooks { animal: number; cause: number; pose: Pose; lengthM: number; speed: number; alpha: number; draw: number; since: number; tree: boolean; flies: boolean; t1: number }

/** The looks of the key in `row`, into `out`. */
export function keyLooks(row: Float32Array, out: KeyLooks): KeyLooks {
  const code = Math.round(row[AT.code]), pose = (code % CAUSE_CODE) as Pose;
  out.animal = Math.floor(code / ANIMAL_CODE); out.cause = Math.floor((code % ANIMAL_CODE) / CAUSE_CODE); out.since = row[AT.since]; out.pose = pose; out.lengthM = row[AT.lengthM]; out.alpha = row[AT.alpha]; out.draw = row[AT.draw];
  out.speed = Math.hypot(row[AT.speedX], row[AT.speedY], row[AT.vz]);
  out.tree = row[AT.look] > 0; out.flies = row[AT.z0] > 0 || row[AT.vz] > 0; out.t1 = row[AT.t1];
  return out;
}

/** Whether the key in `row` holds a body that lies dead and shows: the lying bodies' program draws it (lying.wgsl). A tree's is not one. */
export function keyLies(row: Float32Array): boolean {
  return row[AT.alpha] > 0 && row[AT.look] <= 0 && Math.floor((Math.round(row[AT.code]) % ANIMAL_CODE) / CAUSE_CODE) > 0;
}

/** The fastest a head end sways, in its lengths a second, for a body in `pose` (members.wgsl `sway_dip`); `grazing`: its head-down frames play, so it
 * does not sway. None for a pose that walks. */
export function swayRate(pose: Pose, grazing: boolean): number {
  const [dip, cycles] = pose === Pose.HeadDown && !grazing ? [SWAY_GRAZE_DIP, SWAY_GRAZE_CYCLES] : pose === Pose.Stand ? [SWAY_STAND_DIP, SWAY_STAND_CYCLES] : pose === Pose.Lie ? [SWAY_LIE_DIP, SWAY_LIE_CYCLES] : [0, 0];
  return (dip * 2 * Math.PI * cycles) / REAL_WRAP_S;
}

/** The real time, s, the head of a grazing body (its draw `draw` where its gait's phase would be) next changes frame after `t`: the next end of a
 * hold of its round (lib/herd_poses.wgsl `graze_level`). */
export function nextGrazeS(draw: number, t: number): number {
  const round = (GRAZE_CYCLES * (liveS(t * 1000))) / REAL_WRAP_S + draw, at = (round - Math.floor(round)) * GRAZE_UNITS;
  let end = 0;
  for (const held of GRAZE_HELD) { end += held; if (end > at) break; }
  return t + ((end - at) * REAL_WRAP_S) / (GRAZE_CYCLES * GRAZE_UNITS);
}
