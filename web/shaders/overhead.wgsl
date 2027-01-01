// uses: draw.wgsl water.wgsl rain.wgsl style.wgsl ragged.wgsl season.wgsl plate_cells.wgsl surface.wgsl detail_names.wgsl plate_air.wgsl cloud_deck.wgsl atmosphere.wgsl air_fall.wgsl lightning.wgsl visibility.wgsl
// Live water can cover a plate. Reuse its cells, weather and projection to put
// the deck above both in the live pass. The plate still receives the shadow.
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell {
  return plate_corner(i, n);
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let q = (v.place.xy + v.local) * v.squares;
  let e = select(season.info.w * max(length(dpdx(q)), length(dpdy(q))), surface_info.x, surface_info.x > 0.0);
  let air = air_look(q * season.info.w, season_uv(q), air_climate(q), season.air.y, e);
  return air_overhead(air);
}
