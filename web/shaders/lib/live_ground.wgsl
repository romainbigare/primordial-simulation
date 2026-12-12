// The ground's frame of a live program's pixel (lib/draw.wgsl `pix_origin`, `pix_local`, lib/land_tile.wgsl `bends_e`), from the view block (lib/live_view.wgsl).

// The step, m, that the origin of the ground's frame is a whole multiple of (lib/draw.wgsl `pix_origin`).
const GROUND_ORIGIN_M = 1024.0;

// Set the ground's frame (lib/draw.wgsl `pix_origin`, `pix_local`: the point's metres from the map's corner as a whole multiple of `GROUND_ORIGIN_M` and the
// rest) for the target's pixel `px`, so the ground reads it as the plates' draws do, and the pixel's size for the bends of its channels.
fn view_ground(px: vec2f) {
  let corner = live_view.corner.xy * live_view.scale.z;
  pix_origin = GROUND_ORIGIN_M * floor(corner / GROUND_ORIGIN_M);
  pix_local = (corner - pix_origin) + live_view.corner.zw + px * view_mpp();
  bends_e = view_mpp();
}
