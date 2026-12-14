// What `land_spots` reads of the ground at a point before it looks at water or cover: the tiles' ground with the relief
// finer than they are added to its height and slope, the loose ground, the bed it bares and what the liquid laid.
struct LandGround { g: Tiled, tiled: Tiled, place: Place, loose_mean: f32, loose: f32, bare: f32, laid: Laid, reach: vec2i, fine: Relief }

fn land_ground(at: vec2f, e: f32) -> LandGround {
  var g = ground_at(at, true);
  // The place the samples' fields are read at (rock.wgsl `sample_place`).
  let place = sample_place(at, e);
  // The loose ground with its patches, the bed it bares, what the liquid laid on it, the channel's sample and
  // discharge, and the relief finer than the tiles (relief.wgsl), which moves the ground's height and slope: the
  // shading's normal and the fine line of a shore.
  let loose_mean = loose_at(place);
  let loose = loose_seen(at, loose_mean, e);
  let bare = bed_shows(loose);
  var laid = laid_at(place);
  let reach = g.channel;
  var fine = relief(e, GullyGround(g.slope, bare, loose, laid.deposit.x, g.twi, min(g.h - earth.view.z, over_ponds(g, 0.0))));
  // The marks of the small god tools (blows.wgsl) are relief too: their height and slope are added to the ground's fine relief, their self-shade to its horizon.
  if (blow_count() > 0) {
    let blow = blows_relief(pix_origin, pix_local, e);
    fine.h += blow.h;
    fine.slope += blow.slope;
    fine.knob = vec2f(fine.knob.x + blow.h, length(vec2f(fine.knob.y, length(blow.slope))));
    laid.horizon = max(laid.horizon, blow.horizon);
  }
  // The waves' swash follows the shore as the tiles draw it: the relief's bumps would break its line into specks.
  let tiled = g;
  // The relief moves the ground's height as much as the ground drawn is steep (`RELIEF_EDGE_SLOPE`): on a flat shore a
  // bump of a few decimetres would move the water's edge by tens of metres into a fringe of puddles.
  g.h += fine.h * ease(0.0, RELIEF_EDGE_SLOPE, length(g.slope)) * (1.0 - ease(0.0, RELIEF_UNDER_M, standing(g)));
  if (tiled.water.y > 0.0 && tiled.h > tiled.water.x) { g.h = max(g.h, tiled.h - RELIEF_DIP_M); }
  g.slope += fine.slope;
  return LandGround(g, tiled, place, loose_mean, loose, bare, laid, reach, fine);
}

// The channel through a point: its discharge and banks, and the neighbour sample it grows toward.
struct LandChannel { q: f32, banks: f32, near: bool, next: Next, grows_short: vec2f }

fn land_channel(at: vec2f, e: f32, lg: LandGround) -> LandChannel {
  // Its channel: what runs through it and the largest stone it moves, each grown evenly along it (rock.wgsl
  // `next_along`).
  var q = discharge_through(lg.reach);
  // (Its change across a pixel taken the short way round the length the place along is kept modulo.)
  let grows = vec2f(dpdx(lg.g.along), rows_down() * dpdy(lg.g.along));
  let grows_short = grows - land.reach.x * round(grows / land.reach.x);
  var next = Next(lg.reach, 0.0);
  // (Most points that hold a channel lie far from its line, in its reach alone: there its own sample's discharge says
  // enough, and what grows along it, its stones and its neighbour's are read within `CHANNEL_NEAR` of its line.)
  var banks = banks_of(q);
  let near = lg.g.d < max(CHANNEL_NEAR * banks, line_most(e)) + 2.0 * e;
  if (near) {
    next = next_along(lg.reach, at);
    q = mix(q, discharge_through(next.s), next.share);
    banks = banks_of(q);
  }
  return LandChannel(q, banks, near, next, grows_short);
}

// The liquid at a point: a flood's sheet over the ground, the channel it swells, the state of the ground under all of it,
// what a flood left and the colour of the surface.
struct LandWater { sheet: f32, flooded: f32, flood_rim: f32, mouth: f32, ch: Channel, st: State, left: vec4f, surface: vec4f }

