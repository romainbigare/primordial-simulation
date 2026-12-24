// The one level-of-detail table of the live layer: for the pixels a metre takes (and whether the page is a phone's), what the layers show.
// The numbers that said it in each layer stand here, so the zoom at which a body shows, its legs step or its head sways is read in one place.
import { MOST_PX_PER_M } from './map-camera';

/** Animals are drawn where a pixel of the screen takes no more than this many metres: farther, none shows (a herd's patch is under a thousandth of the ground). */
const SHOWN_FAR_M = 40;
/** A body is drawn where it is this many pixels long at least; under that it is not drawn. */
export const SINGLE_FROM_PX = 0.6;
/** A kind of animal has bodies on the map only where an adult is this many css px long at the closest zoom, at least. */
export const SEEN_FROM_CSS_PX = 15;
/** Whether a body `lengthM` m long can be seen on the map at all: at the closest zoom (map-camera.ts) it is `SEEN_FROM_CSS_PX` long at least. */
export const seenAtClosest = (lengthM: number): boolean => lengthM * MOST_PX_PER_M >= SEEN_FROM_CSS_PX;
/** While a body that steps is this many pixels long at least, its legs show. */
const GAIT_FROM_PX = 12;
/** A head end that sways, or the head that lifts through the frames of a grazing round, moves a pixel or more only where its body is this many pixels long at
 * least: under it nothing moves for it (members.wgsl `sway_dip`, lib/herd_poses.wgsl `graze_level`). */
const SWAY_FROM_PX = 8;
/** The squares in view above which no path inside the squares shows (animal-view.ts). */
export const PATH_SQUARES_MOST = 16;
/** The bodies the table of rows holds at most: on a phone, and on a desktop. */
const BODIES_PHONE = 4096, BODIES_DESKTOP = 16384;

/** What is shown at one zoom. */
export interface Lod {
  /** The metres a pixel of the screen takes. */
  readonly mpp: number;
  /** Whether animals are drawn at all. */
  readonly bodies: boolean;
  /** The metres a body is long at least to be drawn, to step with legs, and to sway or graze with a moving head. */
  readonly bodyLeastM: number;
  readonly gaitLeastM: number;
  readonly swayLeastM: number;
  /** The most bodies the table holds. */
  readonly bodiesMost: number;
}

/** The table's row for the last zoom asked: the same zoom, asked again at each frame, makes no new object. */
let kept: { pxAMetre: number; phone: boolean; lod: Lod } | null = null;

/** What is shown where a metre takes `pxAMetre` pixels of the screen, on a phone or not. */
export function lodOf(pxAMetre: number, phone: boolean): Lod {
  if (kept && kept.pxAMetre === pxAMetre && kept.phone === phone) return kept.lod;
  const mpp = 1 / pxAMetre;
  const lod = { mpp, bodies: mpp <= SHOWN_FAR_M, bodyLeastM: SINGLE_FROM_PX * mpp, gaitLeastM: GAIT_FROM_PX * mpp, swayLeastM: SWAY_FROM_PX * mpp, bodiesMost: phone ? BODIES_PHONE : BODIES_DESKTOP };
  kept = { pxAMetre, phone, lod };
  return lod;
}
