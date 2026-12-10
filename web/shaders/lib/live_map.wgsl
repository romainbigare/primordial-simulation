// What grows along a channel is read within this many of its bed's half widths of its line: its bed, its banks and the
// stones beside a steep reach lie within them.
const CHANNEL_NEAR = 3.0;
// A channel's stones lie on its bed and its bars, in `IN_CHANNEL` of the places they could, fewer where it moves
// only sand (`BAR_SAND_STONE`); beside a steep reach they lie out to `STONES_OUT` of its bed's half widths from its
// line, thinning, and there the bed is bare (`WALL` of it: a steep reach runs between walls of its bed), and blocks
// fallen from those walls lie in and beside it, angular, in `BLOCKS` of the places a scree's could (`Spot.blocks`),
// its own stones `STEEP_SHARP` less worn. A channel wears its stones round as it carries them: angular where it carries `WORN_Q.x` m³/s (a
// head's rill), round from `WORN_Q.y` (the travel grows with the area drained, and so does the discharge). Up a bar
// they are finer: `BAR_FINES` smaller at its top. Between two samples a stone is drawn from `STONE_SMALL.x` to
// `STONE_SMALL.y` of its sample's size.
const IN_CHANNEL = 0.6; const STONES_OUT = 1.8; const WORN_Q = vec2f(0.005, 0.3); const BAR_FINES = 0.5; const WALL = 0.85; const BLOCKS = 0.5; const STEEP_SHARP = 0.5;
const STONE_SMALL = vec2f(0.3, 1.25);
// A channel's bed holds its stones from where it is `STONED_PX.x` pixels wide, all of them from `.y`.
const STONED_PX = vec2f(2.0, 4.0);
// The edge of standing liquid is found from how fast its depth changes across the ground, the ground's slope: no slower
// than this (rise over run), so on flat ground the edge still lies within a pixel's footprint where the depth crosses.
const SHORE_RISE_LEAST = 1e-3;
// The ground beside a sheet is wet and dark over `FLOOD_HALO_PX` pixels of the ground's rise at least.
const FLOOD_HALO_PX = 6.0;
// How much a sheet's surface rises over the ground across a pixel at its edge, m: the slope (at least `SHORE_RISE_LEAST`)
// times the pixel's side `e`, m.
fn flood_rise(slope: f32, e: f32) -> f32 { return max(slope, SHORE_RISE_LEAST) * e; }
// The relief moves the ground's height fully on ground drawn this steep (rise over run), less on gentler, and none
// under standing liquid deeper than `RELIEF_UNDER_M` (each of its knobs drew a round shoal in clear water, in rows along
// the coast; the colour sways the bed's depth instead, water.wgsl `bed_sway`).
const RELIEF_EDGE_SLOPE = 0.1; const RELIEF_UNDER_M = 2.0;
// Beside standing liquid, on ground the tiles draw over its level, the relief lowers the ground by no more than
// `RELIEF_DIP_M`: its knobs a few metres high would sink the slope of a pond's bank under the level in lens-shaped pools
// cut off where the pond's texels end; so the water's edge moves by the relief only where the bank lies that near the
// level.
const RELIEF_DIP_M = 0.3;
// A soil takes `SOIL_OF_BED` of its bed's colour where the bed is bare, less as its loose ground deepens, none from
// `SOIL_OF_BED_M` m on (Earth view only): the bed's make as bare bed shows it on the thinnest, as a mantle smears it
// from `SOIL_SMEAR_M` m deep on (rock.wgsl `Make`), and then `SOIL_SMEARED` as much of it (its own weathering and
// organic matter mute it); there the stones on it, which creep and floods carry, are of the smeared make too.
const SOIL_OF_BED = 0.9; const SOIL_OF_BED_M = 3.0; const SOIL_SMEAR_M = 0.3; const SOIL_SMEARED = 0.55;

