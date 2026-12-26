// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl clumps.wgsl crowns.wgsl fallen.wgsl cover_layers.wgsl landscape_anchor.wgsl cover_roots.wgsl cover_composition.wgsl cover_herbs.wgsl cover_patch.wgsl cover_sward.wgsl cover_field.wgsl lush.wgsl no_grass.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cells.wgsl mark_kinds.wgsl mark_foot.wgsl mark.wgsl mark_living.wgsl mark_dead.wgsl mark_plant.wgsl cast.wgsl models.wgsl fire.wgsl fire_burn.wgsl fire_scar.wgsl trail.wgsl blow_way.wgsl blows.wgsl ground_surface.wgsl blow_reach.wgsl snag.wgsl detail_names.wgsl
// The marks of the plant cover's cells of a block of a tree tile, decided once for a version of the world (lib/mark.wgsl `decide`): a texel a cell of the tile's slot of the atlas
// (web/src/tree-tiles.ts), each of its words (lib/cells.wgsl `mark_word`) into one of the marks' textures, all four at once.

struct MarkWords {
  @location(0) kind: vec4f,
  @location(1) shows: vec4f,
  @location(2) fire: vec4f,
  @location(3) box: vec4f,
}

@fragment fn fs(v: Varying) -> MarkWords {
  let t = vec2i(floor(v.px));
  let l = cover.here.w;
  here_tile(l);
  let m = decide(l, vec2f(t - cover.here.xy - vec2i(BLOCK_CELLS)));
  return MarkWords(mark_word(m, 0), mark_word(m, 1), mark_word(m, 2), mark_word(m, 3));
}
