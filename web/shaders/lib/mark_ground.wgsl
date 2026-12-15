// The ground the marks of a lattice cover, for the ground job (web/src/ground-job.ts, ground.wgsl): of each square, lattice and patch of its
// cell, the marks a cell holds of the patch's kinds (`GROUND_LAYER`'s sibling `COUNT_LAYER`: the sum of their chances) and the ground, m2, those marks
// cover on the map (`GROUND_LAYER`): the union of the sprites of the plants of each mark as the cover draws them (models.wgsl `plant_ground`, over
// `plant_of` and `model_fit`, where the caps of the clump and of the sprite are applied once). The marks choose their number by the
// ground one covers (mark.wgsl `pick_kind`, `mark_ground`) and the field far away draws what it gives, so far and near cover the same share
// (docs/handover.md, one amount for the marks and the field).

// The plants one group of one kind is drawn as, to take the mean of its mark's ground over the sprites and sizes its plants
// draw: each from its own hashed numbers, the same for every world and every frame. The mean is the mean of this many draws of
// the mark's ground (`GROUND_DRAWS`, layout.wgsl), so its error is the draws' relative spread (docs/numbers.md) over the root of this. The loop is `rolled`, so
// the plant's code is built once, not once a draw.
// The draws take the size every mark draws (`place(id, l).z`, even over 0..1) and its place among its group's (even over the group) as the quantiles of
// their range, so the mean is over the sizes and heights the marks have, not over one: a plant's ground saturates with its size (the crown's reach, the
// height its rows let it stand), so the ground of the plant of mean size is more than the mean ground. The place steps by the golden ratio
// (`GROUND_PLACE_STEP`), so the draws' places do not repeat and are not in step with their sizes.
const GROUND_PLACE_STEP = 0.6180339887;

// The ground, m2, one mark of group g of kind t of lattice l covers in the square sq: the mean over `GROUND_DRAWS` plants, with the crowns over the
// square's centre as the field holds them (`crowns_at`), as the marks' plants have.
fn group_ground(l: i32, sq: vec2i, t: i32, g: i32) -> f32 {
  let side = land.map.x;
  let c = (vec2f(sq) + 0.5) * side - cover.corner.xy;
  let up = (cover.grid[l].w + cover.reach[l].x) * cover.grid[l].z;
  var sum = 0.0;
  for (var d = 0; d < rolled(GROUND_DRAWS); d++) {
    let r = rand3(sq, 7000 + (t * GROUPS + g) * GROUND_DRAWS + d);
    let size = (f32(d) + 0.5) / f32(GROUND_DRAWS);
    let q = plant_of(l, sq, t, f32(g) + fract((f32(d) + 0.5) * GROUND_PLACE_STEP), c, size, r, 0.5, up, 0.0, 0.0, crowns_at(cover.corner.xy + c));
    sum += plant_ground(q, model_fit(q));
  }
  return sum / f32(GROUND_DRAWS);
}

// Of the kinds of patch `which` of the square sq (0: the rest of its cell) on lattice l: the marks a cell holds of them, summed over
// their groups (their chances, `chance_plane`), and the ground of those marks, m2 a cell, summed alike.
fn ground_sums(l: i32, sq: vec2i, which: i32) -> vec2f {
  var sums = vec2f(0.0);
  for (var q = 0; q < groups(); q++) {
    let here = kind(patch_plane(q), sq) == vec4f(f32(which));
    for (var c = 0; c < rolled(4); c++) {
      let t = 4 * q + c;
      if (t >= kinds_n() || !here[c]) { continue; }
      let chance = abs(kind(chance_plane(l, t), sq));
      for (var g = 0; g < rolled(GROUPS); g++) {
        if (chance[g] <= 0.0) { continue; }
        sums += chance[g] * vec2f(1.0, group_ground(l, sq, t, g));
      }
    }
  }
  return sums;
}
