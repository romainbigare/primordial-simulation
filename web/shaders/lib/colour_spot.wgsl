// The map's colours (web/src/fields.ts, web/src/land.ts): what is at a point of the map (`Spot`) turned into the colour
// of the ground there, lit from the north-west, under the liquid that stands on it (water.wgsl), and into its map class;
// then into the view drawn. One rule for every way the map is drawn (earth.wgsl, land.wgsl); the viewer, not the core,
// decides what counts as sea, river, desert. Colours are reflectances and light is linear until the view drawn turns
// them into the screen's bytes, once (`in_view_of`, draw.wgsl `srgb`).

struct Earth {
  // How the fields are read: the slope is read this many times as steep (a texel's slope over a short run is steeper
  // than the map shows it, web/src/land.ts); the melting point of the frozen cover, K, by which a texel's own
  // temperature lays snow near it (0: the ice of the cells alone); a shore by the sea is sand up to this height over
  // the liquid, m; the bytes of a layer view over which an empty spot fades into a full one.
  look: vec4f,
  // What is drawn: the view (0 the Earth's colours, 1 a layer over them); the stops of the layer's
  // ramp; the sea's level, m (the live map: the lowest body's); and where the layer is of the soil (drawn on dry
  // ground alone, `in_view_of`) 1, or from 2 on which of the layers the live map finds at each point (live_map.wgsl
  // `layer_at`, earth.ts `GROUND_LAYERS`).
  view: vec4f,
  // Where the map drawn lies in the world: its top-left corner and its size, m.
  place: vec4f,
  // Where a pixel of the target lies in the world (land.wgsl): the origin of the draw, m (a whole multiple of 1024 m,
  // field-window.ts `frameOf`), the metres a pixel of the target takes and the metres a pixel of the screen takes,
  // which the detail drawn is chosen by; and the world's point under the target's first pixel, m from the origin, then the north and south edges in degrees north.
  frame: vec4f, corner: vec4f,
  // The open sea's colour, which the page shows beyond the world's edge (web/src/field-window.ts `openSea`), display
  // colour 0..1 in rgb, and the world scene seed as an exact 24-bit integer in w.
  sea: vec4f,
  // The layer's ramp, display colours 0..255.
  ramp: array<vec4f, 10>,
}
@group(0) @binding(1) var<uniform> earth: Earth;

// A world-specific stream for a scene arrangement. The low 30 bits leave room for local positive offsets.
fn scene_stream(k: i32) -> i32 { return i32(lowbias_mix(u32(earth.sea.w) ^ lowbias_mix(u32(k))) & 0x3fffffffu); }

// The map classes (web/src/earth.ts CLASSES).
const DEEP = 0u; const SHALLOW = 1u; const LAKE = 2u; const RIVER = 3u; const ICE = 4u;
const ROCK = 5u; const BARE = 6u; const PLANTS = 7u;