// What is at a point: the ground without the channel's water (`dry`: on the bars of its bed washed gravel, bare, as
// far as they cover the pixel, river.wgsl `river_spots`), the channel's water (`wet`) and the share of the
// pixel that water covers; and the share
// of the pixel standing liquid covers (`pool`): the pixel's footprint across the line where the depth crosses `FILM_M`,
// so a shore is a smooth line at any zoom, not the pixels' steps;
// and of the channel's water: the signs of its flow (lib/flow.wgsl `flow_signs`), and (`water`) its depth over the
// depth the channel law gives its middle and how near its edge the point lies, 0..1; and the way it runs (`down`, a
// unit vector east and south); how far its bed's shape across it shows, 0..1 (none: its water is coloured as its mean
// across, river_water.wgsl `MEAN_REL`); and of the dry ground, the slope up to the highest ground toward the light
// (rock.wgsl `Laid.horizon`), how far the noise of the relief finer than the tiles raises it and that height's change
// across a pixel, m (relief.wgsl `Relief.knob`), its tone (style.wgsl `tone_of`), and how high it stands in the broad
// hollows of its gullies and in its rills (gullies.wgsl `Gullies.fold`, `rill`), and how far it lies in a channel's
// riparian strip (river.wgsl `riparian`).
struct Spots { dry: Spot, wet: Spot, share: f32, pool: f32, flow: vec3f, water: vec2f, down: vec2f, shaped: f32, horizon: f32, knob: vec2f, tone: f32, fold: f32, rill: f32, damp: f32 }

// The spot `s` with its channel's stones: on the bed of channel `ch` (of discharge `q`, on ground `g`), and beside it
// where the reach is steep, with the walls and the fallen blocks of a steep reach. The largest drawn takes its size
// from the point's own sample (`cobble` m, in a step where two samples meet: the size sets where the stones lie); what
// each is of it follows the size the channel moves there (`moved` m), which grows evenly along it.
fn stony(s: Spot, g: Tiled, ch: Channel, q: f32, moved: f32, cobble: f32) -> Spot {
  var p = s;
  p.stone = STONE_STEP * cobble;
  p.small = clamp(max(STONE_SEEN * moved, COBBLE_M) / cobble, STONE_SMALL.x, STONE_SMALL.y);
  let steep_reach = ease(STEEP_STONE.x, STEEP_STONE.y, moved);
  let beside = steep_reach * (1.0 - ease(ch.bed, STONES_OUT * ch.bed, g.d));
  // (A bed narrower than `STONED_PX` pixels is drawn as its water's thin line, not as a row of stones.)
  let in_bed = select(beside, ease(STONED_PX.x * s.e, STONED_PX.y * s.e, 2.0 * ch.bed), g.d < ch.bed);
  p.stony = IN_CHANNEL * ease(0.0, BAR_SAND_STONE, moved) * in_bed;
  p.blocks = BLOCKS * steep_reach * in_bed;
  p.rock = max(p.rock, WALL * beside);
  p.cover *= 1.0 - WALL * beside;
  if (p.stony > 0.0) { p.worn = ease(log(WORN_Q.x), log(WORN_Q.y), log(max(q, 1e-9))) * (1.0 - STEEP_SHARP * steep_reach); }
  return p;
}

// The byte of the layer drawn at `at` (`dry` its spot over the ground), 0..1: the cells' through their centres as a
// B-spline (`cells_smooth`, so no square shows where the cells' values jump), or of a layer of the soil the live map
// finds at each point (colour.wgsl `Earth.view`), its share as a byte of a layer from 0 to 1: the share of the pores
// the soil's liquid fills by the laws inside a cell (`State`), the grain's shares of the samples (rock.wgsl
// `grain_at`, without the patches the Earth's colours draw), the liquid the samples' loose ground holds for roots as
// its layer shows it, or the share of that the roots read at the point: on the saturated strips all of it, on the drier
// rest the share the core's cover read there in its cell's last month (the layer `roots`, `cover::CellRan`), blended
// over the edge of the wet ground; or how saturated the ground is there (land.wgsl `saturated_at`).
fn layer_at(at: vec2f, dry: Spot) -> f32 {
  let k = earth.view.w;
  if (k == 2.0) { return dry.filled; }
  if (k == 3.0) { return samples_at(dry.place, GRAIN_PLANE).x; }
  if (k == 4.0) { return samples_at(dry.place, GRAIN_PLANE).y; }
  if (k == 5.0) { return samples_at(dry.place, GRAIN_PLANE).w; }
  if (k == 6.0) { return mix(cells_smooth(VIEW, at / land.map.x).x, 1.0, saturated_at(at)); }
  if (k == 7.0) { return saturated_at(at); }
  return cells_smooth(VIEW, at / land.map.x).x;
}

