// A drift on the land covers rock and sward at the same height. The snow
// amount is the land ice, separate from a sea cell's floating ice.
fn resident_snow(q: vec2f, e: f32) -> f32 {
  let share = resident_ice(q, true);
  if (share <= 0.0) { return 0.0; }
  let drift = noise_far(pix_origin + pix_local, SNOW_PATCH_M, 297).x * shows_at(SNOW_PATCH_M, e);
  return snow_over(SNOW_PATCHY * drift, snow_line(share), SNOW_THIN * SNOW_PATCHY);
}