// The reflectances (red, green, blue) of the hand rules' grounds: dry sand (0.3 to 0.5, quartz the most), the pale
// ground of the cold and of the heights (fresh snow's is season.wgsl `SNOW`); from memory (Bowker and others 1985).
const SAND = vec3f(0.45, 0.40, 0.30); const TUNDRA = vec3f(0.30, 0.31, 0.26); const UPLAND = vec3f(0.30, 0.27, 0.21);
// A beach (`beach`) lies on ground whose slope (rise over run) is under `BEACH_SLOPE`, none where it passes
// `ROCK_SLOPE` (a steep coast is a rock shore: waves carry the sand away), and on loose ground at least `BEACH_LOOSE_M`
// deep (sand is the load the wear laid at the shore); by a lake up to `LAKE_BEACH` of the sea's height over its level
// (smaller waves).
// It reaches up the shore as far as its height times the share of `BEACH_DEEP_M` the loose ground is deep, so it is
// wide where the shore's load lies deep and thin where little lies, and at least as far as the storms' swash
// (`STORM_RUN_UP`), which works it.
const BEACH_LOOSE_M = 0.5; const LAKE_BEACH = 0.3; const BEACH_DEEP_M = 4.0;
// Water standing deeper than this, m, is the deep sea's.
const DEEP_SEA_M = 200.0;
// Soaked bare ground reflects this much less than dry (Lobell and Asner 2002: about half); a film of liquid starts to
// shine on it from this share of soaking on.
const WET_DARK = 0.5;
const FILM_FROM = 0.8;
// A bed that sends back less than this share of its light (half a display level of 255) does not show.
const SHOWS = 0.002;
// The share of beach sand on ground `sea_over` m over the sea's surface and `over` m over the nearest liquid's, `sea` of
// its shore the sea's, of slope `slope` (rise over run) on `loose` m of loose ground: sand by the sea up to `high` m
// over it and under it (the shallows' bed), by a lake up to `LAKE_BEACH` of that over its level, on gentle loose
// ground only, and at least up to the storms' swash of its waves `waves` (water.wgsl `waves_of`). A body that holds
// no liquid has no level (view/src/table.rs), so no dry basin is drawn as sand.
fn beach(sea: f32, sea_over: f32, over: f32, slope: f32, loose: f32, high: f32, waves: vec2f) -> f32 {
  let reach = high * max(ease(0.0, BEACH_DEEP_M, loose), 1e-3);
  let storm = STORM_RUN_UP * run_up(waves, slope);
  let shore = max(sea * (1.0 - ease(0.0, max(reach, storm), sea_over)), (1.0 - sea) * (1.0 - ease(0.0, max(LAKE_BEACH * reach, storm), over)));
  return shore * (1.0 - ease(BEACH_SLOPE, ROCK_SLOPE, slope)) * ease(0.0, BEACH_LOOSE_M, loose);
}

// What a shore is made of, read from what the page knows of it. A beach's slope is set by its grain: fine sand rests
// near 0.02, coarse sand near 0.1, pebbles from about 0.15 (Bascom 1951), so a shore steeper than `GRAVEL_SLOPE.x` is of
// pebbles by `GRAVEL_SLOPE.y`, and a channel that carries stones (`Spot.stony`, `STONY_PEBBLES` of its places holding
// one) lays them at its mouth; a lake's flattest shores (from `MUD_SLOPE.x` down to `.y`), where its small waves do not
// winnow the fines out, are of mud. The share of pebbles, of mud, and how soaked the shore is (by the liquid's fringe
// and the swash; under the liquid, all).
// A shore of a fine deposit (`laid_share`) is mud too, as far as its waves are lower than `WINNOW_M`: a wave stirs the
// fines off its bed and the backwash carries them out, so mud flats lie where the waves are small (from memory).
const GRAVEL_SLOPE = vec2f(0.07, 0.14); const STONY_PEBBLES = 0.3; const MUD_SLOPE = vec2f(0.03, 0.01); const WINNOW_M = 0.5;
// Local shelter reduces the wave height that sorts a sea shore; swell still reaches sheltered water.
const SHELTERED_WAVE_SHARE = 0.25;
fn shore_grain(p: Spot) -> vec3f {
  let slope = p.shore_slope;
  let pebbles = max(ease(GRAVEL_SLOPE.x, GRAVEL_SLOPE.y, slope), ease(0.0, STONY_PEBBLES, p.stony));
  let exposure = mix(1.0, mix(SHELTERED_WAVE_SHARE, 1.0, p.coast_exposure), p.sea);
  let sorting_wave = waves_of(p.sea, p.fetch).x * exposure;
  let fine_laid = laid_share(p) * (1.0 - sandy_of(p.grain)) * (1.0 - ease(0.0, WINNOW_M, sorting_wave));
  let mud = (1.0 - pebbles) * max((1.0 - p.sea) * ease(MUD_SLOPE.x, MUD_SLOPE.y, slope), fine_laid);
  return vec3f(pebbles, mud, select(max(soaked(p), p.swash.x), 1.0, p.depth > 0.0));
}