fn land_water(at: vec2f, e: f32, cs: Corners, lg: LandGround, lc: LandChannel) -> LandWater {
  let fine = lg.fine;
  // A flood's sheet lies over the banks; inside them the channel runs, swollen by the flood (land-flows.ts `layChannels`), and
  // its water is the channel's: the one drawer of the water in a channel, while a course runs and once it is laid.
  // (The sheet's level against the ground with all its relief, whatever the slope: its shore follows every bump.)
  let sheet = flood_over(at, lg.tiled.h + fine.h, length(lg.tiled.slope), e);
  let flooded = ease(FILM_M, 4.0 * FILM_M, sheet);
  let flood_rim = flood_rise(length(lg.tiled.slope), e);
  let mouth = through_band(lg.g, e);
  let ch = channel_of(lg.g, lc.q, lc.banks, mouth);
  let st = state_on(at, lg.g, cs, depth_in(lg.g, ch), vec3f(fine.drift.x, lg.tiled.slope + fine.drift.yz), gully_drift(fine.spur, fine.fold), sheet);
  let surface = blended(SURFACE, cs);
  let left = flood_at(at);
  return LandWater(sheet, flooded, flood_rim, mouth, ch, st, left, surface);
}

// The liquid standing at a point: its depth, what it carries, how turbid it is and its state.
fn liquid_spot(at: vec2f, w: LandWater) -> Spot {
  let st = w.st;
  var p: Spot;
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

// The snow on the ground and its colour: soaked by a flood's sheet, sheened by what it laid, and its debris line.
fn wet_ground_spot(p0: Spot, at: vec2f, e: f32, lg: LandGround, w: LandWater) -> Spot {
  var p = p0;
  let st = w.st;
  let mark = w.left.w;
  // The cells' snow placed where the ground holds it (`snow_at`); on standing liquid, the cells' share.
  // (The line's zone is as wide as the cells' share moves it across a pixel: the ground's own index changes at the
  // scale of the forms the snow lies by, down to a few metres, and its change across a pixel's block of four would draw
  // the blocks. Its edge is eased over the index's change across the pixel by those forms' slope, `bares_grain`, worked
  // out, not taken from the block.)
  // (A pond freezes over as the cells' share says; a surge's sheet does not freeze, its water melts the snow it covers.)
  let snow_x = snow_past(st.snow, st.bares);
  let ponded = st.depth > st.flood;
  p.snow = select(snow_at(at, e, st.snow, snow_x, fwidth(snow_past(st.snow, 0.0)), bares_grain(lg.fine.drift.w * e)) * (1.0 - w.flooded), st.snow, ponded);
  p.ground = w.surface.xyz;
  // The debris line a flood left (core `flood`): piled wood and wrack, grey, over mud, in heaps along the limit of its run-up.
  let wrack = w.left.y;
  // (The ground beside a sheet, and all the ground a flood covered and left, its mark, is soaked dark.)
  if (st.depth <= 0.0) { p.ground *= vec3f(1.0) - SHEET_WET_DARK * max(ease(-max(SHEET_WET_M, FLOOD_HALO_PX * w.flood_rim), 0.0, w.sheet), mark); }
  if (st.depth <= 0.0 && mark > LAID_SHEEN.x) {
    let glossy = ease(-0.1, 0.5, noise(at / SHEEN_PATCH_M, NOISE_K + 164).x + 0.5 * noise(at / (0.23 * SHEEN_PATCH_M), NOISE_K + 165).x * shows_at(0.23 * SHEEN_PATCH_M, e));
    p.ground += SHEEN_RGB * glossy * ease(LAID_SHEEN.x, LAID_SHEEN.y, mark);
  }
  if (wrack > 0.0 && st.depth <= 0.0) { p.ground = mix(p.ground, wrack_colour(at, e), wrack_cover(wrack, at, e)); }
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

// The ground's height, slope, shade, loose depth, grain and deposit at a point.
fn shading_spot(p0: Spot, at: vec2f, e: f32, cs: Corners, lg: LandGround, lush: f32) -> Spot {
  var p = p0;
  let look = earth.look;
  p.z = lg.g.h;
  p.slope = length(lg.g.slope) * look.x;
  p.shade = sun_on(lg.g.slope, EXAGGERATE * look.x, cast_unlit(lg.laid.horizon, vec2f(lg.fine.knob.x, lg.fine.knob.y * e)));
  p.fill = fill_shade(lg.g.slope, EXAGGERATE * look.x);

  p.loose = lg.loose;
  p.grain = grain_at(at, lg.place, e, blended(VIEW, cs).y, blended(GRAIN_SHIFT, cs).xy, lush);
  p.deposit = lg.laid.deposit;
  return p;
}

// The cover over a point: its plants, their canopy, what sheds, how they stand in liquid, and the bed bared.
fn cover_spot(p0: Spot, at: vec2f, e: f32, lg: LandGround, w: LandWater, shore_over: f32, lush: f32) -> Spot {
  var p = p0;
  let cf = cover_field(at, e, Beneath(max(soaked(p), marsh_of(p)), shore_over, lg.g.slope, p.depth, lg.loose, lg.loose_mean, fwidth(lg.loose), p.snow, w.st.snow_m, lush));
  p.cover = cf.cover;
  p.canopy = cf.canopy;
  p.shed = cf.shed;
  p.wading = cf.wet.x;
  p.reach = cf.wet.y;
  // Herbs that stand in liquid deeper than they are tall float their leaves on it (afloat.wgsl), where their roots
  // reach (draw.wgsl `stands_in`): over the share of the ground they cover.
  p.pads = cf.herbs * ease(cf.wet.w, FLOAT_TALL * cf.wet.w, p.depth) * stands_in(p.depth, cf.wet.z);
  p.rock = lg.bare;
  p.bed = vec3f(0.0);
  p.low = cf.low;
  return p;
}

// A spot with the stones its channel moves, and what grows along the channel.
struct Stones { p: Spot, moved: f32, fall: f32 }

// Its channel's stones (`stony`), and the scree's place below the bed that sheds it: where the loose ground deepens
// down the slope. The largest stone the channel moves and its reach's slope grow evenly along it.
fn channel_stones(p0: Spot, lg: LandGround, lc: LandChannel, w: LandWater) -> Stones {
  var p = p0;
  let g = lg.g;
  // (No bed takes `BED_PX` pixels and no stone shows in a draw from far (draw.wgsl `least_e`): neither is read there.)
  var moved = 0.0;
  var fall = 0.0;
  var cobble = COBBLE_M;
  if (lc.near && w.ch.bed > 0.0 && BED_PX * least_e() < BED_MOST_M) {
    let own = stone_and_fall(lg.reach);
    let grown = mix(own, stone_and_fall(lc.next.s), lc.next.share);
    moved = grown.x;
    fall = grown.y;
    p.moved = moved;
    cobble = max(STONE_SEEN * own.x, COBBLE_M);
  }
  let deepens = vec2f(dpdx(lg.loose), rows_down() * dpdy(lg.loose));
  if (!unseen(STONE_MOST_M / THING_PX.x)) {
    p = stony(p, g, w.ch, lc.q, moved, cobble);
    p.below = mix(BELOW_LEAST, 1.0, 0.5 - 0.5 * dot(deepens, g.slope) / max(length(deepens) * length(g.slope), 1e-9));
  }
  return Stones(p, moved, fall);
}

// The bed's colour where it shows or stones of it lie, and the shore's waves, sand and swash.
fn bed_and_shore(p0: Spot, at: vec2f, e: f32, lg: LandGround, w: LandWater, seen: BedSeen) -> Spot {
  var p = p0;
  let look = earth.look;
  var make = seen.make;
  var made = seen.made;
  let loose = lg.loose;
  p.snow_m = w.st.snow_m;
  // The bed's colour where it shows or stones of it lie: a channel's, and the scree's and the lag's on thin loose
  // ground.
  let stones_of_bed = loose < max(SCREE_LOOSE_M, PAVEMENT_LOOSE_M);
  if (p.rock > 0.0 || p.stony > 0.0 || stones_of_bed) {
    if (!made) { make = bed_make_at(at, lg.place.at, e, loose < SOIL_SMEAR_M); made = true; }
    p.bed = make.sharp;
  }
  p.fetch = lg.g.water.z;
  let waves = waves_of(p.sea, p.fetch);
  // On a deposit (colour_spot.wgsl `laid_share`) the waves sort sand up their storms' swash alone: past it lies what the
  // floods laid, a delta's top or a flood plain, not a beach.
  p.sand = beach(p.sea, lg.g.h - earth.view.z, p.over, length(lg.g.slope), p.loose, look.z * (1.0 - laid_share(p)), waves);
  p.swash = swash_of(over_ponds(lg.tiled, 0.0), waves, length(lg.tiled.slope), at, e, p.snow);
  // A beach of pebbles takes their colour from the bed they are worn from (colour_spot.wgsl `shore_grain`).
  if (p.sand > 0.0 && p.rock <= 0.0 && p.stony <= 0.0 && !stones_of_bed) {
    if (!made) { make = bed_make_at(at, lg.place.at, e, loose < SOIL_SMEAR_M); }
    p.bed = make.sharp;
  }
  return p;
}

// Where the spot lies and the relief's marks on it; a river's own fields are zero until `river_spots` fills them.
fn place_spot(p0: Spot, at: vec2f, e: f32, lg: LandGround) -> Spot {
  var p = p0;
  let fine = lg.fine;
  p.river = 0.0;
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
  let lg = land_ground(at, e);
  let g = lg.g;
  let lc = land_channel(at, e, lg);
  let w = land_water(at, e, cs, lg, lc);
  let ch = w.ch;
  var p = liquid_spot(at, w);
  p = wet_ground_spot(p, at, e, lg, w);
  let bed = soil_of_bed(p.ground, at, e, lg);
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
  p = bed_and_shore(stones.p, at, e, lg, w, bed);
  p = place_spot(p, at, e, lg);
  // The depth less the film, signed (under the ground drawn: minus its height over the level, as the share of the point
  // that is the ponds' weighs it), over the depth's change across a pixel.
  let signed = w.st.depth - min(w.st.over, NO_LIQUID_M) * g.water.y - FILM_M;
  let pool = select(0.0, tent(signed / (max(length(g.slope) * g.water.y, SHORE_RISE_LEAST) * e)), g.water.y > 0.0);
  // The marks of fire on dry ground: its burn scars and the plants they took (burn.wgsl).
  p = burnt_spot(trodden(p));
  // (A tool's marks last: they take the specks of the dead trees seen from afar with the rest of the cover.)
  p = blown(p);
  var out = Spots(p, p, 0.0, pool, vec3f(0.0), vec2f(0.0), vec2f(0.0), 0.0, lg.laid.horizon, vec2f(lg.fine.knob.x, lg.fine.knob.y * e), tone_of(lg.place.n), lg.fine.fold, lg.fine.rill, 0.0);
  if (p.depth <= 0.0) { out.damp = riparian(g, ch, line_of(lc.q, e), e); }
  // A channel is drawn on the land and through the band of shallows of the liquid it runs into, no farther.
  if (ch.water <= 0.0 || w.mouth >= 1.0) { return out; }
  if (p.depth <= 0.0) { out.dry.over = shore_over; }
  if (!lc.near) { return out; }
  var r = river_spots(out, g, ch, lc.q, stones.moved, stones.fall, lc.grows_short, line_of(lc.q, e), w.mouth, other_of(at));
  // A channel's water carries its sample's load, grown along it as its discharge is.
  r.wet.load = max(mix(load_of(lg.reach), load_of(lc.next.s), lc.next.share), land.reach.w * p.mud);
  return r;
}
