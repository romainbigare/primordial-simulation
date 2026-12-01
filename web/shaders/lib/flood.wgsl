// The look of the wave's torrent over the land (wave.wgsl), built on the standing flood sheet's colour (water.wgsl
// `FLOOD_RGB`) so the two read as one muddy water: the torrent is that brown a little darker and redder, its froth tan,
// the ground it wetted dark.

// The torrent's lit water, linear, its froth, the dark gaps of the froth, and the ground wetted by it.
const TORRENT_WATER_RGB = FLOOD_RGB * vec3f(0.67, 0.5, 0.45); const FLOOD_FOAM_RGB = vec3f(0.5, 0.39, 0.27);
const FLOOD_GAP_RGB = vec3f(0.04, 0.03, 0.019); const FLOOD_WET_RGB = vec3f(0.03, 0.023, 0.015);
// The flood water's colour where the sun's light on its surface is `sun` (1 flat), the share of its streaks that are
// pale `streak` (0..1) and the debris' mats `mats` (0..1) float on it.
fn flood_water(sun: f32, streak: f32, mats: f32) -> vec3f {
  let water = TORRENT_WATER_RGB * (0.55 + 0.45 * sun) * (0.7 + 0.6 * streak);
  return mix(water, FLOOD_GAP_RGB * 0.8, 0.8 * mats);
}