// Pale shell sand and its clear shallows share the same warm sea coast. Temperature is local, in K.
// A river's silt clouds the water by TROPICAL_SILT g/m³. Its deposits persist after the plume clears.
// This is the share of the shore material, so the caller scales it by the extent of the beach (p.sand).
const TROPICAL_K = vec2f(290.0, 299.0);
const TROPICAL_SILT = 5.0;
fn tropical_coast(p: Spot, grain: vec3f) -> f32 {
  let warm = ease(TROPICAL_K.x, TROPICAL_K.y, p.t) * p.sea;
  let river = max(max(p.river, p.mouth), ease(0.0, TROPICAL_SILT, p.load));
  let covered = max(max(p.ice, p.mud), max(laid_share(p), river));
  return tropics(earth.corner.zw, p.at.y / earth.place.w) * warm * (1.0 - covered) * max(1.0 - grain.x - grain.y, 0.0);
}

// Shell-rich sand remains on an open tropical shore, with more where local terrain shelters it.
const EXPOSED_SHELL_SHARE = 0.65;
fn tropical_sand(p: Spot, grain: vec3f) -> f32 {
  return p.sand * p.shell_reach * tropical_coast(p, grain) * mix(1.0, EXPOSED_SHELL_SHARE, ease(0.0, 1.0, p.coast_exposure));
}

// Loose ground of coarse grain is sand: the grain's share from `DRIFT_COARSE`, all of it from `DRIFT_COARSE_FULL`. How
// far loose ground of grain `grain` (`Spot.grain`) is sand, 0..1.
const DRIFT_COARSE = 0.45; const DRIFT_COARSE_FULL = 0.8;
fn sandy_of(grain: vec4f) -> f32 { return ease(DRIFT_COARSE, DRIFT_COARSE_FULL, grain.x); }

// The load the liquid laid (`Spot.deposit`) shows as a deposit from `LAID_M.x` deep, all of it from `.y` (thinner, it
// is the creep that fills the foot of a slope, and the ground's own soil is worked into it), as far as the water
// reaches it: all of it to `FLOOD_FULL` of `FLOOD_M` over the nearest water, standing or running, none from `FLOOD_M`
// (`over_level`; a river's floods rise a metre or three over its banks, from memory: a delta's top is its floods'
// surface). Higher, the load laid long ago is soil. A load laid in the last years (`laid_new`: whole under
// `NEW_LOG_YEARS.x` of the decimal logarithm of the years its loose ground has lain, none from `.y`) is a sheet of its
// own: no soil is worked into it yet, so it shows from `LAID_NEW_M.x` deep (all of it from `.y`), and a surge that laid
// it ran up as high as `SURGE_REACH_M` over the sea (a tsunami's run-up is tens of metres; Synolakis and Bernard 2006).
const LAID_M = vec2f(0.5, 3.0); const FLOOD_M = 3.0; const FLOOD_FULL = 0.5;
const NEW_LOG_YEARS = vec2f(0.0, 1.0); const LAID_NEW_M = vec2f(0.04, 0.25); const SURGE_REACH_M = 60.0;
// How high spot p lies over the nearest water, m: over the liquid about it (`Spot.over`, known by the ponds' shores
// and a channel's banks), and no higher than over the sea's level, which a low coast stands over however far from its
// shore.
fn over_level(p: Spot) -> f32 { return min(p.over, max(p.z - earth.view.z, 0.0)); }
// How new spot p's deposit is, 0..1: laid within the last year or so.
fn laid_new(p: Spot) -> f32 { return ease(NEW_LOG_YEARS.y, NEW_LOG_YEARS.x, p.deposit.y); }
// The share of spot p's ground that is a deposit, 0..1.
fn laid_share(p: Spot) -> f32 {
  let fresh = laid_new(p);
  let reach = mix(FLOOD_M, SURGE_REACH_M, fresh);
  return ease(mix(LAID_M.x, LAID_NEW_M.x, fresh), mix(LAID_M.y, LAID_NEW_M.y, fresh), p.deposit.x) * ease(reach, FLOOD_FULL * reach, over_level(p));
}
// A deposit is fresh (bare, its ripples sharp) where the water still works it, within `REWORK_M` of its surface, and
// where its loose ground has lain no more than 10^`FRESH_LOG_YEARS.x` years, old from 10^`.y` (plants and a soil take
// a bare deposit in decades to centuries; from memory). How fresh spot p's deposit is, 0..1.
const REWORK_M = 0.3; const FRESH_LOG_YEARS = vec2f(1.5, 3.5);
fn laid_fresh(p: Spot) -> f32 {
  return max(ease(REWORK_M, 0.0, over_level(p)), ease(FRESH_LOG_YEARS.y, FRESH_LOG_YEARS.x, p.deposit.y));
}
// The share of spot p's ground that is a fresh deposit (`laid_share`, `laid_fresh`), 0..1.
fn laid_fresh_share(p: Spot) -> f32 { return laid_share(p) * laid_fresh(p); }
// A deposit's liquid stands at its surface where it lies no higher over the water than the liquid rises up its pores
// over the water table, the capillary fringe: about `MARSH_RISE_M.x` in fine grain (silt rises 1 to 3 m), `.y` in sand
// (Bear 1972, from memory), all of it soaked to its surface from `MARSH_FULL` of that down. So a low delta, a flood
// plain and a lagoon's shore are a marsh: soaked among their plants as peat is (`peat_of`), its pools between them
// (`puddles`), and the plants that stand in wet ground stand there (cover_field.wgsl `Beneath.soaked`). How far spot p
// is a marsh, 0..1.
const MARSH_RISE_M = vec2f(2.5, 0.3); const MARSH_FULL = 0.6;
fn marsh_of(p: Spot) -> f32 {
  let rise = mix(MARSH_RISE_M.x, MARSH_RISE_M.y, sandy_of(p.grain));
  return laid_share(p) * ease(rise, MARSH_FULL * rise, over_level(p));
}
// How far spot p's liquid stands at its surface among its plants: peat, or a deposit's marsh.
fn wet_through(p: Spot) -> f32 { return max(peat_of(p), marsh_of(p)); }
// The grain of spot p's soil as it is seen (`Spot.grain`): a fresh deposit holds next to no organic matter yet, so
// it is not darkened by it (style.wgsl `humus`).
fn grain_seen(p: Spot) -> vec4f { return vec4f(p.grain.xy, p.grain.z * (1.0 - laid_fresh_share(p)), p.grain.w); }

