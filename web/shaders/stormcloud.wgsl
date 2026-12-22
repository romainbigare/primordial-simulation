// uses: draw.wgsl water.wgsl noise3.wgsl storm_cloud.wgsl visibility.wgsl
// The cloud of the Flood tool's storm and its shadow (web/src/air-storm.ts, lib/storm_cloud.wgsl), drawn into the soft
// picture (soft-target.ts) with the other clouds and the smoke. Premultiplied, in the screen's shares.
// - The cell: a cumulonimbus marched ray by ray from the eye through a density field of a towering core that leans down the
//   wind, a wide dark base with a ragged underside, and an anvil spreading downwind from the top; eroded by 3D noise that
//   rises and turns; lit by the sun through the cloud itself (a few taps), by the sky from above, and from within by
//   each flash.
// - Its shadow: the sun's ray from the ground through the same field (steeper than the sun is, so the shade lies under the
//   storm).

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = storm.frame.xy;
  pix_local = storm.corner.xy + v.px * storm.frame.z;
  let c = cell_of(storm.frame.z);
  let rel = pix_local - storm.cell.xy;
  let near = clamp(storm.corner.w / (NEAR_VIEW_RADII * c.rr), 0.0, 1.0);
  // (The steps move from pixel to pixel, so the lumps of the base cast no layered edges.)
  let ign = fract(52.9829189 * fract(dot(v.px, vec2f(0.06711056, 0.00583715))));
  let shade = cloud_shadow(rel, c, ign) * 0.85 * storm.state.x;
  // (A view small against the cloud sees into its gloom: the cloud there fades to a dark thin veil, so the rain, the mist and the
  // wet ground show. The steps move the more the thinner the cloud, so no layers show.)
  let gloom = 1.0 - ease(1.0, 3.0, storm.corner.w / c.r);
  let jitter = 0.5 + mix(0.3, 1.0, gloom) * (ign - 0.5);
  let cloud = cloud_march(rel, c, jitter) * storm.state.x * vec4f(vec3f(mix(1.0, 0.1, gloom)), mix(1.0, 0.25, gloom));
  let cover = over(cloud * mix(0.45, 1.0, near), vec4f(0.0, 0.0, 0.0, min(shade, 0.78)));
  let a = min(cover.a, mix(NEAR_MOST, COVER_MOST, near) * mix(1.0, 0.8, gloom));
  return vec4f(srgb(cover.rgb / max(cover.a, 1e-4)) * a, a);
}
