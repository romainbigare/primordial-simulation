// The fire on a mark's plant (`living_decided`: its soot, whether it is dead and since when, `dead_word`, and its
// burning), each 0..1 (`decide`): a byte each of the marks' texture `marks_fire` as they are (cells.wgsl `mark_word`;
// its fourth byte holds nothing).
fn fire_shares(g: vec3f) -> vec4f { return vec4f(g.x, g.y, clamp(g.z, 0.0, 1.0), 0.0); }

// The box plant q of lattice l covers about its foot, so a pixel outside it does not draw it (cover.wgsl `lattice`):
// its sprite with its lean and its shadow (models.wgsl `model_fit`, `model_plant`, `model_shadow`), within what a mark
// may reach (its lattice's reach each way, `cover.reach`, north also the rows its tallest plants stand in). Its extents
// west, east, north and south, each in steps of its cell's side over `BOX_STEPS`, rounded up, in six bits each (a reach
// of 2 cells and 3 rows is 60 steps), packed as one whole number under 2^24 (a 32-bit float holds it exactly).
fn mark_box(l: i32, q: Plant, lie: f32) -> f32 {
  let g = cover.grid[l];
  let r = cover.reach[l].x;
  let fit = model_fit(q);
  // Its clump's plants stand up to `spread` from its foot (models.wgsl `clump_one`).
  let body = fit.spread + 0.5 * fit.w + abs(q.lean.x) * fit.h;
  let c = model_cast(q, fit);
  let reach = cast_reach(c);
  let m = max(vec4f(body, max(body, min(reach.x + fit.spread, q.reach)), fit.h + fit.spread, max(reach.y, foot_rise(fit.s) * fit.h) + fit.spread), vec4f(lie));
  let steps = min(ceil(m / g.z * box_steps(l)), vec4f(r, r, r + g.w, r) * box_steps(l));
  return steps.x + 64.0 * (steps.y + 64.0 * (steps.z + 64.0 * steps.w));
}

// The plant at place z among the groups of kind `t` of the square at `sq` in cell k of lattice l (`decide`): at its
// place in the cell, of its size, its own random numbers and its colour's draw `tint` (`tint_draw`), no taller than the
// rows looked at let it stand; liquid `wades` m deep over its foot (0: on land).
fn mark_plant(l: i32, k: vec2f, sq: vec2i, t: i32, z: f32, tint: f32, wades: f32) -> Plant {
  let g = cover.grid[l];
  let id = cover.base[l].xy + vec2i(k);
  let salt = select(0.0, sea_share(cover.corner.xy + mark_foot(l, k)), wades > 0.0);
  return plant_of(l, sq, t, z, mark_foot(l, k), place(id, l).z, rand3(id, l + COVER_LATTICES), tint, (g.w + cover.reach[l].x) * g.z, wades, salt);
}

// The living plant a mark `m` read from the marks' textures (`decided`) stands for in cell k of lattice l: its square, kind and place among the kind's
// groups (mark.wgsl `decide`), its colour draw and the liquid over its foot as the marks kept them.
fn marked_plant(l: i32, k: vec2f, m: Seen) -> Plant {
  let kind = mark_kind(m);
  return mark_plant(l, k, kind.xy, kind.z, place_of(i32(m.code - 1u) % (GROUPS * PLACE_STEPS)), m.tint, m.depth);
}
// The square (column, row) and the kind (its column in the square's row of the kinds' table) of the living plant of
// mark `m` (mark.wgsl `decide`).
fn mark_kind(m: Seen) -> vec3i {
  let kd = i32(m.code - 1u) / (GROUPS * PLACE_STEPS);
  let s = kd / kinds_n();
  let n = i32(land.map.y);
  return vec3i(s % n, s / n, kd % kinds_n());
}

// How much of the four squares about `at` (m from the map's corner), blended, are sea (a sea's square: its air's fall
// is marked negative in the table, web/src/land.ts), 0..1: a tree that wades stands in salt water there, in fresh
// water elsewhere.
fn sea_share(at: vec2f) -> f32 {
  let cs = corners(at / land.map.x);
  var share = 0.0;
  for (var k = 0; k < 4; k++) { share += cs.w[k] * select(0.0, 1.0, cell(GROUND, cs.at[k]).z < 0.0); }
  return share;
}

// Succulent lands are dry and open: cacti and succulent shrublands stand where less than about 250 to 500 mm of rain
// falls a year (Whittaker 1975, the deserts and semi-deserts), and their woody plants close little of the ground. The
// ground at `at` (m from the map's corner) is so much a desert as its year's rain (the table's `LAND_ICE` plane, m,
// blended over the four squares about it) falls under `DESERT_RAIN_M`, m, and the share of it the trees' crowns cover
// (the cover field's `STANDS`, blended alike) under `DESERT_CROWNS`: a plant's own draw against it makes a band, not a line.
const DESERT_RAIN_M = vec2f(0.25, 0.5);
const DESERT_CROWNS = vec2f(0.1, 0.3);
fn desert_share(at: vec2f) -> f32 {
  let rain = blended(LAND_ICE, corners(at / land.map.x)).z;
  let crowns = min(field_tap(at / (land.map.x * land.map.yz), STANDS).a, 1.0);
  return (1.0 - smoothstep(DESERT_RAIN_M.x, DESERT_RAIN_M.y, rain)) * (1.0 - smoothstep(DESERT_CROWNS.x, DESERT_CROWNS.y, crowns));
}

// A plant's colour lies between its kind's two (`plant_of`: a leaf turning in its season, `KindLook`) by its own draw
// `own`, `TINT_MIX` of it, mixed with a draw over patches `TINT_M` m across (`even_mix`): the crowns of a stand turn
// together in patches and groups, as the ground and the shelter they share time their season, not one by one as
// confetti; at the foot `at`, m from the map's corner. Even over 0..1, as the field's mean counts it (style.ts `seenFar`).
const TINT_M = 40.0; const TINT_MIX = 0.15; const TINT_STREAM = 260;
fn tint_draw(at: vec2f, own: f32) -> f32 { return even_mix(smoothstep(-EVEN_ONE, EVEN_ONE, noise_turned(at / TINT_M, TINT_STREAM)), own, TINT_MIX); }
