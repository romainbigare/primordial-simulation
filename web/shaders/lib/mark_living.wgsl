// The mark of a living plant of cell k of lattice l (`decide`), or that none claims the cell (its dead tree is decided
// then, `dead_decided`).
struct Living { mark: Mark, claimed: bool }
fn living_decided(l: i32, k: vec2f, id: vec2i, at: vec2f, cs: Corners, square: i32) -> Living {
  let none = Living(NO_MARK, true);
  let unclaimed = Living(NO_MARK, false);
  // Skip the ground and the competition where this square has no marks on the lattice.
  if (cs.w[square] <= 0.0) { return unclaimed; }
  var total = 0.0;
  for (var t = 0; t < kinds_n(); t++) { total += dot(abs(kind(chance_plane(l, t), cs.at[square])), vec4f(1.0)); }
  if (total <= 0.0) { return unclaimed; }
  // First whether any kind may claim the cell, before its ground is read; then, on open ground (`ground_open`), the
  // kind its ground lets claim it. (Both by one call, so the program holds `pick_kind` once.)
  var f = Foot(0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0);
  let clumps = clumps_at(at, 0.0);
  var thick = marks_thick(l, at, clumps, 1.0, 1.0);
  var loose = 0.0;
  var pick = vec3i(-1);
  for (var look = 0; look < rolled(2); look++) {
    let exact = look == 1;
    if (exact) {
      if (!ground_open(at)) { return unclaimed; }
      f = foot(at);
      loose = foot_loose(at, cs);
      thick = marks_thick(l, at, clumps, f.lush, marks_hold(l, at, loose, f.lush));
    }
    pick = pick_kind(l, at, cs.at[square], square, thick, f, loose, id, exact);
    if (pick.x < 0) { return unclaimed; }
  }
  let n = vec2i(i32(land.map.y), i32(land.map.z));
  let sq = clamp(cs.at[pick.x], vec2i(0), n - 1);
  let wades = wading(f);
  let q = mark_plant(l, k, sq, pick.y, place_of(pick.z), 0.0, wades, f.site);
  // A plant under `TRAIL_TREE_M` tall on a trail is trodden away by its own draw with the chance the trail's wear there takes (trail.wgsl).
  if (q.h < TRAIL_TREE_M && max(f.depth, f.flood) <= 0.0 && unit(id, TRAIL_TRODDEN_DRAW) < trail_at(at, cover.seen.x).x) { return none; }
  // A herb on ground a tool's mark tears bare (blows.wgsl `blows_on`) is torn out by its own draw with the chance the mark's work there takes. A woody plant (the
  // shrubs' and the trees' lattices) is torn out wherever a scrape or a heap tears the ground, and under a print: a tree stands, to be drawn as a mat (cover.wgsl `lattice`).
  if (blow_count() > 0 && max(f.depth, f.flood) <= 0.0) {
    if (l == 0) {
      if (unit(id, BLOW_TORN_DRAW) < blows_on(vec2f(0.0), at, cover.seen.x).x) { return none; }
    } else {
      let hit = blows_foot(vec2f(0.0), at);
      if (hit.torn > 0.0 || (l != STANDS && hit.squash > 0.0)) { return none; }
    }
  }
  // On dry ground under a scar or a passing front (fire_burn.wgsl `plant_fire`, as the field reads it): sooted and burning;
  // killed by its own draw with the chance the burn killed the soft tissue standing there, once it has stopped burning
  // (below `DEAD_AFTER` of its glow), so a burn's plants stand dead and living among each other as the field's mean
  // says; a dead one stands bare and charred (cover.wgsl `burnt_tree`), the months since it died kept in its word. A
  // mark of the low lattices (below the trees') on the scar is burnt away by its own draw as the field's low plants are
  // (burn.wgsl `burnt_field`), with the chance of the scar's share there, until it grows back (`LOW_REGROW_MONTHS`).
  var burnt = vec3f(0.0);
  if (max(f.depth, f.flood) <= 0.0 && fire.map.x > 0.0) {
    let fa = fire_at(at);
    let b = burn_at(at, cover.seen.x);
    let s = scar_of(fa, b, at, cover.seen.x);
    let g = plant_fire(fa, s, b);
    if (l != STANDS && unit(id, LOW_BURNT_DRAW) < s.x * exp(-g.z / LOW_REGROW_MONTHS)) { return none; }
    let dead = unit(id, KILLED_DRAW) < g.y && g.w < DEAD_AFTER;
    burnt = vec3f(g.x, select(0.0, dead_word(g.z), dead), g.w);
  }
  let code = u32(((sq.y * n.x + sq.x) * kinds_n() + pick.y) * GROUPS * PLACE_STEPS + pick.z) + 1u;
  // Where a flood's course breaks it (`breaks_here`): a tree falls along the way the water ran, its ground's dead
  // byte `FELLED_BYTE`, the way it lies in the mark's tint and under (`lie_marked`, as a dead tree's), and how far it
  // has tipped over and the current carried it in the bytes of its soot and its burning (`course_felled`), seen as
  // much as the current has not yet carried it off (felled.wgsl `carried`); a lower plant goes under the water, broken.
  let way = breaks_here(at, sq, pick.y, place_of(pick.z));
  if (length(way) > 0.0) {
    if (l != STANDS) { return none; }
    let lie = lie_marked(way);
    let whole = course_felled(l, k, q.h, way, vec2f(1.0, 0.0));
    let most = carried_most(l, whole);
    let c = carried(at, whole.w, most);
    let seen = c.seen;
    if (seen <= 0.0) { return none; }
    let now = vec2f(c.fall, c.far / max(most, 1e-6));
    return Living(Mark(code, seen, wades, f.lit, f.shade, fire_shares(vec3f(now.x, FELLED_BYTE / 255.0, now.y)), dead_box(l, course_felled(l, k, q.h, way, now), 0.0), lie.x, lie.y), true);
  }
  // A tree a print lays flat lies wider than it stood: its box holds its mat (blow_reach.wgsl).
  let lie = select(0.0, crushed_reach(q), l == STANDS && blow_count() > 0 && blows_foot(vec2f(0.0), at).squash > 0.0);
  let under = select(crowns_over(at, clumps, f.lush), 0.0, l == STANDS);
  return Living(Mark(code, 1.0, wades, f.lit, f.shade, vec4f(fire_shares(burnt).xyz, f.site), mark_box(l, q, lie), tint_draw(at, rand3(id, l + COVER_LATTICES).x), under), true);
}

