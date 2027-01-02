import { LIGHT_UP } from './layout';

// How far a thing's shadow runs by the sun's height: short in summer, long in winter. The core's sun gives the height
// of each frame's month (view/src/table.rs `sun_elevation`, `CellTable.sun`); the shaders read the run from the land's
// uniforms (land.ts `lawBinds`) and the cover's field is made with it (canopy.ts `shadowWidths`).

/** How far a thing's shadow runs south and as far east a metre of its height under a sun `elevation` radians high: 1 /
 * tan of it along the light, half over each axis (the shadow lies south-east). */
export function shadowRun(elevation: number): number {
  return 1 / (Math.SQRT2 * Math.tan(elevation));
}

/** The painted ground and baked leaves share a north-west key. Use its
 * vertical component as the horizon of the map's seasonal light. Overhead
 * stays overhead, while a low winter sun still projects a finite crown. */
export function mapShadowRun(elevation: number): number {
  return shadowRun(Math.asin(LIGHT_UP + (1 - LIGHT_UP) * Math.max(0, Math.sin(elevation))));
}
