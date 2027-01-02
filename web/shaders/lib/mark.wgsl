// Draw one square by its interpolation weight, once for both the quick and full claims.
// Identical squares give the same density at their boundary as at their centres.
const SQUARE_DRAW_STREAM = 1021;
fn drawn_square(w: vec4f, u: f32) -> i32 {
  if (u < w.x) { return 0; }
  if (u < w.x + w.y) { return 1; }
  if (u < w.x + w.y + w.z) { return 2; }
  return 3;
}

// The kind of the mark of lattice l whose foot is at `at` (its chosen `square`, `thick` times its mean, its ground `f`),
// its cell `id`: its square (of the four), kind and place among the kind's groups in steps (`PLACE_STEPS`), or -1
// where none stands. One of the four squares is chosen by its interpolation weight; each of its groups weighs its
// chance on the lattice on the whole cell.
// A kind claims the cell by a draw of its own (keyed by its slot in its cell's cover and its square): where the draw falls under its claim, its
// plants stand there, the large ones on its lowest draws, so a kind's marks keep their places as the other kinds'
// shares change, its smaller plants come and go above its large ones, and its place among its groups is its draw over
// its claim. Where several kinds claim one cell the taller plant stands (`over_one`), and each group claims as much more
// than its weight as its taller neighbours take of it, so it stands as often as it weighs. Not `exact`: whether any
// kind may claim the cell at the most its kinds count for there (`counts`), so a cell none may claim needs no look at
// its ground (vec3i(0) or -1).
fn pick_kind(l: i32, at: vec2f, square: vec2i, s: i32, thick: f32, f: Foot, loose: f32, id: vec2i, exact: bool) -> vec3i {
  let n = kinds_n();
  // The weights by height, and of each bin the weight from it up.
  var bins: array<f32, TALL_BINS>;
  for (var q = 0; q < groups(); q++) {
    let m = counts(square, q, thick, f, loose, exact);
    for (var c = 0; c < rolled(4); c++) {
      let t = 4 * q + c;
      if (t >= n || m[c] <= 0.0) { continue; }
      let w = abs(kind(chance_plane(l, t), square)) * m[c];
      let h = kind(height_plane(t), square);
      for (var g = 0; g < rolled(GROUPS); g++) {
        if (w[g] <= 0.0) { continue; }
        let x = tall_bin(h[g]);
        let b = min(i32(x), TALL_BINS - 2);
        bins[b] += w[g] * (1.0 - (x - f32(b)));
        bins[b + 1] += w[g] * (x - f32(b));
      }
    }
  }
  var up: array<f32, TALL_BINS>;
  var sum = 0.0;
  for (var b = rolled(TALL_BINS) - 1; b >= 0; b--) { sum += bins[b]; up[b] = sum; }
  // Each kind's claim, and of those that claim the cell, the tallest plant by the race.
  var best = vec3i(-1);
  var first_at = 1e30;
  for (var q = 0; q < groups(); q++) {
    let m = counts(square, q, thick, f, loose, exact);
    let slots = kind(label_plane(q), square);
    for (var c = 0; c < rolled(4); c++) {
      let t = 4 * q + c;
      if (t >= n || m[c] <= 0.0) { continue; }
      let chance = kind(chance_plane(l, t), square);
      let w = abs(chance) * m[c];
      let h = kind(height_plane(t), square);
      var claim = vec4f(0.0);
      for (var g = 0; g < rolled(GROUPS); g++) {
        if (w[g] <= 0.0) { continue; }
        // The plants of the bins about its height that stand over it, all of those past them, less its own groups'
        // (they share its draw, not its cells).
        let b = i32(round(tall_bin(h[g])));
        var over = select(0.0, up[min(b + OVER_BINS, TALL_BINS - 1)], b + OVER_BINS < TALL_BINS);
        for (var d = 1 - OVER_BINS; d < rolled(OVER_BINS); d++) {
          let o = b + d;
          if (o >= 0 && o < TALL_BINS && bins[o] > 0.0) { over += bins[o] * over_bins(d); }
        }
        var mine = 0.0;
        for (var o = 0; o < rolled(GROUPS); o++) { mine += w[o] * over_one(h[o], h[g]); }
        claim[g] = w[g] / max(1.0 - max(over - mine, 0.0), FREE_LEAST);
      }
      let slot = i32(slots[c] + 0.5);
      let draws = rand3(id, RACE_STREAM + 4 * slot + s);
      let key = draws.x;
      if (key >= dot(claim, vec4f(1.0))) { continue; }
      if (!exact) { return vec3i(0); }
      // Its place among its groups, the large first.
      var z = 0.0;
      var below = 0.0;
      for (var g = 0; g < rolled(GROUPS); g++) {
        if (claim[g] > 0.0 && key < below + claim[g]) { z = f32(g) + (key - below) / claim[g]; break; }
        below += claim[g];
      }
      let tall = along(h, z, held_of(h));
      // The field favours the first kind where the stand draw is low. Low draws win this race too.
      var race = 0.0;
      if (any(chance < vec4f(0.0))) { race = stand_pick(stand_draw(at, STAND_M), draws.y); } else { race = kind_key(at, slot, draws.y); }
      let at_t = log(-log(clamp(1.0 - race, 1e-9, 0.99999994))) - TALLER * log(max(tall, 1e-6));
      if (at_t < first_at) { first_at = at_t; best = vec3i(s, t, min(i32(z * f32(PLACE_STEPS)), GROUPS * PLACE_STEPS - 1)); }
    }
  }
  return best;
}

