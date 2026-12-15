// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl clumps.wgsl crowns.wgsl felled.wgsl cover_layers.wgsl cover_roots.wgsl cover_herbs.wgsl cover_patch.wgsl cover_sward.wgsl cover_field.wgsl lush.wgsl no_grass.wgsl sprites.wgsl sprite_ground.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cells.wgsl mark_kinds.wgsl mark_foot.wgsl mark.wgsl mark_living.wgsl mark_dead.wgsl mark_plant.wgsl cast.wgsl models.wgsl fire.wgsl fire_burn.wgsl trail.wgsl blows.wgsl blow_mats.wgsl blow_reach.wgsl snag.wgsl lay.wgsl mark_ground.wgsl

// The ground job: of each square of a generation of the cover, for one patch of its cell's cover (`ground_patch`) and one frame of the kinds' table (the share
// between the frames of the land uniform: 1 the latest, 0 the one before), the marks of each lattice a cell holds and the ground they cover
// (lib/mark_ground.wgsl): its two outputs are the layers `COUNT_LAYER` and `GROUND_LAYER` of the cover's field (web/src/ground-job.ts), a texel a square, the lattices
// across the layer's four numbers.
@group(0) @binding(46) var<uniform> ground_patch: vec4i;

struct GroundOut { @location(0) ground: vec4f, @location(1) count: vec4f }

@fragment fn fs(v: Varying) -> GroundOut {
  let sq = vec2i(floor(v.px));
  var out = GroundOut(vec4f(0.0), vec4f(0.0));
  for (var l = 0; l < rolled(COVER_LATTICES); l++) {
    let sums = ground_sums(l, sq, ground_patch.x);
    out.count[l] = sums.x;
    out.ground[l] = sums.y;
  }
  return out;
}
