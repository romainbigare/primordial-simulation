// The two beds at a point. The deeper course supplies the sediment, shade and current.
struct Junction { profile: vec4f, down: vec2f, bank: f32, damp: f32 }
struct LandChannel { g: Tiled, q: f32, near: bool, next: Next, rock: vec2f, cobble: f32, ch: Channel, edges: vec2f, line: f32, other: Junction }

// The dried silt's colour (linear) and how much of the ground the freshest mud film hides.
const DRY_MUD_RGB = vec3f(0.37, 0.31, 0.24); const MUD_FILM = 0.45;

// The liquid at a point: a flood's sheet over the ground, the channel it swells, the state of the ground under all of it,
// what a flood left and the colour of the surface.
struct LandWater { sheet: f32, flooded: f32, flood_rim: f32, mouth: f32, ch: Channel, st: State, left: vec4f, surface: vec4f }

fn land_water(at: vec2f, e: f32, cs: Corners, lg: LandGround, lc: LandChannel) -> LandWater {
  let fine = lg.fine;
  // A flood's sheet lies over the banks; inside them the channel runs, swollen by the flood (land-flows.ts `layChannel`), and
  // its water is the channel's: the one drawer of the water in a channel, while a course runs and once it is laid.
  // (The sheet's level against the ground with all its relief, whatever the slope: its shore follows every bump.)
  let sheet = sheet_over(at, lg.tiled.h + fine.h, length(lg.tiled.slope), e);
  let flooded = ease(FILM_M, 4.0 * FILM_M, sheet);
  let flood_rim = flood_rise(length(lg.tiled.slope), e);
  let mouth = through_band(lg.g, e);
  let ch = lc.ch;
  let cut = shore_cut(lg.g, length(lg.tiled.slope), depth_in(lg.g, ch), e);
  let st = state_on(at, lg.g, cs, cut, vec3f(fine.drift.x, lg.tiled.slope + fine.drift.yz), gully_drift(fine.spur, fine.fold) + fine.rock_h, sheet);
  let surface = blended(SURFACE, cs);
  let left = sheet_left(at);
  return LandWater(sheet, flooded, flood_rim, mouth, ch, st, left, surface);
}

// The liquid standing at a point: its depth, what it carries, how turbid it is and its state.
fn liquid_spot(at: vec2f, w: LandWater) -> Spot {
  let st = w.st;
  var p: Spot;
  p.coast_exposure = 1.0; p.shell_reach = 0.0; p.wind_gap = 0.0; p.dead_wood = 0.0;
  // A film of liquid over the drawn ground is soaked ground, not water (`FILM_M`).
  p.depth = select(st.depth, 0.0, st.depth < FILM_M);
  // What standing liquid carries: its plumes' load (web/src/land.ts), in the Earth view in streaks (`PLUME_STREAK`).
  if (p.depth > 0.0) { p.load = plume_streaks(plume_at(at)); }
  // A surge's sheet is the land's own flood, not the sea's: thick with the mud it scoured (its load `land.reach.w`), and carries
  // it as load. (The silt its backwash carried out into the open liquid is the live layer's: moving_flood.wgsl.)
  let mark = w.left.w;
  // (Liquid that stands where a flood stood is turbid with its mud for weeks: `LAID_MUD` of the way to the sheet's own.)
  p.mud = max(sheet_mud(st.flood, max(st.depth, st.flood)), LAID_MUD * ease(LAID_MARK.x, LAID_MARK.y, mark));
  p.sea = w.surface.w * (1.0 - p.mud);
  p.over = st.over * (1.0 - p.mud);
  p.load = max(p.load, land.reach.w * p.mud);
  p.wet = st.wet;
  p.filled = st.filled;
  p.t = st.t;
  return p;
}

