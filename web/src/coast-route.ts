// A diagnostic zoom at one selected place, sampled by the page's clock.

/** The places offered by the diagnostic route. */
export const COAST_SITES = ['shallow', 'shoal', 'land', 'deep', 'east', 'crossing', 'southwest', 'near-shore'] as const;
export type CoastSite = typeof COAST_SITES[number];
export type CoastSpeed = 'quick' | 'slow';

/** Centre in squares for each independently selected place. */
const CENTRES: Record<Exclude<CoastSite, 'east' | 'crossing' | 'southwest' | 'near-shore'>, readonly [number, number]> = {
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

/** East route samples: seconds, centre in squares, and CSS pixels per square. */
const EAST = [
  [0, 27.238, 18.089, 37.74],
  [1.004, 28.7045, 19.2735, 397.07],
  [2.008, 28.774, 19.413, 2068.15],
  [3.013, 28.774, 19.413, 2068.15],
  [4.016, 28.774, 19.413, 2068.15],
  [5.020, 28.734, 19.4255, 6161.05],
  [6.033, 28.7305, 19.425, 7381.85],
  [7.047, 28.7305, 19.425, 7381.85],
  [8.048, 28.7305, 19.425, 7381.85],
  [9.081, 28.7015, 19.4235, 7381.85],
  [10.113, 28.7, 19.4155, 11339.52],
] as const;
/** Crossing route samples: seconds, centre in squares, and CSS pixels per square. */
const CROSSING = [
  [0, 22.466, 26.057, 5786.7],
  [0.572, 22.468, 26.056, 4531.65],
  [1.008, 22.4755, 26.05, 2452.38],
  [1.334, 22.4665, 26.023, 1167.59],
  [1.396, 22.4485, 25.997, 643.94],
  [1.576, 22.4265, 25.975, 485.66],
  [1.692, 22.436, 25.946, 334.23],
  [2.04, 22.3995, 25.868, 155.41],
  [2.36, 22.3955, 25.7875, 74.96],
  [2.58, 21.848, 25.078, 44.72],
  [3.585, 11.2035, 24.914, 44.72],
  [4.582, 6.704, 27.1805, 86.8],
  [4.588, 6.727, 27.1955, 86.8],
  [5.229, 7.079, 27.7855, 164.07],
  [5.594, 7.125, 27.9075, 208.71],
  [6, 7.117, 28.216, 378.98],
  [6.405, 7.1545, 28.3705, 744.15],
  [6.533, 7.1345, 28.421, 1428.29],
  [6.596, 7.1335, 28.425, 1487.86],
  [6.978, 7.1095, 28.4325, 2730.26],
  [7.601, 7.113, 28.432, 4029.89],
  [8.626, 7.1265, 28.4155, 4029.89],
  [9.061, 7.1295, 28.4115, 6658.26],
  [9.629, 7.1295, 28.4105, 8144.26],
  [10.637, 7.1295, 28.4105, 8144.26],
  [11.659, 7.1295, 28.4105, 8144.26],
  [12.679, 7.1295, 28.4105, 8144.26],
  [13.036, 7.1295, 28.4085, 6163.13],
  [13.406, 7.129, 28.4135, 2540.33],
  [13.559, 7.129, 28.414, 2537.78],
  [13.685, 7.129, 28.414, 2537.78],
  [13.837, 7.129, 28.414, 2537.78],
  [14.186, 7.129, 28.414, 2537.78],
  [14.437, 7.1445, 28.4415, 2537.78],
  [14.689, 7.1965, 28.505, 2537.78],
  [14.709, 7.1965, 28.505, 2537.78],
  [14.98, 7.2335, 28.5375, 2537.78],
  [15.267, 7.2385, 28.5355, 2537.78],
  [15.301, 7.2395, 28.53, 2998.99],
  [15.54, 7.245, 28.514, 4045.33],
] as const;
/** Width in metres of a square in the recorded routes' world. */
const ROUTE_SQUARE_M = 2000;
/** Southwest start and near-shore focal point, in squares. */
const SOUTHWEST_START = [7.203, 28.451] as const, SHORE_ANCHOR = [7.177, 28.482] as const;
/** Starting and final metres per CSS pixel for the southwest pinch. */
const PINCH_START_MPP = ROUTE_SQUARE_M / 4527.46, PINCH_END_MPP = 0.0125;
/** Pinch travel time in seconds. */
const PINCH_SECONDS: Record<CoastSpeed, number> = { quick: 0.6, slow: 4 };

export interface CoastView {
  x: number;
  y: number;
  mpp: number;
  done: boolean;
}

/** Sample a selected route at elapsed seconds. Negative time starts at zero; time past the end stays at the final view. */
export function coastRoute(site: CoastSite, elapsedSeconds: number, speed: CoastSpeed = 'quick'): CoastView {
  if (!Number.isFinite(elapsedSeconds)) throw new RangeError('Elapsed time must be finite');
  const t = Math.max(0, elapsedSeconds);
  if (site === 'east' || site === 'crossing') return replayRoute(site === 'east' ? EAST : CROSSING, t);
  if (site === 'southwest' || site === 'near-shore') return southwestRoute(site, t, speed);
  const [x, y] = CENTRES[site];
  let mpp: number;
  if (t < HOLD_S) mpp = SCALES[0];
  else if (t < HOLD_S + ZOOM_S) mpp = zoom(SCALES[0], SCALES[1], (t - HOLD_S) / ZOOM_S);
  else if (t < 2 * HOLD_S + ZOOM_S) mpp = SCALES[1];
  else if (t < 2 * HOLD_S + 2 * ZOOM_S) mpp = zoom(SCALES[1], SCALES[2], (t - 2 * HOLD_S - ZOOM_S) / ZOOM_S);
  else mpp = SCALES[2];
  return { x, y, mpp, done: t >= COAST_ROUTE_DURATION_S };
}

/** Zoom about the centre or the near-shore point, holding at both ends. */
function southwestRoute(site: 'southwest' | 'near-shore', t: number, speed: CoastSpeed): CoastView {
  const duration = PINCH_SECONDS[speed];
  const share = Math.max(0, Math.min(1, (t - HOLD_S) / duration));
  const mpp = zoom(PINCH_START_MPP, PINCH_END_MPP, share);
  const anchor = site === 'southwest' ? SOUTHWEST_START : SHORE_ANCHOR;
  const ratio = mpp / PINCH_START_MPP;
  return { x: anchor[0] + (SOUTHWEST_START[0] - anchor[0]) * ratio,
    y: anchor[1] + (SOUTHWEST_START[1] - anchor[1]) * ratio,
    mpp, done: t >= 2 * HOLD_S + duration };
}

/** Interpolate recorded views, then hold the last view. */
function replayRoute(samples: readonly (readonly [number, number, number, number])[], t: number): CoastView {
  const last = samples[samples.length - 1];
  const next = samples.findIndex(sample => sample[0] > t);
  if (next < 0) return { x: last[1], y: last[2], mpp: ROUTE_SQUARE_M / last[3], done: t >= last[0] + HOLD_S };
  const from = samples[Math.max(0, next - 1)], to = samples[next];
  const share = (t - from[0]) / (to[0] - from[0]);
  return {
    x: from[1] + (to[1] - from[1]) * share,
    y: from[2] + (to[2] - from[2]) * share,
    mpp: zoom(ROUTE_SQUARE_M / from[3], ROUTE_SQUARE_M / to[3], share),
    done: false,
  };
}

/** Interpolate scale uniformly in log space. */
function zoom(from: number, to: number, share: number): number {
  return from * (to / from) ** share;
}