// The way (east, south) a plant of kind `t` of the square at `sq` at place z among its groups (`along`), its foot at
// `at`, falls where the force of a flood's course there breaks its stem (lib/felled.wgsl `stem_breaks`: its group's
// height and bound, `bound_plane`, the core's own numbers); none where it stands.
fn breaks_here(at: vec2f, sq: vec2i, t: i32, z: f32) -> vec2f {
  if (felling.box.w <= 0.0) { return vec2f(0.0); }
  let f = force_at(at);
  if (f.push <= 0.0) { return vec2f(0.0); }
  let heights = kind(height_plane(t), sq);
  let held = held_of(heights);
  if (!stem_breaks(f, along(heights, z, held), along(kind(bound_plane(t), sq), z, held))) { return vec2f(0.0); }
  return f.way;
}

// The ground's dead byte of a tree a flood's course felled as it ran (`living_decided`): past every month a burn's dead
// count (`dead_word`).
const FELLED_BYTE = 255.0;
fn course_felled_byte(b: f32) -> bool { return round(b * 255.0) >= FELLED_BYTE; }
// The trunk of the tree `h` m tall of cell k of lattice l a flood's course felled along `way` (snag.wgsl `felled_of`),
// `now.x` tipped over (0 standing, 1 lying) and carried `now.y` of the most it may be (`carried_most`) along the way it
// fell, the way the water ran (felled.wgsl `carried`).
fn course_felled(l: i32, k: vec2f, h: f32, way: vec2f, now: vec2f) -> Snag {
  var q = felled_of(cover.base[l].xy + vec2i(k), 0.0, h, f32(margin(l)) * cover.grid[l].z, 0.0, way);
  q.off = q.fell * (now.y * carried_most(l, q));
  q.h *= max(now.x, FELL_TIPPED);
  return q;
}
// How far the current may carry the felled trunk q of lattice l, m: its trunk and crown whole within the reach of the
// lattice's marks.
fn carried_most(l: i32, q: Snag) -> f32 { return max(f32(margin(l)) * cover.grid[l].z - (1.0 + FELL_CROWN) * q.h - q.w, 0.0); }
// The least share of its length a falling trunk is drawn at (`course_felled`): a stump of it, not nothing.
const FELL_TIPPED = 0.05;

// Whether a plant may stand on the ground at `at`: not in a channel's water (rock_channel.wgsl `channel_at`, its water's
// half width about its middle), whose bed floods take; and where the ground there holds no plant at all, none.
fn ground_open(at: vec2f) -> bool {
  let g = ground_at(at, false);
  let ch = channel_at(g, discharge_of(g.channel));
  return ch.water <= 0.0 || abs(g.sd - ch.middle) >= ch.water;
}

// The noise stream of a living mark's own draw of whether a burn killed it (`living_decided`), and the share of its
// burning's glow below which a killed one stands dead.
const KILLED_DRAW = 45; const DEAD_AFTER = 0.3;
// The noise stream of a low mark's own draw of whether a burn burnt it away (`living_decided`).
const LOW_BURNT_DRAW = 46;
// The noise stream of a plant's own draw of whether the animals' trail trod it away (`living_decided`), and the height, m, from
// which a plant is a tree, which a trail does not take (a tree's trunk stands, and trails go round it).
const TRAIL_TRODDEN_DRAW = 47; const TRAIL_TREE_M = 1.5;
// The noise stream of a plant's own draw of whether a tool's mark tore it out (`living_decided`).
const BLOW_TORN_DRAW = 48;