// A kind's competition draw mixes its own random draw with patches about `KIND_PATCH_M` m across. This gathers kinds
// into drifts where they compete while their independent claims retain the density counted by the field.
const KIND_PATCH_M = 30.0; const KIND_PATCH_MIX = 0.35; const KIND_PATCH_STREAM = 400;
fn kind_key(at: vec2f, slot: i32, own: f32) -> f32 {
  return even_mix(smoothstep(-EVEN_ONE, EVEN_ONE, noise_turned(at / KIND_PATCH_M, KIND_PATCH_STREAM + slot)), own, KIND_PATCH_MIX);
}

// A kind's form and how surely it is drawn share one number: form + `SURE_PACK` x sure (canopy.ts).
// A kind's shedding in steps of `SHED_STEPS` (a whole number) plus `TENDER_PACK` x its tenderness to frost (canopy.ts).
// A kind keeps a share of its leaves in steps of 1 / `LEFT_STEPS`. Each group has its own closure in full leaf.

// The plant at place z among the groups (`along`) of kind `t` of the square at `sq` on lattice l with its foot at `c`, its size's draw `size`,
// its own random numbers `r` (its hue's and tone's draws, its lean's direction, its lean) and its colour's draw
// `tint` (`tint_draw`); no taller than `up` m north of its foot lets it stand (the rows looked at, textures.ts
// `ROWS_MOST`); no wider than its lattice's reach each way.
fn plant_of(l: i32, sq: vec2i, t: i32, z: f32, c: vec2f, size: f32, r: vec3f, tint: f32, up: f32, wades: f32, site: vec2f) -> Plant {
  let form = kind(form_plane(t), sq);
  let first = kind(from_plane(t), sq);
  let to = kind(to_plane(t), sq);
  // Its own size: the plants of a stand differ, by up to `SIZES` either way of their place's.
  let grow = 1.0 + SIZES * (2.0 * size - 1.0);
  let heights = kind(height_plane(t), sq);
  let held = held_of(heights);
  // Read the chosen group's fraction directly. A bare frame still draws its wood.
  let crown = kind(closed_plane(t), sq)[i32(z)];
  let has_leaves = crown > 0.0;
  let left = select(0.0, form.x / LEFT_STEPS, has_leaves);
  let closed = select(1.0, crown, has_leaves);
  let height = along(heights, z, held) * grow;
  // A tree from the height a woody plant is one (`TREE_M`), a soft plant from its first (its own draw, as models.wgsl
  // `model_set` picks its sprites).
  let own = fract(r * 7.0);
  let design = select(BUSH, TREE, height >= select(TREE_M, 0.0, under_edge(first.w, SOFT_WOOD, SOFT_MIX, set_draw(own))));
  // A tree's form.
  var shape = vec4f(0.0);
  if (design == TREE) {
    // Its form and how surely, packed as one number (canopy.ts `SURE_PACK`): its kind's, from its genes alone.
    shape = vec4f(floor(form.y), fract(form.y) / SURE_PACK, 0.0, 0.0);
  }
  // How dry and how wet the kind's ground (one number, form.ts `formOf` dry less wet: a kind is never both) and how
  // tender to frost it is, for the drawing's choice of plant and its foot.
  let dry = max(form.z, 0.0);
  let wet = max(-form.z, 0.0);
  let tender = fract(form.w) / TENDER_PACK;
  let sheds = floor(form.w) / SHED_STEPS;
  let side = cover.grid[l].z;
  let reach = cover.reach[l].x * side;
  // Even trees of one height carry different crowns. Vary the area evenly so a whole stand keeps its cover.
  let breadth = select(1.0, sqrt(1.0 + CROWN_SPREAD * (2.0 * own.x - 1.0)), design == TREE);
  let width = along(kind(width_plane(l, t), sq), z, held) * grow * breadth;
  let tall = min(height, up / STAND);
  let lean = LEAN * r.z * vec2f(cos(2.0 * PI * r.y), sin(2.0 * PI * r.y));
  let rgb = vary(mix(first.rgb, to.rgb, tint), fract(r.yz * 13.0));
  return Plant(c, min(width, 2.0 * reach), tall, closed, rgb, first.w, own, design, shape.x, shape.y, lean, reach, up, dry, tender, left, wet, wades, site.x, site.y, sheds);
}

