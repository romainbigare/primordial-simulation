// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl clumps.wgsl crowns.wgsl felled.wgsl cover_layers.wgsl landscape_anchor.wgsl cover_roots.wgsl cover_composition.wgsl cover_herbs.wgsl cover_patch.wgsl cover_sward.wgsl cover_field.wgsl lush.wgsl no_grass.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cells.wgsl mark_kinds.wgsl mark_foot.wgsl mark.wgsl mark_living.wgsl mark_dead.wgsl mark_plant.wgsl cast.wgsl models.wgsl fire.wgsl fire_burn.wgsl fire_scar.wgsl trail.wgsl blows.wgsl ground_surface.wgsl blow_mats.wgsl blow_reach.wgsl snag.wgsl lay.wgsl detail_names.wgsl

// The plants the marks of the trees' lattice draw in a part of the map, read back to the page for a tool that takes them up (web/src/trees-query.ts): each cell
// of the lattice whose marks were decided (the cover's `marks` pass, into the trees' tiles) is `CLUMP_MOST` rows of places, a place the plant of that mark's clump
// it stands for (models.wgsl `clump_one`), each `TREE_WORDS` texels across, the numbers of the plant as the cover draws it (`marked_plant`, `model_fit`): none where its mark does not
// stand up (a dead tree, one felled or burnt, one a print lays flat) or its clump has no plant there; else, as the bits of 32-bit numbers, its sprite in the plants' atlas
// (one more than its number), its foot (m from the draw's corner, east and south), its height and its crown's width on the map, m, and its leaves' colour (linear). A texel is a
// row of the target for each cell (its column after its row, `tree_cells`.x cells across).
@group(0) @binding(45) var<uniform> tree_cells: vec4i;

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let t = vec2i(floor(v.px));
  let word = t.x % TREE_WORDS;
  let slot = t.x / TREE_WORDS;
  let l = STANDS;
  let k = vec2f(f32(t.y % tree_cells.x), f32(t.y / tree_cells.x));
  let none = word_bytes(0u);
  if (!use_tile(l, k)) { return none; }
  let m = decided(l, k, vec2f(0.0), 0.0);
  if (m.code == 0u || m.code - 1u >= dead_code()) { return none; }
  let g = decided_fire(l, k);
  let felled = course_felled_byte(g.y);
  if (felled || g.y > 0.0 || stood_squash(l, mark_foot(l, k), true).squash > 0.0) { return none; }
  let q = marked_plant(l, k, m, g.w);
  let fit = model_fit(q);
  if (f32(slot) >= fit.k) { return none; }
  let one = clump_one(q, fit, slot);
  var x = vec4f(f32(one.fit.s + 1), one.q.at.x, one.q.at.y, one.fit.h / STAND);
  var y = vec4f(one.fit.w, one.q.rgb);
  let z = vec4f(one.q.lean, f32(one.q.design), one.q.wood);
  var bits = bitcast<vec4u>(z);
  if (word < 8) { bits = bitcast<vec4u>(y); }
  if (word < 4) { bits = vec4u(u32(x.x), bitcast<u32>(x.y), bitcast<u32>(x.z), bitcast<u32>(x.w)); }
  return word_bytes(bits[word % 4]);
}