// Bare sand reaches up a beach to `STORM_RUN_UP` times the waves' run-up (water.wgsl `run_up`): a storm's swash keeps
// plants and their drift off it (its waves some three times as high).
const STORM_RUN_UP = 3.0;

// Whether the view drawn is the Earth's colours, which take the style step (style.wgsl).
fn styled() -> bool { return earth.view.x == 0.0; }

// The layer's ramp (`earth.ramp`, `earth.view.y` stops).
fn ramp_layer(t: f32) -> vec3f {
  let n = u32(earth.view.y);
  let x = clamp(t, 0.0, 1.0) * f32(n - 1u); let i = min(u32(x), n - 2u);
  return mix(earth.ramp[i].rgb, earth.ramp[i + 1u].rgb, x - f32(i));
}


// What the colour of a point of the map reads.
struct Spot {
  // The depth of the liquid standing there, m (0: none); the ground's height over the liquid's surface, m (0 under
  // it); the share of the liquid that is the sea's; how wet the ground is, 0..1.
  depth: f32, over: f32, sea: f32, wet: f32,
  // The frozen cover of its liquid (standing or running), 0..1, as its cells' share left unmelted there (the snow on
  // dry ground is the compose's: season.wgsl); the ground's temperature, K; the ground's own reflectance; the plants on
  // it as far as they are not drawn one by one: their reflectance times the share of the ground they cover, and
  // that share; the ground's height, m; its slope (rise over run); the light on it over the light on flat ground.
  ice: f32, t: f32, ground: vec3f, cover: vec4f, z: f32, slope: f32, shade: f32,
  // The tiles' slope without fine relief, for shore materials and waves.
  shore_slope: f32,
  // The visible living alpine part of cover, premultiplied, kept apart from cured grass.
  alpine_living: vec4f,
  // The fill light on it (`fill_shade`).
  fill: f32,
  // Beach sand on it and a river through it, 0..1, and the river's depth, m; how much of a river's mouth it is, 0..1
  // (river_spots.wgsl `MOUTH_CALM`).
  // Room for tufts and the fraction that can bear flowers.
  tuft_site: vec2f, sand: f32, river: f32, river_depth: f32, mouth: f32,
  // The reflectance of its bed; the share of the bed that shows (rock.wgsl `bed_shows`); the depth of its loose
  // ground, m; and of its channel's stones there (stone.wgsl `Stony`): the largest's size as drawn, m, what each is
  // of that size, the share of the places that hold one (0: none), how round the channel has worn them, 0..1, and
  // the share of a scree's places that hold a block fallen into a steep reach; the line of the cells' snow its snow
  // comes at on dry ground (land_state.wgsl `snow_line_at`); and how far the point lies below the bed that sheds its
  // scree, `BELOW_LEAST`..1 (crag.wgsl).
  bed: vec3f, rock: f32, loose: f32, stone: f32, small: f32, stony: f32, worn: f32, blocks: f32, snow_line: f32, below: f32,
  // Direction and eligibility of a local stone group (xy down, z cliff, w outlet).
  stone_group: vec4f,
  // Pixel offset from the fixed pass-anchored outlet group, m.
  outlet_offset: vec2f,
  // Share clear of both live channel threads for landscape groups and their shadows.
  landscape_clear: f32,
  // Height of the exposed rock's fine drawn surface over the terrain, m; it does not move the water or data layers.
  rock_h: f32,
  // The share of the ground the tallest plants' crowns close over it (their litter lies under them), the share of it
  // and the ground about it under woody crowns whose leaves fall this month (cover_field.wgsl `CoverAt.shed`), and the
  // share of its plants' cover of kinds that stand in liquid there and the depth they stand in, m (`CoverAt.wet`), and
  // the share of the liquid's surface the herbs that stand in it deeper than they are tall cover with their floating
  // leaves (land.wgsl); the share of it the woody plants' crowns cover as the field draws them (`CoverAt.far`).
  canopy: f32, shed: f32, needle: f32, wading: f32, reach: f32, pads: f32, far: f32,
  // Warm wet mature-canopy opportunity and recent rain, each 0..1.
  wet_forest: f32,
  // Local shore exposure: 0 sheltered, 1 open.
  coast_exposure: f32,
  shell_reach: f32,
  // The fetch of the lake beside it, m (water.wgsl `waves_of`; 0 where none is known: no waves).
  fetch: f32,
  // How soaked the waves' swash leaves it, and the share of it the foam of the last bore covers, 0..1 (`swash_of`).
  swash: vec2f,
  // The largest stone the point's channel moves, m (0: none), and the share of woody crowns about a channel's bar,
  // whose dead wood the floods leave on it, 0..1.
  moved: f32, driftwood: f32,
  // Where it lies in the world, m, the place the fields held per terrain sample are read for it (rock.wgsl
  // `sample_place`) and the noise there (`Place.n`), and the metres a pixel takes there (for the ripples of a liquid's
  // surface).
  at: vec2f, place: vec2f, place_n: f32, e: f32,
  // Its loose ground's grain: the shares of coarse and of fine grain, of organic matter, and how slowly its pores pass
  // liquid (the decimal logarithm of 1 m/s over their conductivity; view/src/ground/rock.rs); and the share of its
  // pores the soil's liquid fills, 0..1 (land_state.wgsl `State`); how deep the load the liquid laid lies on it, m, and the
  // decimal logarithm of the years its loose ground has lain (rock.wgsl `laid_at`); and the load its liquid carries,
  // g/m³ (rock_flows.wgsl `load_of`, `plume_at`).
  grain: vec4f, filled: f32, deposit: vec2f, load: f32,
  // Retained wind deposit depth, m, its transport direction and terrain slope east and south.
  dune: f32, dune_way: vec2f, dune_slope: vec2f, dune_fossil: f32,
  // The shared exposed-ground wind group, signed for aligned soil streaks.
  wind_gap: f32,
  // Recorded dead woody stock at this patch, as a share of the full debris density.
  dead_wood: f32,
  // The share of its liquid that is a flood's silt-laden water, 0..1 (flood_ways.wgsl `sheet_mud`): the rest is the clear
  // water the flood runs into.
  mud: f32,
  // How low it lies among the hollows of its ground, 0..1, even (relief.wgsl `Relief`), and its change across a pixel
  // along the screen's axes; how low it lies among the ground's basins, 0..1, even; the share of the ground the low
  // plants cover there on their mean (cover_field.wgsl `CoverAt.low`); the share of it a dry wash's pale floor takes
  // (gullies.wgsl `Gullies.wash`).
  hollow: f32, hollow_d: vec2f, basin: f32, low: f32, wash: f32,
  // The share of it under a burn scar, and how much of the scar is char, ash and scorched soil, 0..1 (burn.wgsl
  // `burnt_spot`; none where no program draws the marks of fire).
  scar: vec4f,
  // The share of it trodden bare by the animals' trails or torn bare by a god tool's mark, 0..1 (trail.wgsl, live_spots.wgsl `trodden`, `blown`).
  trail: f32,
}
// A spot's shaded colour (linear light), its shade's multiplier and its map class.
struct Shaded { rgb: vec3f, m: f32, kind: u32 }