// What lattice l decides of the mark of its cell k (counted from its base, `cover.base`): its square, kind and place
// among the kind's groups packed as ((row x squares across + column) x the kinds a square holds (`kinds_n`) + kind) x
// `GROUPS` x `PLACE_STEPS` + its place in steps, one more (`Mark`; 0:
// none stands there, or its lattice's marks there take too few pixels to show), the share of it
// that shows (the draw eases it in as a crown by the width of its lattice's marks at its foot, draw.wgsl `as_crown`, cover.wgsl `crown_of`: the
// field far away, cover_field.wgsl `lattice_field`, is drawn by the same width where they do not) with the depth of the
// liquid over its foot and the light and shade its ground takes (`Foot`), the fire on its plant
// (`fire_shares`) and its box.
// A function of the cell alone, so it is decided once a frame for each cell in view (marks.wgsl) and read by every
// pixel the mark may cover (cover.wgsl `lattice`).
fn decide(l: i32, k: vec2f) -> Mark {
  let id = cover.base[l].xy + vec2i(k);
  let at = cover.corner.xy + mark_foot(l, k);
  let fp = foot_patch_at(at);
  let cs = patch_corners(corners(at / land.map.x));
  let s = drawn_square(cs.w, rand3(id, SQUARE_DRAW_STREAM + l).x);
  let living = living_decided(l, k, id, at, cs, s);
  // (One call where no living plant claims the cell, so the program holds `dead_decided` once.)
  if (!living.claimed) { return dead_decided(l, k, id, at, fp); }
  return living.mark;
}