// The ground's frozen cover and the line its snow comes at, and its colour: soaked by a flood's sheet, sheened by what
// it laid, and its debris line.
fn wet_ground_spot(p0: Spot, at: vec2f, e: f32, lg: LandGround, w: LandWater) -> Spot {
  var p = p0;
  let st = w.st;
  let mark = w.left.w;
  // Liquid freezes as the cells' share says: a pond over; a surge's sheet does not freeze. The snow on dry ground comes
  // where the cells' line passes the ground's own (land_state.wgsl `snow_line_at`): the compose lays it.
  p.ice = snow_share(st.line) * select(1.0 - w.flooded, 1.0, st.depth > st.flood);
  p.snow_line = snow_line_at(at, e, st.line, st.cells_line, st.bares);
  p.ground = w.surface.xyz;
  // The debris line a flood left (core `flood`): piled wood and wrack, grey, over mud, in heaps along the limit of its run-up.
  let wrack = w.left.y;
  // (The ground beside a sheet, and the ground a flood left its mud on, is soaked dark, drying as the mud does.)
  if (st.depth <= 0.0) { p.ground *= vec3f(1.0) - SHEET_WET_DARK * max(ease(-max(SHEET_WET_M, FLOOD_HALO_PX * w.flood_rim), 0.0, w.sheet), mark); }
  if (st.depth <= 0.0 && mark > LAID_SHEEN.x) {
    let glossy = ease(-0.1, 0.5, noise(at / SHEEN_PATCH_M, NOISE_K + 164).x + 0.5 * noise(at / (0.23 * SHEEN_PATCH_M), NOISE_K + 165).x * shows_at(0.23 * SHEEN_PATCH_M, e));
    p.ground += SHEEN_RGB * glossy * ease(LAID_SHEEN.x, LAID_SHEEN.y, mark);
  }
  // The mud film the flood left, dark while wet and a pale silt as it dries, gone as it is (`Aftermath`'s mud).
  if (styled() && st.depth <= 0.0 && mark > 0.0) {
    p.ground = mix(p.ground, mix(DRY_MUD_RGB, MUD_DEEP, ease(0.2, 0.8, mark)), MUD_FILM * ease(0.0, 0.2, mark));
  }
  if (styled() && wrack > 0.0 && max(st.depth, st.flood) < FILM_M) {
    let debris = wrack_cover(wrack, at, e);
    if (debris > 0.0) { p.ground = mix(p.ground, wrack_colour(at, e), debris); }
  }
  return p;
}

// The colour of the bed under a point, read once where something below asks for it, and the ground colour it tints.
struct BedSeen { make: Make, made: bool, ground: vec3f }

// In the Earth view a thin soil shows the colour of the bed it is broken from (a residual soil, worldgen::terrain):
// the cells' soil is a mean over kilometres, the bed's make is the samples'.
fn soil_of_bed(ground: vec3f, at: vec2f, e: f32, lg: LandGround) -> BedSeen {
  var seen = BedSeen(Make(vec3f(0.0), vec3f(0.0)), false, ground);
  let loose = lg.loose;
  if (styled() && loose < SOIL_OF_BED_M) {
    seen.make = bed_make_at(at, lg.place.at, e, loose < SOIL_SMEAR_M); seen.made = true;
    let smear = ease(0.0, SOIL_SMEAR_M, loose);
    seen.ground = mix(ground, mix(seen.make.sharp, seen.make.soft, smear), SOIL_OF_BED * mix(1.0, SOIL_SMEARED, smear) * (1.0 - loose / SOIL_OF_BED_M));
  }
  return seen;
}

// The retained wind deposit and its local gradient from the same nine sample texels.
fn dune_sample(at: vec2f) -> vec3f {
  let scale = land.samples.xy / (land.map.x * land.map.yz);
  let spline = b_spline(at * scale - 0.5);
  let last = vec2i(land.samples.xy) - 1;
  var depth = 0.0;
  var gradient = vec2f(0.0);
  for (var n = 0; n < B_TAPS; n++) {
    let value = textureLoad(rock_field, clamp(b_texel(spline, n), vec2i(0), last), MAKE_PLANE, 0).w;
    depth += b_weight(spline, n) * value;
    gradient += b_weight_slope(spline, n) * value * scale;
  }
  return vec3f(depth, gradient);
}

