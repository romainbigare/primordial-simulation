// What the ground at `at` leaves a plant: the depth of the liquid over its roots, m (land_state.wgsl `standing`: only the
// kinds that root through it stand), the depth of a flood's sheet over it, m (the plants
// stood there before it came: the core drowns them, and they wade in it till then), how
// saturated it is (land_soil.wgsl `saturated_at`: the law's strips), and how lush it is (lush.wgsl `lush_of`, on the tiles' ground and in its gullies
// as the ground under it draws them at the marks' size of a pixel, relief.wgsl; no relief finer than them); and the
// light the ground's colour takes there, as the live map lights it (live_map.wgsl): the sun's and the fill light's on
// its slope, with its relief at the marks' size of a pixel (style.wgsl `snow_lit` of bare ground, `relief_light`, `filled`), and
// what its colour on the screen is multiplied by (style.wgsl `dry_shade`). The plant standing there takes both, so the
// crowns drawn one by one are shaded as the field under them (cover.wgsl `plant`); a channel's riparian dark is not
// read here. The site byte records the influence of the sea and the exposure of thin soil.
// Room is the space for the feet of a clump beside the nearest bank, in metres.
struct Foot { room: f32, depth: f32, flood: f32, saturated: f32, lush: f32, lit: f32, shade: f32, site: f32 }
// The depth a plant at foot `f` stands in, m: its liquid's or its flood's, whichever is deeper; none under a film.
fn wading(f: Foot) -> f32 {
  let d = max(f.depth, f.flood);
  return select(0.0, d, d > FILM_M);
}
// A low, gentle coast behind the beach, fading inland with height above the water, m.
// Shallow soils store little water between rains. The saturated strips remove that signal.
// A passing shower can wet a rock garden without turning it into a marsh.
const SHORE_RISE_M = vec2f(2.0, 12.0); const THIN_SOIL_M = vec2f(0.15, 0.6);
// Roots stay outside both beds at a junction, even where a pool occupies only one side.
// Read the ragged bank at full detail, independent of the zoom that requested this plant.
fn bed_room(at: vec2f, g: Tiled) -> f32 {
  let c = channel_at(g, discharge_at(g, at));
  if (c.bed <= 0.0) { return NO_LIQUID_M; }
  let room = g.d - c.bed;
  if (room < RAG_MOST_M) { return min(room, g.d - channel_edges(c, 0.0).y); }
  return room;
}

fn root_room(at: vec2f, g: Tiled) -> f32 {
  var room = NO_LIQUID_M;
  if (g.channel.x >= 0) { room = bed_room(at, g); }
  if (g.second.z > 0.0) { room = min(room, bed_room(at, second_ground(g))); }
  // Along a shore the rise toward dry ground gives the span a clump can stand on.
  // Wetland kinds on the wet side are chosen by the depth their roots reach through.
  if (g.water.y > 0.0 && g.h > g.water.x) {
    room = min(room, (g.h - g.water.x) / max(length(g.slope), SHORE_RISE_LEAST));
  }
  return room;
}

fn foot(at: vec2f) -> Foot {
  let pixel = vec4f(pix_origin, pix_local);
  pix_origin = 1024.0 * floor(at / 1024.0);
  pix_local = at - pix_origin;
  let e = cover.seen.x;
  let lg = land_ground(at, e);
  let g = lg.g;
  let room = root_room(at, g);
  pix_origin = pixel.xy;
  pix_local = pixel.zw;
  let depth = standing(g);
  let sheet = flood_over(at, lg.tiled.h + lg.fine.h, length(lg.tiled.slope), FLOOD_PLANT_E);
  let fine = lg.fine;
  let lush = lush_of(g.twi, lg.tiled.slope, lg.place.n, -fine.knob.x, vec2f(fine.spur, fine.fold));
  let slope = g.slope;
  let k = EXAGGERATE * cover.seen.y;
  let knob = vec2f(fine.knob.x, fine.knob.y * e);
  let lit = filled(relief_light(snow_lit(sun_on(slope, k, cast_unlit(lg.laid.horizon, knob)), 0.0)), fill_shade(slope, k));
  let shade = dry_shade(length(slope) * cover.seen.y, lg.laid.horizon, knob, tone_of(lg.place.n), fine.fold, fine.rill);
  let sea = blended(SURFACE, corners(at / land.map.x)).w;
  let shore = (1.0 - ease(SHORE_RISE_M.x, SHORE_RISE_M.y, g.h - land.shows.z)) * (1.0 - ease(BEACH_SLOPE, ROCK_SLOPE, length(g.slope)));
  // Use the same latitude as the beach. A seasonal change in temperature never rerolls the trees.
  let salt = select(sea * shore, sea, depth > FILM_M) * tropics(land.sun.yz, at.y / (land.map.x * land.map.z));
  let saturated = saturated_of(g, at);
  let exposed = (1.0 - ease(THIN_SOIL_M.x, THIN_SOIL_M.y, lg.loose)) * (1.0 - saturated);
  return Foot(room, depth, flood_depth(sheet, g.h), saturated, lush, lit, shade, site_byte(salt, exposed));
}

// Of each of four kinds that stand in liquid as deep as `reach` m (canopy.ts: down to the core's `Cover::line`), 1 where
// it stands in liquid `depth` m deep (draw.wgsl `stands_in`), else 0.
fn stand_in(depth: f32, reach: vec4f) -> vec4f {
  return vec4f(stands_in(depth, reach.x), stands_in(depth, reach.y), stands_in(depth, reach.z), stands_in(depth, reach.w));
}