// How many times their mean the plants of lattice l stand at a mark's foot at `at` among clumps `c` where the ground
// is as lush as `lush` (lush.wgsl `lushed`; the most they may, before the ground is read, where it is the lushest, 1)
// and their roots hold `hold` of it (`marks_hold`; 1 before the ground is read):
// as the field draws them (cover_field.wgsl `lattice_field`), the share they cover of the ground the trees leave in
// clumps (clumps.wgsl `clumped`, the trees' edges eased over their crowns, `crowned`, the low plants in the trees'
// gaps, `low_rank`) over their mean (`more_marks`, by the ground their crowns cover together); so on the mean they
// keep their cover, and a clump's edge thins mark by mark. The share is of the ground their crowns cover as their wood
// holds them, not as their leaves close it this season (canopy.ts `FIELD`): the clumps, and the marks in them, keep
// their places through the year.
fn marks_thick(l: i32, at: vec2f, c: Clumps, lush: f32, hold: f32) -> f32 {
  let trees = min(field_smooth(at, STANDS).a, 1.0);
  let own = min(min(select(field_smooth(at, l).a, trees, l == STANDS), 1.0) * hold, 1.0);
  let left = select(1.0 - trees, 1.0, l == STANDS);
  var cl = c;
  if (l == STANDS) { cl = crowned(c, field_at(at, WIDE_LAYER)[STANDS], trees); } else { cl = low_rank(c); }
  let near = lushed(own, lush) * left;
  if (l != STANDS) { return more_marks(young_share(cl, near, field_at(at, LAND_LAYER).y) / max(left, 1e-6), own); }
  return more_marks(max(cl.fill, near) * clump_ramp(cl.rank, clump_line(cl, near)), own);
}

// The share of the ground each lattice and the sward cover at a mark's foot at `at` (`field_smooth`).
fn covers_at(at: vec2f) -> vec4f {
  return vec4f(field_smooth(at, 0).a, field_smooth(at, 1).a, field_smooth(at, STANDS).a, field_smooth(at, SWARD_LAYER).a);
}

// The share of the ground at `at` that lattice l's plants cover where their roots hold, over the share the field
// holds there (cover_roots.wgsl `held_at`, as the field reads it with `loose` m of loose ground their roots hold by,
// `foot_loose`, and `lush` for the ground's lushness), so the clumps the marks stand in are the field's.
fn marks_hold(l: i32, at: vec2f, loose: f32, lush: f32) -> f32 {
  return held_at(at, Beneath(0.0, 0.0, vec2f(0.0), 0.0, loose, loose, 0.0, lush, 0.0, vec2f(0.0), vec2f(0.5), vec2f(0.0), 0, false, 1.0), covers_at(at))[l];
}

// How many times as many marks of a lattice whose marks cover `own` of the ground cover `want` of it. Marks at random places whose crowns sum to x of the ground cover 1 - e^-x of it
// (lattices.ts `marksOf`), so the marks that cover a share s sum to -ln(1 - s) of it, and the field's share is the
// marks' cover, not the sum of their crowns: a clump's edge that holds half the marks of a stand that closes 0.9 of
// its ground holds the cover 1 - 0.1^0.5, not half of 0.9.
fn more_marks(want: f32, own: f32) -> f32 {
  return log(1.0 - min(want, CLOSED_MOST)) / log(1.0 - min(max(own, 1e-6), CLOSED_MOST));
}

// The share of the ground at a mark's foot at `at` that the trees' crowns close in leaf, among clumps `c` where the
// ground is as lush as `lush`, as the field draws them (cover_field.wgsl `cover_field`): a low plant there stands in
// their shade, as the sward does (`SWARD_SHADE`).
fn crowns_over(at: vec2f, c: Clumps, lush: f32) -> f32 {
  let covers = covers_at(at);
  let trees = min(covers[STANDS], 1.0);
  let crowns = lushed(trees, lush);
  return clumped(crowned(c, field_at(at, WIDE_LAYER)[STANDS], trees), crowns, crowns) * leafy_at(at, covers)[STANDS];
}