// The ground's height, slope, shade, loose depth, grain and deposit at a point.
fn shading_spot(p0: Spot, at: vec2f, e: f32, cs: Corners, lg: LandGround, lush: f32) -> Spot {
  var p = p0;
  let look = earth.look;
  p.z = lg.g.h;
  p.rock_h = lg.fine.rock_h;
  p.slope = length(lg.g.slope) * look.x;
  p.shore_slope = length(lg.tiled.slope);
  p.shade = sun_on(lg.g.slope, EXAGGERATE * look.x, cast_unlit(lg.laid.horizon, vec2f(lg.fine.knob.x, lg.fine.knob.y * e)));
  p.fill = fill_shade(lg.g.slope, EXAGGERATE * look.x);

  p.loose = lg.loose;
  p.grain = grain_at(at, lg.place, e, blended(VIEW, cs).y, blended(GRAIN_SHIFT, cs).xy, lush);
  p.deposit = lg.laid.deposit;
  if (land.shows.w > 0.0) {
    if (land.shows.w > 1.0) {
      p.dune = min(samples_at(lg.place.at, MAKE_PLANE).w, lg.loose);
      p.dune_fossil = 1.0;
      let angle = land.shows.w - 2.0;
      p.dune_way = vec2f(cos(angle), sin(angle));
    } else if (shows_at(DUNE_RIPPLE_M, e) > 0.0) {
      let sample = dune_sample(lg.place.at);
      p.dune = min(sample.x, lg.loose);
      if (p.dune > DUNE_SKIN_M.x) {
        let fallback = -lg.tiled.slope;
        let direction = select(fallback, sample.yz, dot(sample.yz, sample.yz) > 1e-10);
        p.dune_way = direction / max(length(direction), 1e-6);
      }
    } else {
      p.dune = min(samples_at(lg.place.at, MAKE_PLANE).w, lg.loose);
    }
    p.dune_slope = lg.tiled.slope;
  }
  return p;
}

