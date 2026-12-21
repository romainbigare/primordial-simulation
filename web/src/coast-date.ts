// Only a generated coastal crossing stops the worker at a prescribed month.
import { YEAR_MONTHS } from './data';
declare const COAST_BUILD: boolean;
/** Month index from the start of year 20 at the second shoreline pinch. */
const CROSSING_MONTH = 20 * YEAR_MONTHS + 8;

export function crossingYear(query: URLSearchParams): number | null {
  return query.get('site') === 'crossing' && !query.get('world') ? CROSSING_MONTH / YEAR_MONTHS : null;
}
export const coastYear = COAST_BUILD ? crossingYear(new URLSearchParams(location.search)) : null;
