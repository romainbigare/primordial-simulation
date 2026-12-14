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
// far as they cover the pixel, river_spots.wgsl `river_spots`), the channel's water (`wet`) and the share of the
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
// riparian strip (river_spots.wgsl `riparian`).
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
// over the edge of the wet ground; or how saturated the ground is there (land_soil.wgsl `saturated_at`).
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
// its channel (rock_channel.wgsl `channel_at`), from its own sample's discharge. The channel's bed is cut into the ground, and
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
// soil and litter, read by colour_ground.wgsl `ground_of`).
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

// What a tool's mark (blows.wgsl) does to the ground it lies on, as the ground it lies on is: where it tears the ground bare (`w.x`) no plant is left
// and the soil shows, fresh, darker and wet (`BLOW_FRESH_DARK`, `BLOW_FRESH_WET` of the way to soaked) as long as it is young, packed as a
// trail's tread is (`Spot.trail`); where it lays the plants flat (`w.y`) they lie lodged, `BLOW_LODGED_KEEP` of them there, paler and yellower (`BLOW_LODGED_LIGHT`), and the soil under them is pressed as far as `BLOW_PRESSED`.
const BLOW_LODGED_KEEP = 0.7; const BLOW_LODGED_LIGHT = vec3f(0.5, 0.42, 0.0); const BLOW_PRESSED = 0.7; const BLOW_FRESH_DARK = 0.2; const BLOW_FRESH_WET = 0.5;
fn blown(p: Spot) -> Spot {
  var q = p;
  if (p.depth > 0.0 || blow_count() == 0) { return q; }
  let w = blows_on(pix_origin, pix_local, p.e) * (1.0 - min(p.rock, 1.0));
  if (w.x <= 0.0 && w.y <= 0.0) { return q; }
  let living = (1.0 - w.x) * (1.0 - (1.0 - BLOW_LODGED_KEEP) * w.y);
  q.cover = vec4f(p.cover.rgb * living * (vec3f(1.0) + BLOW_LODGED_LIGHT * w.y), p.cover.a * living);
  q.low = p.low * (1.0 - w.x);
  q.canopy = p.canopy * (1.0 - w.x);
  q.trail = max(p.trail, max(w.x, BLOW_PRESSED * w.y));
  q.ground = p.ground * (1.0 - BLOW_FRESH_DARK * w.z * w.x);
  q.wet = max(p.wet, BLOW_FRESH_WET * w.z * w.x * (1.0 - p.snow));
  return q;
}