// The cover over a point: its plants, their canopy, what sheds, how they stand in liquid, and the bed bared.
fn cover_spot(p0: Spot, at: vec2f, e: f32, lg: LandGround, w: LandWater, shore_over: f32, lush: f32) -> Spot {
  var p = p0;
  var margin = vec2f(0.0);
  var stream = 211;
  if (styled()) {
    margin = vec2f(p.snow_line - w.st.cells_line, snow_share(w.st.cells_line));
    stream = scene_stream(215) & 255;
  }
  var cover_wind = vec2f(0.0);
  if (styled() && p.depth <= 0.0 && p.z - earth.view.z > ALPINE_FLOWER_HEIGHT.x && lg.loose_mean < ALPINE_STREAK_SOIL.y) {
    cover_wind = wind_at(at);
    let dry = ease(0.0, ALPINE_STREAK_SOIL.x, lg.loose_mean)
      * (1.0 - ease(ALPINE_STREAK_SOIL.x, ALPINE_STREAK_SOIL.y, lg.loose_mean))
      * (1.0 - max(soaked(p), marsh_of(p)))
      * (1.0 - ease(ALPINE_STREAK_SLOPE.x, ALPINE_STREAK_SLOPE.y, length(lg.g.slope)))
      * ease(ALPINE_STREAK_SHOULDER.x, ALPINE_STREAK_SHOULDER.y, lg.fine.spur)
      * ease(ALPINE_STREAK_FOLD.x, ALPINE_STREAK_FOLD.y, lg.fine.fold);
    if (dry > 0.0 && length(cover_wind) >= COMPOSE_WIND_MIN_M_S && e < LANDSCAPE_CELL_M) {
      let group = landscape_anchor(at, e);
      p.wind_gap = dry * composition_wind(group, at, cover_wind, stream + 7);
    }
  }
  p.fetch = lg.g.water.z;
  let waves = waves_of(p.sea, p.fetch);
  // Waves sort the coarse fraction of marine deposits above the swash.
  // A delta's fines and the flood plain beyond the wash retain their colour.
  let sorted = p.sea * sandy_of(p.grain);
  let reach = earth.look.z * (1.0 - laid_share(p) * (1.0 - sorted));
  // The lowest basin can lie below the local sea. Use the same height
  // above the water as the deposits and swash, including on the wet bed.
  p.sand = beach(p.sea, over_level(p), p.over, p.shore_slope, p.loose, reach, waves);
  // The visible water ends at FILM_M. Continue the wash from that line
  // across the film instead of giving every point in it the same foam.
  let above = w.st.over + max(0.0, FILM_M - w.st.depth);
  p.swash = swash_of(above, waves, p.shore_slope, at, e);
  p.tuft_site = tuft_site(p, margin.x);
  let cf = cover_field(at, e, Beneath(max(soaked(p), marsh_of(p)), shore_over, lg.g.slope, p.depth, lg.loose, lg.loose_mean, fwidth(lg.loose), lush, p.z - earth.view.z, margin, vec2f(lg.fine.spur, lg.fine.fold), cover_wind, stream, styled(), p.tuft_site.x * p.tuft_site.y));
  p.cover = cf.cover;
  p.alpine_living = cf.alpine_living;
  p.canopy = cf.canopy;
  // The stand's shading in cf.canopy already accounts for stems laid down by a flood.
  p.wet_forest = clamp(cf.forest.y, 0.0, 1.0);
  p.far = cf.far;
  p.shed = cf.shed;
  p.needle = cf.forest.x;
  p.wading = cf.wet.x;
  p.reach = cf.wet.y;
  // Herbs that stand in liquid deeper than they are tall float their leaves on it (afloat.wgsl), where their roots
  // reach (draw.wgsl `stands_in`): over the share of the ground they cover.
  p.pads = cf.herbs * ease(cf.wet.w, FLOAT_TALL * cf.wet.w, p.depth) * stands_in(p.depth, cf.wet.z);
  // The sample's loose depth is a mean: steep alpine spurs expose bed through a thin mantle while their clefts
  // retain it. Use the same filtered gully crests as the rock relief, without changing the depth roots read.
  let shore_height = min(p.over, max(lg.tiled.h - land.shows.z, 0.0));
  let outcrop = alpine_detail(lg.tiled.h, land.shows.z, e) * ease(0.2, 0.7, length(lg.tiled.slope))
    * (1.0 - ease(0.2, 2.0, lg.loose)) * ease(0.48, 0.72, lg.fine.spur)
    * ease(CALM_SHORE_M.x, CALM_SHORE_M.y, shore_height) * select(1.0, 0.0, p.depth > 0.0);
  p.rock = max(lg.bare, select(0.0, outcrop, styled()));
  p.bed = vec3f(0.0);
  p.low = cf.low;
  return p;
}

// A spot with the stones its channel moves, and what grows along the channel.
struct Stones { p: Spot, moved: f32, fall: f32 }

