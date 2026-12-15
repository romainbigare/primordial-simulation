// The kind of the mark of lattice l whose foot is at `at` (its squares `cs`, the crown ground `want` of the ground wanted there,
// `marks_want`, its ground `f`): its square (of the four), kind and place among the kind's groups in steps (`PLACE_STEPS`), or -1
// where none stands. A cell holds at most one mark, and it stands there with the chance `marks` of marks a cell holds
// to close the crown ground `want`: a field of marks placed at random, each of crown ground `a`, covers 1 - exp(-n a) of
// it (lattices.ts `marksOf`), so the marks a cell holds cover `-ln(1 - want)` cell areas in all (`crown_need`) over the
// mean crown ground of one (`mark_ground`). `marks_union` holds `want` where one mark a cell covers it, so `marks` is at
// most 1. Its draw is a stream of its own (`PRESENT_STREAM`).
// Of a mark that stands, the kind is drawn by the weights of the groups of each kind of each square on the lattice
// (`group_weights`: the chance of the group over the mean of the ground, its share at the foot `counts`): each kind has a
// key of its own, 0..1 and low where it stands (`kind_key`, on the lattice of stands the squares' first kinds, their
// chances negated, `stand_pick` of the stands' draw, canopy.ts `Paint`, so they stand in stands as the field far away has
// them), and the kind of the least key over its weight, as an exponential draw (-ln(1 - key) over the weight: a kind
// wins with its share of the weights, Gumbel 1954), so a kind keeps its share where the kinds drift in patches, and
// each kind's marks keep their places as the other kinds' weights change. Its group is the kind's second key
// (`kind_key` of the stream after its first) over the groups' shares of the kind's weight, the large groups on the lowest keys, `z` the place among
// the groups. Not `exact`: whether a mark stands at the most its kinds count for, before its ground is read (vec3i(0) or -1).
fn pick_kind(l: i32, at: vec2f, cs: Corners, want: f32, f: Foot, id: vec2i, exact: bool) -> vec3i {
  let marks = crown_need(l, want) / max(mark_ground(l, at), 1e-9);
  if (rand3(id, PRESENT_STREAM).x >= marks) { return vec3i(-1); }
  if (!exact) { return vec3i(0); }
  var best = vec3i(-1);
  var best_rate = 0.0;
  var best_w = vec4f(0.0);
  var best_key = 0.0;
  for (var s = 0; s < rolled(4); s++) {
    if (cs.w[s] <= 0.0) { continue; }
    for (var q = 0; q < groups(); q++) {
      let m = counts(cs, s, q, f);
      let slots = kind(label_plane(q), cs.at[s]);
      for (var c = 0; c < rolled(4); c++) {
        let t = 4 * q + c;
        if (t >= kinds_n() || m[c] <= 0.0) { continue; }
        let w = group_weights(l, cs, s, t, m[c]);
        let total = dot(w, vec4f(1.0));
        if (total <= 0.0) { continue; }
        let chance = kind(chance_plane(l, t), cs.at[s]);
        let slot = i32(slots[c] + 0.5);
        let draws = rand3(id, KIND_STREAM + 4 * slot + s);
        let stream = KIND_PATCH_STREAM + 2 * (4 * slot + s);
        var key = kind_key(at, stream, draws.x);
        if (any(chance < vec4f(0.0))) { key = stand_pick(stand_draw(at, STAND_M), draws.x); }
        let rate = race_rate(total, key);
        if (rate > best_rate) {
          best_rate = rate;
          best = vec3i(s, t, 0);
          best_w = w;
          best_key = kind_key(at, stream + 1, draws.y);
        }
      }
    }
  }
  if (best.x < 0) { return best; }
  var z = 0.0;
  var below = 0.0;
  let total = dot(best_w, vec4f(1.0));
  for (var g = 0; g < rolled(GROUPS); g++) {
    let share = best_w[g] / total;
    if (share > 0.0 && best_key < below + share) { z = f32(g) + (best_key - below) / share; break; }
    below += share;
  }
  best.z = min(i32(z * f32(PLACE_STEPS)), GROUPS * PLACE_STEPS - 1);
  return best;
}