// A plume's load is drawn in streaks in the Earth view (drawing only: the core moves no currents in a body of liquid):
// `PLUME_STREAK` times an even noise over `PLUME_STREAK_M` m along the e-fold of the load, so the cloud's edge breaks
// into tongues and filaments.
const PLUME_STREAK = 1.2; const PLUME_STREAK_M = 300.0;
// The load `load` g/m³ of standing liquid at the pixel, as drawn.
fn plume_streaks(load: f32) -> f32 {
  if (load <= 0.0 || !styled()) { return load; }
  return load * exp(PLUME_STREAK * noise_l(lat_turned(PLUME_STREAK_M, vec2f(0.3)), 216).x);
}

// Herbs float their leaves on liquid from their height's depth on, all of them from `FLOAT_TALL` times it.
const FLOAT_TALL = 1.5;

// What is at `at`, m from the map's north-west corner, seen at `e` m a pixel: its ground and its state (`state_on`), the
// ground's own colour and the sea blended between the squares' centres, the plants' field (lib/cover_field.wgsl); and
// its channel (rock.wgsl `channel_at`), from its own sample's discharge. The channel's bed is cut into the ground, and
// where it runs into standing liquid it runs on through that liquid's band of shallows (`river_spots`). Beside it the ground is
// wet by the capillary fringe over its water, which rises from the water's edge as the valley's side does, at least as
// steeply as the channel's own banks. Its water (`river_on`) is as deep as its bed lies there; a pixel wider than the
// channel sees its mean depth.
// Debris (kg/m²) lies from `WRACK_KG.x` and in a solid heap from `WRACK_KG.y`; in heaps `WRACK_HEAP_M` across, thinning out
// into flecks `WRACK_FLECK_M` across near. Its colour is grey wood over dark mud (linear).
const WRACK_KG = vec2f(0.5, 18.0); const WRACK_HEAP_M = 7.0; const WRACK_FLECK_M = 1.6;
const WRACK_WOOD_RGB = vec3f(0.16, 0.14, 0.12); const WRACK_MUD_RGB = vec3f(0.045, 0.035, 0.028);
fn wrack_cover(wrack: f32, at: vec2f, e: f32) -> f32 {
  let heap = noise(at / WRACK_HEAP_M, NOISE_K + 80).x + 0.5 * shows_at(WRACK_FLECK_M, e) * noise(at / WRACK_FLECK_M, NOISE_K + 81).x;
  return 0.9 * ease(WRACK_KG.x, WRACK_KG.y, wrack) * ease(-0.4, 0.3, heap + 0.02 * wrack);
}
// The debris is pieces of wood lying every way: branches (`WRACK_STICK`: cells of this side in m, the pieces' length as
// a share of it, their radius in m, the share of cells that hold one) and logs, which a heap piles on each other. A piece is
// no thinner than a pixel, and as faint as it is thinner than its radius.
const WRACK_STICK = vec4f(0.7, 1.4, 0.018, 0.8); const WRACK_LOG = vec4f(3.2, 1.0, 0.1, 0.4);
const WRACK_BARK_RGB = vec3f(0.25, 0.21, 0.17);
// The share of the point `at` that a layer of pieces `layer` (a `WRACK_STICK`) covers: the nearest of the pieces of the
// cells about it, each a segment through a place of its cell at its own turn.
fn wrack_pieces(at: vec2f, e: f32, layer: vec4f, salt: i32) -> f32 {
  let c = vec2i(floor(at / layer.x));
  let wide = max(layer.z, 0.6 * e);
  var best = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = c + vec2i(i, j);
      if (unit(id, salt + 3) > layer.w) { continue; }
      let centre = (vec2f(id) + vec2f(unit(id, salt), unit(id, salt + 1))) * layer.x;
      let turn = PI * unit(id, salt + 2);
      let way = vec2f(cos(turn), sin(turn));
      let half = 0.5 * layer.x * layer.y * (0.6 + 0.8 * unit(id, salt + 4));
      let d = at - centre;
      let near = length(d - way * clamp(dot(d, way), -half, half));
      best = max(best, (1.0 - ease(0.6 * wide, wide, near)) * min(layer.z / wide, 1.0));
    }
  }
  return best;
}
// The debris' colour at `at`: grey wood over dark mud, with branches and logs lying on it near.
fn wrack_colour(at: vec2f, e: f32) -> vec3f {
  var rgb = mix(WRACK_MUD_RGB, WRACK_WOOD_RGB, ease(-0.3, 0.5, noise(at / 0.9, NOISE_K + 82).x) * shows_at(0.9, e) + 0.35);
  let wood = max(wrack_pieces(at, e, WRACK_STICK, 200), wrack_pieces(at, e, WRACK_LOG, 210));
  return mix(rgb, WRACK_BARK_RGB * (0.7 + 0.6 * noise(at / 0.3, NOISE_K + 88).x), 0.85 * wood);
}