// A pass's own rock texel holds its nominal half-bed width and drainage step.
// Both the anchor and its trailing fragments stay inside that sample. No read of
// a neighbouring plate or of a zoom-dependent nearest channel sets the anchor.
// A pass opens into a flared bed. Put the head below its lip, one full
// nominal bed width to one side. Reserve room for the whole group and
// a clear margin on the bank. The channel shading radius is narrower than
// the dry bank, so test the pass’s own flow at the anchor.
const OUTLET_INSET_M = 4.0; const OUTLET_GROUP_REACH_M = 6.0; const OUTLET_VISIBLE_M = 5.0;
const OUTLET_DOWN_SAMPLE = 0.2; const OUTLET_FLARE = 2.0;
fn outlet_group(p0: Spot, g: Tiled, lc: LandChannel) -> Spot {
  var p = p0;
  p.outlet_offset = vec2f(0.0);
  if (speck_unseen(OUTLET_VISIBLE_M) || p.depth > 0.0 || g.channel.x < 0) { return p; }
  let at = pix_origin + pix_local;
  let sample_m = land.map.x * land.map.yz / land.samples.xy;
  let pass_at = vec2i(floor(at / sample_m));
  let word = rock_link_word(pass_at);
  let digit = word / OUTLET_LINK_BASE;
  let code = (word % OUTLET_LINK_BASE) % LINK_UP;
  if (digit <= 0 || code <= 0) { return p; }
  let width = f32(digit - 1) * OUTLET_WIDTH_STEP_M;
  let step = (code - 1) % 8 + 1;
  let n = select(step, step - 1, step <= 4);
  let down = normalize(vec2f(vec2i(n % 3, n / 3) - 1));
  let across = vec2f(-down.y, down.x);
  let bank = across * (OUTLET_FLARE * width + OUTLET_INSET_M + OUTLET_GROUP_REACH_M) + down * OUTLET_DOWN_SAMPLE * sample_m;
  if (any(abs(bank) + OUTLET_GROUP_REACH_M > 0.5 * sample_m)) { return p; }
  let anchor = (vec2f(pass_at) + 0.5) * sample_m + bank;
  let offset = at - anchor;
  if (dot(offset, offset) > OUTLET_GROUP_REACH_M * OUTLET_GROUP_REACH_M) { return p; }
  if (discharge_through(pass_at, anchor) <= 0.0) { return p; }
  // Leave the current water and a second channel's thread clear.
  let clear = abs(g.sd - lc.ch.middle) > max(lc.edges.x, lc.line) + 1.0;
  let other = lc.other.profile;
  let other_clear = other.w <= 0.0 || other.y > other.x + 1.0;
  if (clear && other_clear) { p.stone_group = vec4f(down, 0.0, 1.0); p.outlet_offset = offset; }
  return p;
}

// Its channel's stones (`stony`), and the scree's place below the bed that sheds it: where the loose ground deepens
// down the slope. The largest stone the channel moves and its reach's slope grow evenly along it.
fn channel_stones(p0: Spot, lg: LandGround, lc: LandChannel, w: LandWater) -> Stones {
  var p = p0;
  let g = lg.g;
  // (No bed takes `BED_PX` pixels and no stone shows in a draw from far (draw.wgsl `least_e`): neither is read there.)
  var moved = 0.0;
  var fall = 0.0;
  var cobble = COBBLE_M;
  if (lc.near && w.ch.bed > 0.0 && !bed_unseen()) {
    moved = lc.rock.x;
    fall = lc.rock.y;
    p.moved = moved;
    cobble = max(STONE_SEEN * lc.cobble, COBBLE_M);
  }
  let deepens = vec2f(dpdx(lg.loose), rows_down() * dpdy(lg.loose));
  p.stone_group = vec4f(0.0);
  if (!thing_unseen(STONE_MOST_M)) {
    p = stony(p, g, w.ch, lc.q, moved, cobble, mouth_cuts(w.mouth));
    p.below = mix(BELOW_LEAST, 1.0, 0.5 - 0.5 * dot(deepens, g.slope) / max(length(deepens) * length(g.slope), 1e-9));

  }
  p = outlet_group(p, g, lc);
  return Stones(p, moved, fall);
}