// The plants of a kind gather in patches about `KIND_PATCH_M` m across, each key of each kind its own (noise streams from
// `KIND_PATCH_STREAM`, two a slot and square): its key for a cell (`pick_kind`) is the patches' mixed with `KIND_PATCH_MIX`
// of its own draw `own` (`even_mix`), even over 0..1, so the kind keeps its share and its plants stand in drifts of their own, not as an
// even scatter of single crowns among the others' (from memory: shrubs spread in clonal patches, and the seedlings of a
// tree come up about their parent); its own draw is a third of it, so a drift thins out into single plants about it
// over a wide margin, not along an outline (a drift's edge is its outliers). The squares' first kinds on the lattice of
// stands stand in the stands the field far away draws (`stand_pick`); the field draws the rest, and the low plants, as
// their mean.
const KIND_PATCH_M = 30.0; const KIND_PATCH_MIX = 0.35; const KIND_PATCH_STREAM = 400;
// A key is held below this, where its exponential draw would be infinite.
const KEY_MOST = 0.999999;
// How fast a kind of weight `weight` with key `key` runs the race for a cell: the weight over the key's exponential draw (-ln(1 - key)); the
// fastest wins, as the least of exponential draws of rates `weight` does, with its share of the weights.
fn race_rate(weight: f32, key: f32) -> f32 { return weight / max(-log(1.0 - min(key, KEY_MOST)), 1e-9); }
fn kind_key(at: vec2f, stream: i32, own: f32) -> f32 {
  return even_mix(smoothstep(-EVEN_ONE, EVEN_ONE, noise_turned(at / KIND_PATCH_M, stream)), own, KIND_PATCH_MIX);
}

// A kind's form and how surely it is drawn share one number: form + `SURE_PACK` x sure (canopy.ts).
// A kind's shedding in steps of `SHED_STEPS` (a whole number) plus `TENDER_PACK` x its tenderness to frost (canopy.ts).
// How closed a kind's crown is and the share of its leaves left share one number: the leaves left in steps of
// 1 / `LEFT_STEPS` + how closed (canopy.ts).

// The plant at place z among the groups (`along`) of kind `t` of the square at `sq` on lattice l with its foot at `c`, its size's draw `size`,
// its own random numbers `r` (its hue's and tone's draws, its lean's direction, its lean) and its colour's draw
// `tint` (`tint_draw`), the share `crowns` of the ground at its foot the trees' crowns cover (0..1); no taller than `up` m north of its foot lets it stand (the rows looked at, textures.ts
// `ROWS_MOST`); no wider than its lattice's reach each way.
fn plant_of(l: i32, sq: vec2i, t: i32, z: f32, c: vec2f, size: f32, r: vec3f, tint: f32, up: f32, wades: f32, salt: f32, crowns: f32) -> Plant {
  let form = kind(form_plane(t), sq);
  // Its leaves left this season, and how closed its crown is in leaf.
  let left = floor(form.x) / LEFT_STEPS;
  let closed = fract(form.x);
  let first = kind(from_plane(t), sq);
  let to = kind(to_plane(t), sq);
  // Its own size: the plants of a stand differ, by up to `SIZES` either way of their place's.
  let grow = 1.0 + SIZES * (2.0 * size - 1.0);
  let heights = kind(height_plane(t), sq);
  let held = held_of(heights);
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
  let width = along(kind(width_plane(l, t), sq), z, held) * grow;
  let tall = min(height, up / STAND);
  let lean = LEAN * r.z * vec2f(cos(2.0 * PI * r.y), sin(2.0 * PI * r.y));
  let rgb = vary(mix(first.rgb, to.rgb, tint), fract(r.yz * 13.0));
  return Plant(c, min(width, 2.0 * reach), tall, closed, rgb, first.w, own, design, shape.x, shape.y, lean, reach, dry, tender, left, wet, wades, salt, sheds, crowns);
}

