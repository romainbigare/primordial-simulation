fn land_spots(at: vec2f, e: f32) -> Spots {
  let look = earth.look;
  let cs = corners(at / land.map.x);
  var g = ground_at(at, true);
  // The place the samples' fields are read at (rock.wgsl `sample_place`).
  let place = sample_place(at, e);
  // The loose ground with its patches, the bed it bares, what the liquid laid on it, the channel's sample and
  // discharge, and the relief finer than the tiles (relief.wgsl), which moves the ground's height and slope: the
  // shading's normal and the fine line of a shore.
  let loose_mean = loose_at(place);
  let loose = loose_seen(at, loose_mean, e);
  let bare = bed_shows(loose);
  let laid = laid_at(place);
  let reach = g.channel;
  var q = discharge_through(reach);
  let fine = relief(e, GullyGround(g.slope, bare, loose, laid.deposit.x, g.twi, min(g.h - earth.view.z, over_ponds(g, 0.0))));
  // The waves' swash follows the shore as the tiles draw it: the relief's bumps would break its line into specks.
  let tiled = g;
  // The relief moves the ground's height as much as the ground drawn is steep (`RELIEF_EDGE_SLOPE`): on a flat shore a
  // bump of a few decimetres would move the water's edge by tens of metres into a fringe of puddles.
  g.h += fine.h * ease(0.0, RELIEF_EDGE_SLOPE, length(g.slope)) * (1.0 - ease(0.0, RELIEF_UNDER_M, standing(g)));
  if (tiled.water.y > 0.0 && tiled.h > tiled.water.x) { g.h = max(g.h, tiled.h - RELIEF_DIP_M); }
  g.slope += fine.slope;
  // Its channel: what runs through it and the largest stone it moves, each grown evenly along it (rock.wgsl
  // `next_along`).
  // (Its change across a pixel taken the short way round the length the place along is kept modulo.)
  let grows = vec2f(dpdx(g.along), rows_down() * dpdy(g.along));
  let grows_short = grows - land.reach.x * round(grows / land.reach.x);
  var next = Next(reach, 0.0);
  // (Most points that hold a channel lie far from its line, in its reach alone: there its own sample's discharge says
  // enough, and what grows along it, its stones and its neighbour's are read within `CHANNEL_NEAR` of its line.)
  var banks = banks_of(q);
  let near = g.d < max(CHANNEL_NEAR * banks, line_most(e)) + 2.0 * e;
  if (near) {
    next = next_along(reach, at);
    q = mix(q, discharge_through(next.s), next.share);
    banks = banks_of(q);
  }
  // A flood's sheet lies over the banks; inside them the channel runs, swollen by the flood (land-flows.ts `layChannels`), and
  // its water is the channel's: the one drawer of the water in a channel, while a course runs and once it is laid.
  // (The sheet's level against the ground with all its relief, whatever the slope: its shore follows every bump.)
  let sheet = flood_over(at, tiled.h + fine.h, length(tiled.slope), e);
  let flooded = ease(FILM_M, 4.0 * FILM_M, sheet);
  let flood_rim = flood_rise(length(tiled.slope), e);
  let mouth = through_band(g, e);
  let ch = channel_of(g, q, banks, mouth);
  let st = state_on(at, g, cs, depth_in(g, ch), vec3f(fine.drift.x, tiled.slope + fine.drift.yz), gully_drift(fine.spur, fine.fold), sheet);
  let surface = blended(SURFACE, cs);
  var p: Spot;
  // A film of liquid over the drawn ground is soaked ground, not water (`FILM_M`).
  p.depth = select(st.depth, 0.0, st.depth < FILM_M);
  // What standing liquid carries: its plumes' load (web/src/land.ts), in the Earth view in streaks (`PLUME_STREAK`).
  if (p.depth > 0.0) { p.load = plume_streaks(plume_at(at)); }
  // A surge's sheet is the land's own flood, not the sea's: thick with the mud it scoured (its load `land.reach.w`), and carries
  // it as load. (The silt its backwash carried out into the open liquid is the live layer's: moving_flood.wgsl.)
  let left = flood_at(at);
  let mark = left.w;
  // (Liquid that stands where a flood stood is turbid with its mud for weeks: `LAID_MUD` of the way to the sheet's own.)
  p.mud = max(sheet_mud(st.flood, max(st.depth, st.flood)), LAID_MUD * ease(LAID_MARK.x, LAID_MARK.y, mark));
  p.sea = surface.w * (1.0 - p.mud);
  p.over = st.over * (1.0 - p.mud);
  p.load = max(p.load, land.reach.w * p.mud);
  p.wet = st.wet;
  p.filled = st.filled;
  p.t = st.t;
  // The cells' snow placed where the ground holds it (`snow_at`); on standing liquid, the cells' share.
  // (The line's zone is as wide as the cells' share moves it across a pixel: the ground's own index changes at the
  // scale of the forms the snow lies by, down to a few metres, and its change across a pixel's block of four would draw
  // the blocks. Its edge is eased over the index's change across the pixel by those forms' slope, `bares_grain`, worked
  // out, not taken from the block.)
  // (A pond freezes over as the cells' share says; a surge's sheet does not freeze, its water melts the snow it covers.)
  let snow_x = snow_past(st.snow, st.bares);
  let ponded = st.depth > st.flood;
  p.snow = select(snow_at(at, e, st.snow, snow_x, fwidth(snow_past(st.snow, 0.0)), bares_grain(fine.drift.w * e)) * (1.0 - flooded), st.snow, ponded);
  p.ground = surface.xyz;
  // The debris line a flood left (core `flood`): piled wood and wrack, grey, over mud, in heaps along the limit of its run-up.
  let wrack = left.y;
  // (The ground beside a sheet, and all the ground a flood covered and left, its mark, is soaked dark.)
  if (st.depth <= 0.0) { p.ground *= vec3f(1.0) - SHEET_WET_DARK * max(ease(-max(SHEET_WET_M, FLOOD_HALO_PX * flood_rim), 0.0, sheet), mark); }
  if (st.depth <= 0.0 && mark > LAID_SHEEN.x) {
    let glossy = ease(-0.1, 0.5, noise(at / SHEEN_PATCH_M, NOISE_K + 164).x + 0.5 * noise(at / (0.23 * SHEEN_PATCH_M), NOISE_K + 165).x * shows_at(0.23 * SHEEN_PATCH_M, e));
    p.ground += SHEEN_RGB * glossy * ease(LAID_SHEEN.x, LAID_SHEEN.y, mark);
  }
  if (wrack > 0.0 && st.depth <= 0.0) { p.ground = mix(p.ground, wrack_colour(at, e), wrack_cover(wrack, at, e)); }
  // In the Earth view a thin soil shows the colour of the bed it is broken from (a residual soil, worldgen::terrain):
  // the cells' soil is a mean over kilometres, the bed's make is the samples'.
  // (The bed's make is read once, where something below asks for it.)
  var make = Make(vec3f(0.0), vec3f(0.0));
  var made = false;
  if (styled() && loose < SOIL_OF_BED_M) {
    make = bed_make_at(at, place.at, e, loose < SOIL_SMEAR_M); made = true;
    let smear = ease(0.0, SOIL_SMEAR_M, loose);
    p.ground = mix(p.ground, mix(make.sharp, make.soft, smear), SOIL_OF_BED * mix(1.0, SOIL_SMEARED, smear) * (1.0 - loose / SOIL_OF_BED_M));
  }
  p.z = g.h;
  p.slope = length(g.slope) * look.x;
  p.shade = sun_on(g.slope, EXAGGERATE * look.x, cast_unlit(laid.horizon, vec2f(fine.knob.x, fine.knob.y * e)));
  p.fill = fill_shade(g.slope, EXAGGERATE * look.x);
  p.loose = loose;
  // How lush the ground is (lush.wgsl `lush_of`): on the tiles' slope and in its gullies, as the marks read it, and
  // lower in the hollows of its relief's noise.
  let lush = lush_of(g.twi, tiled.slope, place.n, -fine.knob.x, vec2f(fine.spur, fine.fold));
  p.grain = grain_at(at, place, e, blended(VIEW, cs).y, blended(GRAIN_SHIFT, cs).xy, lush);
  p.deposit = laid.deposit;
  // The height over the nearest water, standing or running: a channel's banks rise from its edge.
  let fringe = ease(FRINGE_PX.x * e, FRINGE_PX.y * e, 2.0 * ch.water);
  let shore_over = over_water(g, ch, p.over, fringe);
  let cf = cover_field(at, e, Beneath(max(soaked(p), marsh_of(p)), shore_over, g.slope, p.depth, loose, loose_mean, fwidth(loose), p.snow, st.snow_m, lush));
  p.cover = cf.cover;
  p.canopy = cf.canopy;
  p.shed = cf.shed;
  p.wading = cf.wet.x;
  p.reach = cf.wet.y;
  // Herbs that stand in liquid deeper than they are tall float their leaves on it (afloat.wgsl), where their roots
  // reach (draw.wgsl `stands_in`): over the share of the ground they cover.
  p.pads = cf.herbs * ease(cf.wet.w, FLOAT_TALL * cf.wet.w, p.depth) * stands_in(p.depth, cf.wet.z);
  p.rock = bare;
  p.bed = vec3f(0.0);
  // Its channel's stones (`stony`), and the scree's place below the bed that sheds it: where the loose ground deepens
  // down the slope. The largest stone the channel moves and its reach's slope grow evenly along it.
  // (No bed takes `BED_PX` pixels and no stone shows in a draw from far (draw.wgsl `least_e`): neither is read there.)
  var moved = 0.0;
  var fall = 0.0;
  var cobble = COBBLE_M;
  if (near && ch.bed > 0.0 && BED_PX * least_e() < BED_MOST_M) {
    let own = stone_and_fall(reach);
    let grown = mix(own, stone_and_fall(next.s), next.share);
    moved = grown.x;
    fall = grown.y;
    p.moved = moved;
    cobble = max(STONE_SEEN * own.x, COBBLE_M);
  }
  let deepens = vec2f(dpdx(loose), rows_down() * dpdy(loose));
  if (!unseen(STONE_MOST_M / THING_PX.x)) {
    p = stony(p, g, ch, q, moved, cobble);
    p.below = mix(BELOW_LEAST, 1.0, 0.5 - 0.5 * dot(deepens, g.slope) / max(length(deepens) * length(g.slope), 1e-9));
  }
  p.snow_m = st.snow_m;
  // The bed's colour where it shows or stones of it lie: a channel's, and the scree's and the lag's on thin loose
  // ground.
  let stones_of_bed = loose < max(SCREE_LOOSE_M, PAVEMENT_LOOSE_M);
  if (p.rock > 0.0 || p.stony > 0.0 || stones_of_bed) {
    if (!made) { make = bed_make_at(at, place.at, e, loose < SOIL_SMEAR_M); made = true; }
    p.bed = make.sharp;
  }
  p.fetch = g.water.z;
  let waves = waves_of(p.sea, p.fetch);
  // On a deposit (colour_spot.wgsl `laid_share`) the waves sort sand up their storms' swash alone: past it lies what the
  // floods laid, a delta's top or a flood plain, not a beach.
  p.sand = beach(p.sea, g.h - earth.view.z, p.over, length(g.slope), p.loose, look.z * (1.0 - laid_share(p)), waves);
  p.swash = swash_of(over_ponds(tiled, 0.0), waves, length(tiled.slope), at, e, p.snow);
  // A beach of pebbles takes their colour from the bed they are worn from (colour_spot.wgsl `shore_grain`).
  if (p.sand > 0.0 && p.rock <= 0.0 && p.stony <= 0.0 && !stones_of_bed) {
    if (!made) { make = bed_make_at(at, place.at, e, loose < SOIL_SMEAR_M); }
    p.bed = make.sharp;
  }
  p.river = 0.0;
  p.river_depth = 0.0;
  p.mouth = 0.0;
  p.at = at;
  p.place = place.at;
  p.place_n = place.n;
  p.e = e;
  p.hollow = fine.hollow;
  p.hollow_d = vec2f(dpdx(fine.hollow), rows_down() * dpdy(fine.hollow));
  p.basin = fine.basin;
  p.wash = fine.wash;
  p.low = cf.low;
  // The depth less the film, signed (under the ground drawn: minus its height over the level, as the share of the point
  // that is the ponds' weighs it), over the depth's change across a pixel.
  let signed = st.depth - min(st.over, NO_LIQUID_M) * g.water.y - FILM_M;
  let pool = select(0.0, tent(signed / (max(length(g.slope) * g.water.y, SHORE_RISE_LEAST) * e)), g.water.y > 0.0);
  // The marks of fire on dry ground: its burn scars and the plants they took (burn.wgsl).
  p = trodden(p);
  p = burnt_spot(p);
  var out = Spots(p, p, 0.0, pool, vec3f(0.0), vec2f(0.0), vec2f(0.0), 0.0, laid.horizon, vec2f(fine.knob.x, fine.knob.y * e), tone_of(place.n), fine.fold, fine.rill, 0.0);
  if (p.depth <= 0.0) { out.damp = riparian(g, ch, line_of(q, e), e); }
  // A channel is drawn on the land and through the band of shallows of the liquid it runs into, no farther.
  if (ch.water <= 0.0 || mouth >= 1.0) { return out; }
  if (p.depth <= 0.0) { out.dry.over = shore_over; }
  if (!near) { return out; }
  var r = river_spots(out, g, ch, q, moved, fall, grows_short, line_of(q, e), mouth, other_of(at));
  // A channel's water carries its sample's load, grown along it as its discharge is.
  r.wet.load = max(mix(load_of(reach), load_of(next.s), next.share), land.reach.w * p.mud);
  return r;
}