// The share of each kind that stands where its roots need `need` m of loose ground (0: its square's ground holds it
// everywhere, canopy.ts) and `loose` m lies (land_soil.wgsl `rooted`, over the field's span, cover_roots.wgsl `ROOTS_SOFT`).
fn holds(loose: f32, need: vec4f) -> vec4f {
  let s = ROOTS_SOFT * need;
  return select(vec4f(rooted(loose, need.x, s.x), rooted(loose, need.y, s.y), rooted(loose, need.z, s.z), rooted(loose, need.w, s.w)), vec4f(1.0), need <= vec4f(0.0));
}

// How dense the four kinds from 4q stand at a point of the square at c that is saturated by `saturated` (land.wgsl
// `saturated_at`), over their mean on its land: the core's split of each kind's plants between its land's saturated
// strips and its drier rest (view/src/stands.rs `dense`, canopy.ts), the strips' where the point is saturated, the
// rest's where it is dry, and between the two over the edge of the wet ground. The law knows no other place in a land.
fn dense_at(saturated: f32, c: vec2i, q: i32) -> vec4f {
  return mix(kind(rest_plane(q), c), kind(strips_plane(q), c), saturated);
}

// What the four kinds from 4q of square s count for at a foot of ground `f` where `loose` m of loose ground lies,
// `thick` times their mean (`marks_thick`): its share there (`patch_corners`), none for a kind of another patch of its cell's cover
// than the foot's (`cell_patch`), how dense each stands on that ground (`dense_at`), how much of it its roots
// hold and whether they reach through the liquid there (`stand_in`); or, not `exact`, the most they may count for
// there, before the ground is read (`pick_kind`; `thick` then the most it may be): the denser of the two grounds.
fn counts(square: vec2i, q: i32, thick: f32, f: Foot, loose: f32, exact: bool) -> vec4f {
  let here = select(vec4f(0.0), vec4f(1.0), kind(patch_plane(q), square) == vec4f(f32(cell_patch)));
  if (!exact) { return here * thick * max(kind(strips_plane(q), square), kind(rest_plane(q), square)); }
  return here * thick * dense_at(f.saturated, square, q) * holds(loose, kind(roots_plane(q), square)) * stand_in(f.depth, kind(reach_plane(q), square));
}

// The squares `cs` about the point `at` as their kinds count there: in a patch past the first of its cell's cover
// (`cell_patch`), that patch's square alone and whole (`patch_cell`), as a patch is its cell's alone; else as they are.
fn patch_corners(cs: Corners) -> Corners {
  if (cell_patch == 0) { return cs; }
  var out = cs;
  out.w = vec4f(0.0);
  for (var s = 0; s < rolled(4); s++) {
    if (all(cs.at[s] == patch_cell)) { out.w[s] = 1.0; break; }
  }
  return out;
}

// Where two plants would stand in one cell, one `h` m tall stands over one `under` m tall with this chance: a race whose
// rates go as their heights to the power `TALLER`, so the tallest plants take a lattice's cells and a much smaller
// kind fills only what they leave (a plant 1.5 times as tall wins 5 times in 6, one 3 times as tall 80 in 81), and
// two kinds of one height share them evenly.
const TALLER = 4.0;
fn over_one(h: f32, under: f32) -> f32 { return 1.0 / (1.0 + pow(max(under, 1e-6) / max(h, 1e-6), TALLER)); }
// The weights of a cell's plants are summed by height in bins `TALL_STEP` apart on a log scale from `TALL_LEAST` m;
// a bin d bins over another stands over it with chance `over_bins`(d) (`over_one`), all of it from `OVER_BINS` bins on.
const TALL_BINS = 24; const TALL_LEAST = 0.02; const TALL_STEP = 1.5; const OVER_BINS = 7;
fn tall_bin(h: f32) -> f32 { return clamp(log(max(h, 1e-6) / TALL_LEAST) / log(TALL_STEP), 0.0, f32(TALL_BINS - 1)); }
fn over_bins(d: i32) -> f32 { return 1.0 / (1.0 + pow(TALL_STEP, -TALLER * f32(d))); }
// Of a cell, the share a kind's taller neighbours leave it is counted at least this (all of it taken: its weight there
// is lost).
const FREE_LEAST = 0.05;
// The stream of a kind's draws for a cell, by its slot and square (`pick_kind`).
const RACE_STREAM = 175;

// The loose ground at the foot `at` (its squares `cs`) its plants' roots hold by (cover_roots.wgsl `rooted_loose`, of
// its depth with its patches, rock.wgsl `loose_seen`, as the bare bed is drawn), read only where a kind's roots may
// want more than lies there.
fn foot_loose(at: vec2f, cs: Corners) -> f32 {
  var deepest = 0.0;
  for (var s = 0; s < rolled(4); s++) {
    for (var q = 0; q < groups(); q++) {
      let needs = kind(roots_plane(q), cs.at[s]);
      deepest = max(deepest, max(max(needs.x, needs.y), max(needs.z, needs.w)));
    }
  }
  if (deepest <= 0.0) { return 0.0; }
  let mean = loose_at(sample_place(at, 0.0));
  return rooted_loose(loose_seen(at, mean, 0.0), mean);
}