// Bounded local coastal openness: two heights along each of eight directions.
// Land at either sample limits its direction. The terrain's sample heights are read
// linearly so moving over sample boundaries does not make the shore flicker.
// This is a short-range obstruction proxy, not a full wind or wave forecast.
const COAST_NEAR_M = 250.0; const COAST_FAR_M = 2000.0;
const COAST_HEIGHT_M = 3.0; const COAST_ZONE_M = vec2f(3.0, 6.0);
const COAST_DIAGONAL = 0.70710678; const COAST_NEAR_WEIGHT = 0.6;
const COAST_OPEN_NORMAL = 0.25;
fn coast_open_at(at: vec2f) -> f32 {
  let extent = land.map.x * land.map.yz;
  let outside = max(max(-at.x, at.x - extent.x), max(-at.y, at.y - extent.y));
  let edge_width = max(extent.x / land.samples.x, extent.y / land.samples.y);
  if (outside >= edge_width) { return 1.0; }
  let half_texel = 0.5 / land.samples.xy;
  let uv = clamp(at / extent, half_texel, vec2f(1.0) - half_texel);
  let h = textureSampleLevel(rock_field, detail_sampler, uv, LAID_PLANE, 0.0).y;
  let open = 1.0 - ease(-COAST_HEIGHT_M, 0.0, h - earth.view.z);
  return mix(open, 1.0, ease(0.0, edge_width, outside));
}
// Require a nearby low sample for shell sand. A level dry plain can sit just above
// sea level for kilometres without the wash ever reaching its interior.
const SHELL_NEAR_RAYS = 1.5;
fn coast_openness(at: vec2f) -> vec2f {
  let ways = array<vec2f, 8>(vec2f(1.0, 0.0), vec2f(COAST_DIAGONAL, COAST_DIAGONAL), vec2f(0.0, 1.0),
    vec2f(-COAST_DIAGONAL, COAST_DIAGONAL), vec2f(-1.0, 0.0), vec2f(-COAST_DIAGONAL, -COAST_DIAGONAL),
    vec2f(0.0, -1.0), vec2f(COAST_DIAGONAL, -COAST_DIAGONAL));
  var open = 0.0; var shore = 0.0;
  for (var i = 0; i < 8; i++) {
    let near = coast_open_at(at + COAST_NEAR_M * ways[i]);
    let far = coast_open_at(at + COAST_FAR_M * ways[i]);
    shore += near;
    open += near * (COAST_NEAR_WEIGHT + (1.0 - COAST_NEAR_WEIGHT) * far);
  }
  // An open straight shore has land behind it and open water in front.
  return vec2f(clamp(open * COAST_OPEN_NORMAL, 0.0, 1.0), ease(0.0, SHELL_NEAR_RAYS, shore));
}

// The bed's colour where it shows or stones of it lie, and the shore's waves, sand and swash.
fn bed_and_shore(p0: Spot, at: vec2f, e: f32, lg: LandGround, w: LandWater, seen: ptr<function, BedSeen>) -> Spot {
  var p = p0;
  var make = (*seen).make;
  var made = (*seen).made;
  let loose = lg.loose;
  // The bed's colour where it shows or stones of it lie: a channel's, and the scree's and the lag's on thin loose
  // ground.
  let alpine_scree = alpine_detail(p.z, earth.view.z, e) > 0.0 && length(lg.g.slope) > SCREE_FROM && loose < ALPINE_SCREE_LOOSE_M;
  let stones_of_bed = loose < max(SCREE_LOOSE_M, PAVEMENT_LOOSE_M) || alpine_scree;
  if (p.rock > 0.0 || p.stony > 0.0 || stones_of_bed) {
    if (!made) { make = bed_make_at(at, lg.place.at, e, loose < SOIL_SMEAR_M); made = true; }
    p.bed = make.sharp;
  }
  // Only the immediate sea edge pays for the local obstruction probe.
  let coast_near = 1.0 - ease(COAST_ZONE_M.x, COAST_ZONE_M.y, max(p.depth, over_level(p)));
  if (styled() && p.sand > 0.0 && p.sea > 0.0 && coast_near > 0.0) {
    let access = coast_openness(at);
    p.coast_exposure = mix(1.0, access.x, coast_near * p.sea);
    p.shell_reach = access.y * coast_near;
  }
  // A beach of pebbles takes their colour from the bed they are worn from (colour_spot.wgsl `shore_grain`).
  if (p.sand > 0.0 && p.rock <= 0.0 && p.stony <= 0.0 && !stones_of_bed) {
    if (!made) { make = bed_make_at(at, lg.place.at, e, loose < SOIL_SMEAR_M); made = true; }
    p.bed = make.sharp;
  }
  // The channel needs the soft blend of exactly these nine samples.
  (*seen).make = make;
  (*seen).made = made;
  return p;
}