// The ground just over a sheet's surface, and the ground a flood left, is soaked dark (`SHEET_WET_M` of height,
// `SHEET_WET_DARK` as dark as that: soaked mud loses the most blue, so it is warm brown, not grey).
const LAID_MUD = 0.9; const LAID_MARK = vec2f(0.0, 0.1);
// Wet mud a flood left shines where it is wet (the mark's share from `LAID_SHEEN.x` to `.y`, so it dries as the mark fades): a
// cool sky sheen (linear light) in glossy patches `SHEEN_PATCH_M` m across, each a few of its own sizes.
const LAID_SHEEN = vec2f(0.55, 0.95); const SHEEN_RGB = vec3f(0.045, 0.05, 0.055); const SHEEN_PATCH_M = 1.6;
const SHEET_WET_M = 0.3; const SHEET_WET_DARK = vec3f(0.5, 0.55, 0.68);

// What a trail does to the ground it lies on, by the ground the spot already draws: under crowns (`TRAIL_WOOD`, the canopy from
// where to where it closes) it is a gap in the cover, bare soil and litter; on a sward (`TRAIL_SWARD`, its cover) the plants of its core
// are trodden away to bare packed soil, and in the verge about it the grass lies lodged, still there (`TRAIL_LODGED_KEEP` of it) and
// paler (`TRAIL_LODGED_LIGHT`); on sand it scuffs the ground darker (`TRAIL_SCUFF`); on snow it packs a groove (`TRAIL_GROOVE` of the
// light lost); on bare rock it is none.
const TRAIL_WOOD = vec2f(0.25, 0.6); const TRAIL_SWARD = vec2f(0.3, 0.7);
const TRAIL_LODGED_KEEP = 0.6; const TRAIL_LODGED_LIGHT = 0.5; const TRAIL_SCUFF = 0.15; const TRAIL_GROOVE = 0.25;

// Spot `p` with the trail on dry ground at it, as the ground it lies on is worn by it (`Spot.trail` is the share left to bare, packed
// soil and litter, read by colour.wgsl `ground_of`).
fn trodden(p: Spot) -> Spot {
  var q = p;
  if (p.depth > 0.0) { return q; }
  let w = trail_at(p.at, p.e) * (1.0 - min(p.rock, 1.0));
  if (w.z <= 0.0) { return q; }
  let t = w.x;
  let wood = ease(TRAIL_WOOD.x, TRAIL_WOOD.y, min(p.canopy, 1.0));
  let sward = (1.0 - wood) * ease(TRAIL_SWARD.x, TRAIL_SWARD.y, p.cover.a) * (1.0 - p.snow) * (1.0 - min(p.sand, 1.0));
  let bare = mix(t, w.y, sward);
  let lodged = w.z * (1.0 - w.y) * sward;
  q.trail = bare;
  let living = mix(1.0 - t, (1.0 - w.y) * (1.0 - (1.0 - TRAIL_LODGED_KEEP) * lodged), sward);
  q.cover = vec4f(p.cover.rgb * living * (1.0 + TRAIL_LODGED_LIGHT * lodged), p.cover.a * living);
  q.low = p.low * (1.0 - bare);
  q.ground = p.ground * (1.0 - TRAIL_SCUFF * t * min(p.sand, 1.0));
  q.shade = p.shade * (1.0 - TRAIL_GROOVE * t * p.snow);
  return q;
}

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
  // On a deposit (colour.wgsl `laid_share`) the waves sort sand up their storms' swash alone: past it lies what the
  // floods laid, a delta's top or a flood plain, not a beach.
  p.sand = beach(p.sea, g.h - earth.view.z, p.over, length(g.slope), p.loose, look.z * (1.0 - laid_share(p)), waves);
  p.swash = swash_of(over_ponds(tiled, 0.0), waves, length(tiled.slope), at, e, p.snow);
  // A beach of pebbles takes their colour from the bed they are worn from (colour.wgsl `shore_grain`).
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

