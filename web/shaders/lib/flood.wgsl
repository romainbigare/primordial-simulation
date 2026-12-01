// Muddy flood water, one look for every water that runs over the land: the wave's torrent (wave.wgsl) and the sheet it
// leaves standing. Water that carries the earth it tore up is an opaque brown (the load's scattering, water.wgsl
// `LOADED_WATER`), its froth tan, the ground it wetted dark.

// The lit water, linear, the froth over it, the dark gaps of the froth, and the ground wetted by it.
const FLOOD_RGB = vec3f(0.1, 0.066, 0.038); const FLOOD_FOAM_RGB = vec3f(0.5, 0.39, 0.27);
const FLOOD_GAP_RGB = vec3f(0.04, 0.03, 0.019); const FLOOD_WET_RGB = vec3f(0.03, 0.023, 0.015);
// The flood water's colour where the sun's light on its surface is `sun` (1 flat), the share of its streaks that are
// pale `streak` (0..1) and the debris' mats `mats` (0..1) float on it.
fn flood_water(sun: f32, streak: f32, mats: f32) -> vec3f {
  let water = FLOOD_RGB * (0.55 + 0.45 * sun) * (0.7 + 0.6 * streak);
  return mix(water, FLOOD_GAP_RGB * 0.8, 0.8 * mats);
}
