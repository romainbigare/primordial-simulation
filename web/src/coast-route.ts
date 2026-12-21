// A diagnostic zoom at one selected place, sampled by the page's clock.

/** The places offered by the diagnostic route. */
export const COAST_SITES = ['shallow', 'shoal', 'land', 'deep'] as const;
export type CoastSite = typeof COAST_SITES[number];

/** Centre in squares for each independently selected place. */
const CENTRES: Record<CoastSite, readonly [number, number]> = {
  shallow: [8.59375, 29.40625],
  shoal: [7.40625, 28.40625],
  land: [8.59, 29.3],
  deep: [8.60, 28.20],
};

/** Seconds at each scale and seconds spent travelling between scales. */
const HOLD_S = 3, ZOOM_S = 4;
/** Total route time in seconds, including the final hold. */
export const COAST_ROUTE_DURATION_S = 3 * HOLD_S + 2 * ZOOM_S;
/** Metres per CSS pixel at the three stops. */
const SCALES = [1, 0.1, 0.0125] as const;

export interface CoastView {
  x: number;
  y: number;
  mpp: number;
  done: boolean;
}

/** Sample a selected route at elapsed seconds. Negative time starts at zero; time past the end stays at the final view. */
export function coastRoute(site: CoastSite, elapsedSeconds: number): CoastView {
  if (!Number.isFinite(elapsedSeconds)) throw new RangeError('Elapsed time must be finite');
  const [x, y] = CENTRES[site];
  const t = Math.max(0, elapsedSeconds);
  let mpp: number;
  if (t < HOLD_S) mpp = SCALES[0];
  else if (t < HOLD_S + ZOOM_S) mpp = zoom(SCALES[0], SCALES[1], (t - HOLD_S) / ZOOM_S);
  else if (t < 2 * HOLD_S + ZOOM_S) mpp = SCALES[1];
  else if (t < 2 * HOLD_S + 2 * ZOOM_S) mpp = zoom(SCALES[1], SCALES[2], (t - 2 * HOLD_S - ZOOM_S) / ZOOM_S);
  else mpp = SCALES[2];
  return { x, y, mpp, done: t >= COAST_ROUTE_DURATION_S };
}

/** Interpolate scale uniformly in log space. */
function zoom(from: number, to: number, share: number): number {
  return from * (to / from) ** share;
}
