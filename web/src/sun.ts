// The sun's height by month, which sets how long a thing's shadow runs: short in summer, long in winter. One place;
// the shaders read its run from the land's uniforms (land.ts `lawBinds`) and the cover's field is made with it
// (canopy.ts `shadowWidths`).

import { YEAR_MONTHS } from './data';

/** The latitude the sun is taken at, degrees: a mid-high one, for every world (the page draws no world's own sun). */
const SUN_LATITUDE = 51.5;
/** The sun's greatest declination, degrees: the axial tilt (the core's `tilt`, 23.4). */
const TILT = 23.44;

/** The sun's height at noon in the month of `year` (years: its fraction runs from the north's midwinter, as the core's
 * `season`, flow/air/sun.rs `declination`), radians: 90 degrees less the latitude plus the declination at the month's
 * middle. */
export function sunElevation(year: number): number {
  const month = Math.floor(year * YEAR_MONTHS + 1e-6) % YEAR_MONTHS, season = (month + 0.5) / YEAR_MONTHS;
  const declination = Math.asin(Math.sin((TILT * Math.PI) / 180) * -Math.cos(2 * Math.PI * season));
  return Math.PI / 2 - (SUN_LATITUDE * Math.PI) / 180 + declination;
}

/** How far a thing's shadow runs south and as far east a metre of its height in the month of `year`: the run along the
 * light, 1 / tan of the sun's height, half way over each axis (the shadow lies south-east). */
export function shadowRun(year: number): number {
  return 1 / (Math.SQRT2 * Math.tan(sunElevation(year)));
}
