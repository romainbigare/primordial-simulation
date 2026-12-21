// Only a generated coastal crossing stops the worker at a prescribed month.
import { YEAR_MONTHS } from './data';
declare const COAST_BUILD: boolean;
/** Month index from the start of year 20 at the second shoreline pinch. */
const CROSSING_MONTH = 20 * YEAR_MONTHS + 8;

export const CROSSING_DATES = { previous: 'Previous month', recorded: 'Recorded month', next: 'Next month' };
export function crossingDate(query: URLSearchParams): keyof typeof CROSSING_DATES {
  const date = query.get('month');
  return date === 'previous' || date === 'next' ? date : 'recorded';
}

export function crossingYear(query: URLSearchParams): number | null {
  if (query.get('site') !== 'crossing' || query.get('world')) return null;
  const date = crossingDate(query);
  return (CROSSING_MONTH + (date === 'previous' ? -1 : date === 'next' ? 1 : 0)) / YEAR_MONTHS;
}
export const coastYear = COAST_BUILD ? crossingYear(new URLSearchParams(location.search)) : null;
