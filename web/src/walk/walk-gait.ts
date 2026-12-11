// The gait of a walking body: how long its stride is, and how a forager spends its leg on whole strides. The key a body plays
// (walk-types.ts `MotionKey`) carries its stride in metres, and the GPU turns the ground covered into frames of the walk
// (members.wgsl), so a stride that ends on a whole number of strides ends on a frame the walk starts from again: no pop.
import { GRAVITY } from '../layout';

/** A stride is `STRIDE_HEIGHTS` of the hip's height times the Froude number of the gait to the power `STRIDE_EXP`
 * (Alexander and Jayes 1983: stride = 2.3 h (v² / (g h))^0.3, from memory). */
const STRIDE_HEIGHTS = 2.3, STRIDE_EXP = 0.3;
/** A body never goes slower than this share of its walking speed: a slower walk is a stand with whole strides between. */
export const SLOW_WALK_SHARE = 0.4;
/** A grazer's step while it feeds (the leg's pace under its slow walk) is this share of a stride: it shuffles on a short step to the next
 * mouthful (a feeding station, not a walk). */
export const FEED_STEP_SHARE = 0.5;

/** The length of a stride, m, of a body whose hip stands `h` m high going at `v` m/s. */
export const strideM = (h: number, v: number): number => STRIDE_HEIGHTS * h * Math.pow((v * v) / (GRAVITY * h), STRIDE_EXP);

/** The slowest speed a body of walking speed `walkMs` goes at, m/s. */
export const slowWalkMs = (walkMs: number): number => SLOW_WALK_SHARE * walkMs;

/** The stride that takes a whole number of strides to cover `distM` m at `v` m/s for a hip `h` m high: the law's stride, a little stretched
 * or shortened so the way ends on a stride (at least one). */
export function wholeStrideM(distM: number, h: number, v: number): number {
  const law = strideM(h, v);
  return distM > 0 ? distM / Math.max(1, Math.round(distM / law)) : law;
}

/** How a forager spends a straight leg: the speed it goes at while it steps, m/s, the strides of the leg (whole) and the metres of one. */
export interface ForageGait { speed: number; strides: number; stride: number }

/** The gait of a forager over a leg of `legM` m taking `legS` s, its hip `h` m high, its walking speed `walkMs`: it goes at its slow walk
 * (or at the pace of the leg where that is faster) and takes the strides that cover the leg, whole (short feeding steps at its slow walk). */
export function forageGait(legM: number, legS: number, h: number, walkMs: number): ForageGait {
  const speed = Math.max(slowWalkMs(walkMs), legM / Math.max(legS, 1e-9)), feeds = legM / Math.max(legS, 1e-9) < slowWalkMs(walkMs);
  const strides = Math.max(1, Math.round(legM / (strideM(h, speed) * (feeds ? FEED_STEP_SHARE : 1))));
  return { speed, strides, stride: legM / strides };
}

/** What a forager does in the sub-stretch `s` of `subs` (each `subS` s) of its leg: the metres along the leg where it starts and ends, how
 * long it steps, and its gait's phase (strides) as it starts. Where the leg's pace is the gait's speed it steps all the time, else it
 * takes the whole strides that fall in the sub-stretch (the leg's strides spread evenly over its sub-stretches) at its slow walk and
 * stands the rest, so its mean speed over the leg is the leg's pace. */
export interface Step { fromM: number; toM: number; walkS: number; phase0: number }
export function stepOf(g: ForageGait, legM: number, legS: number, s: number, subs: number, subS: number): Step {
  if (legM / legS >= g.speed) return { fromM: (legM * s) / subs, toM: (legM * (s + 1)) / subs, walkS: subS, phase0: (g.strides * s) / subs };
  const before = Math.floor((s * g.strides) / subs), count = Math.floor(((s + 1) * g.strides) / subs) - before;
  return { fromM: before * g.stride, toM: (before + count) * g.stride, walkS: Math.min(subS, (count * g.stride) / g.speed), phase0: 0 };
}