// The colour of the ground of spot p, unlit: its own colour, tinted by the hand rules of cold, height and sand, and its bed
// where it shows; its stones; and over all the plants (its cover, as far as liquid over their roots leaves them on the
// bed, draw.wgsl `stands_in`; the cover's field holds how the bed holds them). The snow on dry ground is the compose's
// (season.wgsl). The share of it that is bare, its map class, the share of its bare part that takes the soil's tint
// (`soil`: a beach's sand keeps its own colour), its loose ground's grain (`Spot.grain`), and the share of it whose
// soil is seen from above: its bare part, and `SWARD_GAP` of its low plants, the gaps between their leaves; and how far
// its liquid stands at its surface among its plants (`wet_through`: peat, a marsh). The share of shell sand
// underfoot also gives the shallows their colour (`sand_shoal`).
struct Ground { rgb: vec3f, bare: f32, kind: u32, warm: f32, grain: vec4f, seen: f32, peat: f32, shell: f32, white: f32 }
// The share of the ground under low plants seen from above through the gaps between their leaves: exp(-0.5 LAI) for a
// sward of leaf area index 2 (Monsi and Saeki 1953). Crowns of trees hide their floor (`Spot.canopy`).
const SWARD_GAP = 0.35;
// The share of the ground of spot p, whose share `plants` is plants, seen from above (`Ground.seen`).
fn seen_of(p: Spot, plants: f32) -> f32 { return 1.0 - plants + SWARD_GAP * max(plants - min(p.canopy, 1.0), 0.0); }
// Ground whose pores stay full and whose soil is rich in organic matter is peat: its liquid stands at its surface, among
// its low plants as in its open ground, so its soil seen is soaked and its film and pools lie between the plants
// (`puddles`). How far spot p is peat, 0..1: as its pores are full from `PEAT_FILLED` to all, times how dark its organic
// matter makes its soil (style.wgsl `humus`).
const PEAT_FILLED = 0.9;
fn peat_of(p: Spot) -> f32 { return ease(PEAT_FILLED, 1.0, p.filled) * humus(p.grain.z); }
// The share of ground g whose soil shows soaked: its bare part, on peat its soil seen.
fn wets(g: Ground) -> f32 { return mix(g.bare, g.seen, g.peat); }
// The share of the plants of spot p that the waves strip where their swash soaks the ground `soak` (`swash_of`; all
// of it under the liquid): as much as its waves are high against the sea's.
fn waves_strip(p: Spot, soak: f32) -> f32 { return min(soak / SWASH_DRY, 1.0) * waves_of(p.sea, p.fetch).x / SEA_WAVE.x; }

// The ground a trail wears: its soil's own colour packed and darkened by `TRAIL_PACKED` (compaction and a lost litter's colour).
const TRAIL_PACKED = 0.18;