// The tiles' third plane (web/src/ground-types.ts `PLANE_C`): of each texel that holds a channel, the sample of the nearest
// line of another channel (named as `areas` names its own, land.wgsl `sample_of`; 0: none) and the distance to it, m
// (view/src/ground/channels.rs `others`). Read only where a point holds a channel near its line.
@group(0) @binding(24) var others: texture_2d_array<f32>;

// The other channel near the point at `at` (river.wgsl `joined`): its water's half width at its mean flow
// this month, m (rock.wgsl `banks_of`, `land.reach.z` of it), the distance to its line, m, blended over the four
// texels about the point that name the same sample as the nearest, and the depth of its middle, m (`BED_MIDDLE`);
// none (0) where no other channel is near.
fn other_of(at: vec2f) -> vec3f {
  let page = page_at(at);
  if (page.x < 0.0) { return vec3f(0.0); }
  let layer = i32(page.x);
  let t = textureLoad(tile_of, vec2i(layer, 0), 0);
  let q = at / (land.map.x / exp2(t.x - land.map.w)) - (t.yz * land.tiles.x - land.tiles.y) - 0.5;
  let i = vec2i(floor(q));
  let f = q - floor(q);
  let last = i32(textureDimensions(others).x) - 1;
  let at4 = array<vec2i, 4>(clamp(i, vec2i(0), vec2i(last)), clamp(i + vec2i(1, 0), vec2i(0), vec2i(last)), clamp(i + vec2i(0, 1), vec2i(0), vec2i(last)), clamp(i + 1, vec2i(0), vec2i(last)));
  let corner = select(0, 1, f.x > 0.5) + select(0, 2, f.y > 0.5);
  let w = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  let own = textureLoad(others, at4[corner], layer, 0);
  let s = sample_of(at4[corner], t.x, t.yz, i32(own.x + 0.5));
  if (s.x < 0) { return vec3f(0.0); }
  var d = vec2f(0.0);
  for (var n = 0; n < 4; n++) {
    let o = select(textureLoad(others, at4[n], layer, 0), own, n == corner);
    if (abs(o.x - own.x) < 0.5) { d += w[n] * vec2f(o.y, 1.0); }
  }
  let qo = discharge_of(s);
  if (qo <= 0.0) { return vec3f(0.0); }
  return vec3f(banks_of(qo) * land.reach.z, d.x / d.y, BED_MIDDLE * land.channel.z * pow(qo, land.channel.w));
}

// The colours a pixel mixes, each over the last by the share of the pixel it covers: its ground (`LAYER_GROUND`); where
// the edge of standing liquid crosses the pixel, the other side of it (`LAYER_EDGE`); then a channel's water
// (`LAYER_RIVER`). One loop draws all three, so the ground's colour (`ground_for`, the largest part of the program) is
// compiled once. A graphics card that runs both sides of every branch runs each layer's code at every pixel: so the
// layers are few (a channel's bars are part of the ground's).
const LAYER_GROUND = 0; const LAYER_EDGE = 1; const LAYER_RIVER = 2; const LAYERS = 3;