// Where the spot lies and the relief's marks on it; a river's own fields are zero until `river_spots` fills them.
fn place_spot(p0: Spot, at: vec2f, e: f32, lg: LandGround) -> Spot {
  var p = p0;
  let fine = lg.fine;
  p.river = 0.0;
  p.landscape_clear = 1.0;
  p.river_depth = 0.0;
  p.mouth = 0.0;
  p.at = at;
  p.place = lg.place.at;
  p.place_n = lg.place.n;
  p.e = e;
  p.hollow = fine.hollow;
  p.hollow_d = vec2f(dpdx(fine.hollow), rows_down() * dpdy(fine.hollow));
  p.basin = fine.basin;
  p.wash = fine.wash;
  return p;
}

fn land_spots(at: vec2f, e: f32) -> Spots {
  let cs = corners(at / land.map.x);
  var lg = land_ground(at, e);
  let lc = land_channel(at, e, lg.g);
  let g = lc.g;
  lg.g = g;
  lg.reach = g.channel;
  let w = land_water(at, e, cs, lg, lc);
  let ch = w.ch;
  var p = liquid_spot(at, w);
  p = wet_ground_spot(p, at, e, lg, w);
  var bed = soil_of_bed(p.ground, at, e, lg);
  p.ground = bed.ground;
  // How lush the ground is (lush.wgsl `lush_of`): on the tiles' slope and in its gullies, as the marks read it, and
  // lower in the hollows of its relief's noise.
  let lush = lush_of(g.twi, lg.tiled.slope, lg.place.n, -lg.fine.knob.x, vec2f(lg.fine.spur, lg.fine.fold));
  p = shading_spot(p, at, e, cs, lg, lush);
  // The height over the nearest water, standing or running: a channel's banks rise from its edge.
  let fringe = ease(FRINGE_PX.x * e, FRINGE_PX.y * e, 2.0 * ch.water);
  let shore_over = over_water(g, ch, p.over, fringe);
  p = cover_spot(p, at, e, lg, w, shore_over, lush);
  let stones = channel_stones(p, lg, lc, w);
  p = bed_and_shore(stones.p, at, e, lg, w, &bed);
  p = place_spot(p, at, e, lg);
  // The depth less the film, signed (under the ground drawn: minus its height over the level, as the share of the point
  // that is the ponds' weighs it), over the depth's change across a pixel.
  let signed = w.st.depth - min(w.st.over, NO_LIQUID_M) * g.water.y - FILM_M;
  // Even at maximum zoom a wet contact has a physical width. The
  // pixel footprint takes over in the distance without moving the edge.
  let pixel = max(length(g.slope) * g.water.y, SHORE_RISE_LEAST) * e;
  let contact = min(SHORE_WET_M.y, SHORE_WET_M.x * max(p.shore_slope, SHORE_WET_MIN_GRADE)) * g.water.y;
  let footprint = select(pixel, max(pixel, contact), styled());
  let pool = select(0.0, tent(signed / footprint), g.water.y > 0.0);
  // The marks of fire on dry ground: its burn scars and the plants they took (burn.wgsl).
  p = burnt_spot(trodden(p));
  // (A tool's marks last: they take the specks of the dead trees seen from afar with the rest of the cover.)
  p = blown(p);
  let out = Spots(p, p, 0.0, pool, vec3f(0.0), vec2f(0.0), vec2f(0.0), 0.0, lg.laid.horizon, vec2f(lg.fine.knob.x, lg.fine.knob.y * e), tone_of(lg.place.n), lg.fine.fold, lg.fine.rill, 0.0, vec2f(0.0));
  return rivers_on(out, lg, lc, w, shore_over, stones, at, e, bed);
}