// What lattice l decides of the mark of its cell k (counted from its base, `cover.base`): its square, kind and place
// among the kind's groups packed as ((row x squares across + column) x the kinds a square holds (`kinds_n`) + kind) x
// `GROUPS` x `PLACE_STEPS` + its place in steps, one more (`Mark`; 0:
// none stands there, or the snow buries it, or its lattice's marks there take too few pixels to show), the share of it
// that shows (over the snow; the draw eases it in as a crown by the width of its lattice's marks at its foot, draw.wgsl `as_crown`, cover.wgsl `crown_of`: the
// field far away, cover_field.wgsl `lattice_field`, is drawn by the same width where they do not) with the depth of the
// liquid over its foot and the light and shade its ground takes (`Foot`), the shares of the ground at its foot
// (`ground_shares`) and its box.
// A function of the cell alone, so it is decided once a frame for each cell in view (marks.wgsl) and read by every
// pixel the mark may cover (cover.wgsl `lattice`).
fn decide(l: i32, k: vec2f) -> Mark {
  let id = cover.base[l].xy + vec2i(k);
  let at = cover.corner.xy + mark_foot(l, k);
  let fp = foot_patch_at(at);
  let cs = patch_corners(corners(at / land.map.x));
  // Whether any kind of the four squares has marks on it (read only where they do).
  var all = 0.0;
  for (var s = 0; s < rolled(4); s++) {
    for (var t = 0; t < kinds_n(); t++) { all += cs.w[s] * dot(abs(kind(chance_plane(l, t), cs.at[s])), vec4f(1.0)); }
  }
  let living = living_decided(l, k, id, at, cs, all);
  // (One call where no living plant claims the cell, so the program holds `dead_decided` once.)
  if (!living.claimed) { return dead_decided(l, k, id, at, fp); }
  return living.mark;
}

// The crown ground of the ground at a mark's foot at `at` that lattice l's plants are wanted to close, among clumps `c` where
// the ground is as lush as `lush` (lush.wgsl `lushed`; the most it may be, before the ground is read, where it is the lushest,
// 1) and their roots hold `hold` of it (`marks_hold`; 1 before the ground is read): the field's crowns
// (cover_field.wgsl `lattice_field`: the cover the square gives, where its roots hold, moved toward lush ground, then the
// share it takes in the clumps the ground trees leave in groves, clumps.wgsl `clumped`, `crowned`, the low plants in the
// trees' gaps, `low_rank`), so the marks draw the field's cover and the field far away is their mean. The share is of the
// ground their crowns cover as their wood holds them, not as their leaves close it this season (canopy.ts `FIELD`): the
// clumps, and the marks in them, keep their places through the year.
fn marks_want(l: i32, at: vec2f, c: Clumps, lush: f32, hold: f32) -> f32 {
  let trees = min(field_at(at, STANDS).a, 1.0);
  let own = min(min(select(field_at(at, l).a, trees, l == STANDS), 1.0) * hold, 1.0);
  let left = select(1.0 - trees, 1.0, l == STANDS);
  var cl = c;
  if (l == STANDS) { cl = crowned(c, field_at(at, WIDE_LAYER)[STANDS], trees); } else { cl = low_rank(c); }
  let near = lushed(own, lush) * left;
  return marks_union(max(cl.fill, near) * clump_ramp(cl.rank, clump_line(cl, near)) / max(left, 1e-6), mark_ground(l, at), cover.grid[l].z);
}

// The share of the ground at `at` that lattice l's plants cover where their roots hold, over the share the field
// holds there (cover_roots.wgsl `held_at`, as the field reads it with `loose` m of loose ground their roots hold by,
// `foot_loose`, and `lush` for the ground's lushness), so the clumps the marks stand in are the field's.
fn marks_hold(l: i32, at: vec2f, loose: f32, lush: f32) -> f32 {
  return held_at(at, Beneath(0.0, 0.0, vec2f(0.0), 0.0, loose, loose, 0.0, 0.0, 0.0, lush))[l];
}

// The share of the ground at a mark's foot at `at` that the trees' crowns close in leaf, among clumps `c` where the
// ground is as lush as `lush`, as the field draws them (cover_field.wgsl `cover_field`): a low plant there stands in
// their shade, as the sward does (`SWARD_SHADE`).
fn crowns_over(at: vec2f, c: Clumps, lush: f32) -> f32 {
  let trees = min(field_at(at, STANDS).a, 1.0);
  let crowns = lushed(trees, lush);
  return clumped(crowned(c, field_at(at, WIDE_LAYER)[STANDS], trees), crowns, crowns) * leafy_at(at)[STANDS];
}
