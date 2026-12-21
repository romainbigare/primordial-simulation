// Only the coastal diagnostic entry reads a mode. Normal builds always use the live renderer.
declare const COAST_BUILD: boolean;
export const COAST_MODES = { baseline: 'Normal', quiet: 'No water ticks', light: 'No highlights', frozen: 'Frozen water', cache: 'Smaller cache', matched: 'Same slots, full arrays', scale: '2× display cap' };
export type CoastMode = keyof typeof COAST_MODES;
export function coastChoice(value: string | null): CoastMode {
  return value && Object.hasOwn(COAST_MODES, value) ? value as CoastMode : 'baseline';
}
export const coastMode: CoastMode = COAST_BUILD ? coastChoice(new URLSearchParams(location.search).get('mode')) : 'baseline';
