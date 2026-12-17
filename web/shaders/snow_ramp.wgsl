// uses: draw.wgsl water.wgsl style.wgsl season.wgsl
// The snow ramp (lib/season.wgsl, web/src/plate-compose.ts `ramp`): the colours of snow by its light that the compose looks up instead of working out for each pixel, drawn once from the same
// function the ground is drawn with.

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let x = floor(v.px.x);
  let along = min(x, f32(SNOW_RAMP - 1)) / f32(SNOW_RAMP - 1);
  return vec4f((snow_seen(select(mix(SNOW_LIGHT_RANGE.x, SNOW_LIGHT_RANGE.y, along), 1.0, x >= f32(SNOW_RAMP))) - RAMP_LOW) / RAMP_SPAN, 1.0);
}
