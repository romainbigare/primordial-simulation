// uses: draw.wgsl ragged.wgsl water.wgsl motion.wgsl running.wgsl live_motion.wgsl style.wgsl crag.wgsl stone.wgsl ice.wgsl colour_spot.wgsl colour_ground.wgsl colour.wgsl flood.wgsl flood_ways.wgsl flood_map.wgsl hollows.wgsl land.wgsl land_tile.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl gullies.wgsl relief.wgsl river.wgsl river_spots.wgsl river_water.wgsl flow.wgsl clumps.wgsl crowns.wgsl felled.wgsl cover_layers.wgsl cover_roots.wgsl cover_herbs.wgsl cover_patch.wgsl cover_sward.wgsl cover_field.wgsl lush.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl detail.wgsl detail_soil.wgsl detail_grass.wgsl detail_filler.wgsl things.wgsl afloat.wgsl fire.wgsl fire_burn.wgsl dead_far.wgsl marks_on.wgsl rivers_on.wgsl liquid_on.wgsl liquid_colour.wgsl trail.wgsl blows.wgsl burn.wgsl live_spots.wgsl live_land_spots.wgsl live_map.wgsl
// part marks: burn.wgsl marks_on.wgsl = no_burn.wgsl no_marks_on.wgsl
// part rivers: rivers_on.wgsl = no_rivers_on.wgsl
// part liquid: liquid_on.wgsl liquid_colour.wgsl = no_liquid_on.wgsl no_liquid_colour.wgsl
// variant dry: marks rivers liquid
// variant wet: marks
// The live map in view (lib/live_map.wgsl), with the marks of fire on its ground (lib/burn.wgsl; none where the page
// knows no fire, web/src/fire.ts `groundBinds`). Its draws say the least metres a pixel takes (draw.wgsl `least_e`, in
// steps: web/src/land-laws.ts `leastOf`): seen from afar, the detail of the ground and the plants that cannot show is
// skipped (from 30 m, the whole island on a phone, the sea ice's floes and the pack's texture: ice.wgsl).

// The colour (its alpha the far field's crowns' share: lib/season.wgsl), what the light pass needs to move the water in it (motion.wgsl), and the ground's snow.
struct Out { @location(0) colour: vec4f, @location(1) a: vec4f, @location(2) b: vec4f, @location(3) snow: vec4f }
@fragment fn fs(v: Varying) -> Out {
  let m = live_map(v);
  return Out(m.colour, motion_final.a, motion_final.b, m.snow);
}