fn live_map(v: Varying) -> vec4f {
  // The pixel's place from its own pixel (not from the map's whole rectangle, whose steps a float shows at a
  // centimetre): its distance from the draw's origin, which fine detail is hashed from (draw.wgsl `lat`), and its place
  // in the world.
  pix_origin = earth.frame.xy;
  pix_local = earth.corner.xy + v.px * earth.frame.z;
  bends_e = earth.frame.w;
  let at = pix_origin + pix_local;
  // Detail is chosen by the screen's pixel, so a picture drawn at fewer pixels is the same picture.
  let spots = land_spots(at, earth.frame.w);
  var c = Shaded(vec3f(0.0), 1.0, BARE);
  // What moves in the pixel (motion.wgsl): its share and the numbers of the layer that is most of it.
  var moving = Motion(vec4f(0.0), vec4f(0.0));
  var most = 0.0;
  var share_moving = 0.0;
  for (var k = LAYER_GROUND; k < rolled(LAYERS); k++) {
    var p = spots.dry;
    var share = 1.0;
    if (k == LAYER_EDGE) {
      share = select(0.0, select(1.0 - spots.pool, spots.pool, spots.dry.depth <= 0.0), spots.pool > 0.0 && spots.pool < 1.0);
      // (Where the liquid is a flood's sheet the edge is more of its water, not the bare ground: no line between it and a lake.)
      p.depth = select(FILM_M, select(0.0, spots.dry.depth, spots.dry.mud > 0.0), spots.dry.depth > 0.0);
    }
    if (k == LAYER_RIVER) { p = spots.wet; share = spots.share; }
    // (Under a channel's water that covers the whole pixel no other layer shows: none is coloured.)
    if (share <= 0.0 || (k != LAYER_RIVER && spots.share >= 1.0)) { continue; }
    let g = ground_for(p, k == LAYER_RIVER);
    var o: Shaded;
    motion_out = Motion(vec4f(0.0), vec4f(0.0));
    if (k == LAYER_RIVER) { o = river_on(p, g, spots.flow, spots.water, spots.down, spots.shaped); } else { o = colour_on(p, g); }
    c = Shaded(mix(c.rgb, o.rgb, share), mix(c.m, o.m, share), select(c.kind, o.kind, share > 0.5));
    share_moving = mix(share_moving, motion_out.a.x, share);
    if (motion_out.a.x * share >= most && motion_out.a.x > 0.0) { most = motion_out.a.x * share; moving = motion_out; }
  }
  moving.a.x = share_moving;
  motion_final = moving;
  var shown = 0.0;
  if (earth.view.x == 1.0) { shown = layer_at(at, spots.dry); }
  var rgb = in_view_of(c, shown);
  // In the Earth view the dry ground takes the shade of its steepness and of the heights toward the light, its tone,
  // the dark of its gullies' broad hollows and of its rills' floors, and of a channel's riparian strip.
  if (styled() && spots.dry.depth <= 0.0) {
    rgb *= dry_shade(spots.dry.slope, spots.horizon, spots.knob, spots.tone, spots.fold, spots.rill) * (1.0 - RIPARIAN_DARK * spots.damp * (1.0 - spots.dry.snow));
  }
  // In the Earth view the world fades into the open sea towards its edges, as the page paints the sea beyond them.
  if (styled()) { rgb = mix(255.0 * earth.sea.rgb, rgb, edge_kept(at)); }
  return vec4f(clamp(rgb / 255.0, vec3f(0.0), vec3f(1.0)) * draw.alpha, draw.alpha);
}

// The world fades into the open sea over this share of its narrower side from each of its edges: the map shows no edge
// where its own sea, shallower than the open sea, or its ice meets the sea beyond.
const EDGE_FADE_SHARE = 0.08;
// How much of the map's own colour the point `at` (m from the world's corner) keeps: none at the world's edges, all
// past `EDGE_FADE_SHARE` of its narrower side from them.
fn edge_kept(at: vec2f) -> f32 {
  let size = earth.place.zw;
  let near = min(min(at.x, size.x - at.x), min(at.y, size.y - at.y));
  return smoothstep(0.0, EDGE_FADE_SHARE * min(size.x, size.y), near);
}
