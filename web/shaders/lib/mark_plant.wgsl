// The fire on a mark's plant (`living_decided`: its soot, whether it is dead and since when, `dead_word`, and its
// burning), each 0..1 (`decide`): a byte each of the marks' texture `marks_fire` as they are (cells.wgsl `mark_word`;
// the fourth byte holds the site of a living plant).
fn fire_shares(g: vec3f) -> vec4f { return vec4f(g.x, g.y, clamp(g.z, 0.0, 1.0), 0.0); }

// A living mark keeps its salt coast and exposed soil shares in four bits each. Both the box and
// the drawing choose the sprite from these same bits without reading the ground again per pixel.
fn site_byte(salt: f32, exposed: f32) -> f32 {
  let q = vec2u(round(clamp(vec2f(salt, exposed), vec2f(0.0), vec2f(1.0)) * LOOK_STEPS));
  return f32(q.x | (q.y << 4u)) / 255.0;
}

// The box plant q of lattice l covers about its foot, so a pixel outside it does not draw it (cover.wgsl `lattice`):
// its sprite with its lean and its shadow (models.wgsl `model_fit`, `model_plant`, `model_shadow`), within what a mark
// may reach (its lattice's reach each way, `cover.reach`, north also the rows its tallest plants stand in). Its extents
// west, east, north and south, each in steps of its cell's side over `BOX_STEPS`, rounded up, in six bits each (a reach
// of 2 cells and 3 rows is 60 steps), packed as one whole number under 2^24 (a 32-bit float holds it exactly).
fn mark_box(l: i32, q: Plant, fit: ModelFit, lie: f32) -> f32 {
  let g = cover.grid[l];
  let r = cover.reach[l].x;
  // Its clump's plants stand up to `spread` from its foot (models.wgsl `clump_one`).
  let body = fit.spread + 0.5 * fit.w + abs(q.lean.x) * fit.h;
  let peak = fit.h + clump_rise(fit.h, fit.k, q.up);
  var shadow_q = q;
  shadow_q.reach = max(q.reach - fit.spread, 0.0);
  var shadow_fit = fit;
  shadow_fit.h = peak;
  let c = model_cast(shadow_q, shadow_fit);
  let reach = cast_reach(c) * (1.0 + SHADOW_SOFT.y) + vec2f(fit.spread);
  let m = max(vec4f(max(body, reach.x), max(body, reach.x), max(peak + fit.spread, reach.y + MAP_VIEW.y * q.wades), max(reach.y, foot_rise(fit.s) * peak + fit.spread)), vec4f(lie));
  let steps = min(ceil(m / g.z * box_steps(l)), vec4f(r, r, r + g.w, r) * box_steps(l));
  return steps.x + 64.0 * (steps.y + 64.0 * (steps.z + 64.0 * steps.w));
}

// The plant at place z among the groups of kind `t` of the square at `sq` in cell k of lattice l (`decide`): at its
// place in the cell, of its size, its own random numbers and its colour's draw `tint` (`tint_draw`), no taller than the
// rows looked at let it stand; liquid `wades` m deep over its foot (0: on land).
fn mark_plant(l: i32, k: vec2f, sq: vec2i, t: i32, z: f32, tint: f32, wades: f32, site: f32) -> Plant {
  let g = cover.grid[l];
  let id = cover.base[l].xy + vec2i(k);
  let bits = u32(round(site * 255.0));
  return plant_of(l, sq, t, z, mark_foot(l, k), place(id, l).z, rand3(id, l + COVER_LATTICES), tint, (g.w + cover.reach[l].x) * g.z, wades, vec2f(f32(bits & 15u), f32(bits >> 4u)) / LOOK_STEPS);
}

// The living plant a mark `m` read from the marks' textures (`decided`) stands for in cell k of lattice l: its square, kind and place among the kind's
// groups (mark.wgsl `decide`), its colour draw and the liquid over its foot as the marks kept them.
fn marked_plant(l: i32, k: vec2f, m: Seen, site: f32) -> Plant {
  let kind = mark_kind(m);
  return mark_plant(l, k, kind.xy, kind.z, place_of(i32(m.code - 1u) % (GROUPS * PLACE_STEPS)), m.tint, m.depth, site);
}
// The square (column, row) and the kind (its column in the square's row of the kinds' table) of the living plant of
// mark `m` (mark.wgsl `decide`).
fn mark_kind(m: Seen) -> vec3i {
  let kd = i32(m.code - 1u) / (GROUPS * PLACE_STEPS);
  let s = kd / kinds_n();
  let n = i32(land.map.y);
  return vec3i(s % n, s / n, kd % kinds_n());
}

// Succulents grow in open deserts and on exposed shallow soils in drier warm country. The annual rain and tree
// cover are blended over the squares, while `exposed` is the plant foot's shallow-ground share. Shallow ground drains
// and dries quickly, so it can support succulents beyond the rainfall of a desert, but not in wet forest.
const DESERT_RAIN_M = vec2f(0.25, 0.5);
const EXPOSED_RAIN_M = vec2f(1.0, 1.8);
const DESERT_CROWNS = vec2f(0.1, 0.3);
fn annual_rain(at: vec2f) -> f32 { return blended(LAND_ICE, corners(at / land.map.x)).z; }
fn desert_share(at: vec2f, exposed: f32) -> f32 {
  let rain = annual_rain(at);
  let crowns = min(field_tap(at / (land.map.x * land.map.yz), STANDS).a, 1.0);
  let desert = 1.0 - smoothstep(DESERT_RAIN_M.x, DESERT_RAIN_M.y, rain);
  let shallow = exposed * (1.0 - smoothstep(EXPOSED_RAIN_M.x, EXPOSED_RAIN_M.y, rain));
  return max(desert, shallow) * (1.0 - smoothstep(DESERT_CROWNS.x, DESERT_CROWNS.y, crowns));
}

// A plant's colour lies between its kind's two (`plant_of`: a leaf turning in its season, `KindLook`) by its own draw
// `own`, `TINT_MIX` of it, mixed with a draw over patches `TINT_M` m across (`even_mix`): the crowns of a stand turn
// together in patches and groups, as the ground and the shelter they share time their season, not one by one as
// confetti; at the foot `at`, m from the map's corner. Even over 0..1, as the field's mean counts it (style.ts `seenFar`).
const TINT_M = 40.0; const TINT_MIX = 0.38; const TINT_STREAM = 260;
fn tint_draw(at: vec2f, own: f32) -> f32 { return even_mix(smoothstep(-EVEN_ONE, EVEN_ONE, noise_turned(at / TINT_M, TINT_STREAM)), own, TINT_MIX); }
