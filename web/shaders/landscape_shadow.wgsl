// uses: draw.wgsl land.wgsl between.wgsl land_fields.wgsl resident.wgsl cover_layers.wgsl resident_cover.wgsl
// Field shadows cover both soil and grass. As individual plants become visible,
// their own projected shadows replace the field at the same scale as their colour.
@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let q = resident_at(v);
  let e = least_e();
  let region = resident_patch(q, e);
  let wide = resident_cover_at(q, region, WIDE_LAYER);
  let shade = resident_cover_at(q, region, SHADE_LAYER);
  var depth = 0.0;
  for (var l = 0; l <= STANDS; l++) {
    if (cover_look.sides[l] > 0.0) {
      depth = max(depth, clamp(shade[l], 0.0, 1.0) * field_share(wide[l], l, e));
    }
  }
  return vec4f(CROWN_SHADOW * depth, 0.0, 0.0, 1.0);
}
