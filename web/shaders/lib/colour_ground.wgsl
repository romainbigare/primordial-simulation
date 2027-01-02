// Shell-rich sand drains above the swash. The surface dries white while the
// wave-washed edge keeps the gold of wet sand and reflects the sky.
// Dry mineral sand reflects more light on sheltered shores.
const QUARTZ_SHARE = vec2f(0.68, 0.94);
const WHITE_SAND = vec3f(0.962, 0.904, 0.759);
const WHITE_SHARE = vec2f(0.06, 0.35);
const SHELL_SAND = vec3f(0.84, 0.66, 0.405);
const SWASH_SAND = vec3f(0.73, 0.477, 0.236);
const SHELL_SORT = 0.18; // Share of the local mineral sand left among the shells.
fn beach_colour(p: Spot, grain: vec3f, coast: f32) -> vec3f {
  if (!styled()) { return mix(SAND, p.bed, grain.x); }
  let sand = mix(BEACH_SAND, min(p.ground * BEACH_LIFT, vec3f(1.0)), BEACH_OWN);
  let sorted = clamp(p.grain.x, 0.0, 1.0);
  let dry = mix(SHELL_SAND, sand, SHELL_SORT * (1.0 - sorted));
  let shell = mix(dry, SWASH_SAND, ease(SWASH_DRY, FILM_FROM, grain.z));
  return mix(sand, p.bed, grain.x) + coast * (shell - sand);
}

// The high wash leaves a broken, narrow line on sea shores. Its height follows
// the waves, and its gaps leave the sand open. The same line places driftwood.
const SHELL_WRACK_UP = vec2f(1.25, 0.22); // Centre and half-width in run-ups.
const SHELL_WRACK_PATCH_M = 18.0; const SHELL_WRACK_BREAK_M = 4.0;
const SHELL_WRACK_RGB = vec3f(0.34, 0.29, 0.21); const SHELL_WRACK_OPACITY = 0.32;
fn beach_drift(p: Spot, shell: f32) -> vec2f {
  if (p.sand <= 0.0) { return vec2f(0.0); }
  let waves = waves_of(p.sea, p.fetch);
  let reach = run_up(waves, p.shore_slope);
  let tufts = ease(shell * (STORM_RUN_UP - 1.0) * reach, STORM_RUN_UP * reach, p.over);
  let shown = shows_at(SHELL_WRACK_PATCH_M, p.e);
  let coast = p.sand * p.sea;
  if (p.depth > 0.0 || coast <= 0.0 || shown <= 0.0) { return vec2f(tufts, 0.0); }
  let up = p.over / max(reach, 1e-6);
  let bend = 0.08 * noise_l(lat_turned(SHELL_WRACK_PATCH_M, vec2f(0.0)), scene_stream(421)).x;
  let line = ease(SHELL_WRACK_UP.y, 0.0, abs(up - SHELL_WRACK_UP.x - bend));
  let breaks = ease(-0.05, 0.35, noise_l(lat_turned(SHELL_WRACK_PATCH_M, vec2f(0.4)), scene_stream(422)).x);
  let wrack = coast * line * breaks * shown * ease(SWASH_DRY, 0.0, p.swash.x) * (1.0 - p.rock);
  return vec2f(mix(tufts, 1.0, wrack), wrack);
}
// Fine pieces on the same high-wash line, with gaps on a smaller scale.
fn beach_wrack(g: vec3f, p: Spot, wrack: f32) -> vec3f {
  if (wrack <= 0.0 || unseen(SHELL_WRACK_BREAK_M)) { return g; }
  let bits = ease(-0.25, 0.3, noise_l(lat_turned(SHELL_WRACK_BREAK_M, vec2f(0.2)), scene_stream(423)).x);
  return mix(g, SHELL_WRACK_RGB, SHELL_WRACK_OPACITY * wrack * bits * shows_at(SHELL_WRACK_BREAK_M, p.e));
}

// Warm, dry loose ground ranges from gravelly ochre to pale sandy soil. Moist,
// cool ground keeps its own colour; plant cover and exposed bed are drawn later.
const DRY_GROUND_K = vec2f(285.0, 299.0);
const DRY_GROUND_WET = vec2f(0.08, 0.4);
const DRY_GROUND_FILLED = vec2f(0.2, 0.65);
const DRY_GRAVEL = vec3f(0.41, 0.221, 0.174);
const DRY_SOIL = vec3f(0.54, 0.284, 0.137);
const DRY_SAND = vec3f(0.72, 0.429, 0.193);
const DRY_GROUND_MIX = 0.55;
fn dry_ground(p: Spot) -> f32 {
  return ease(DRY_GROUND_K.x, DRY_GROUND_K.y, p.t)
    * ease(DRY_GROUND_WET.y, DRY_GROUND_WET.x, p.wet)
    * ease(DRY_GROUND_FILLED.y, DRY_GROUND_FILLED.x, p.filled)
    * (1.0 - p.sand) * (1.0 - p.rock) * select(1.0, 0.0, p.depth > 0.0);
}
fn dry_ground_colour(p: Spot) -> vec3f {
  let gravel = mix(DRY_SOIL, DRY_GRAVEL, lag_of(p));
  return mix(gravel, DRY_SAND, sandy_of(p.grain));
}

// Deposited sand keeps a pale crest and deeper, muted hollows. Its thickness
// is the same deposit that raises the terrain; the sun still lights its slopes.
// A few grain diameters tint the soil. At four centimetres an apron can mask part
// of the substrate, but only metre-scale deposits acquire the full ridge material.
const DUNE_SKIN_M = vec2f(0.001, 0.04);
const DUNE_SKIN_SHARE = 0.58;
const DUNE_COVER_M = vec2f(0.2, 4.0);
const DUNE_CREST_M = vec2f(5.0, 85.0);
const DUNE_HOLLOW_RGB = vec3f(0.40, 0.194, 0.147);
const DUNE_BODY_RGB = vec3f(0.72, 0.393, 0.19);
const DUNE_CREST_RGB = vec3f(0.81, 0.605, 0.323);
const DUNE_WET_RGB = vec3f(0.325, 0.194, 0.162);
const DUNE_WETNESS = vec2f(0.1, 0.7);
const DUNE_WET_MIX = 0.5;
const DUNE_HOLLOW_SHARE = 0.4;
const DUNE_SMOOTH = 0.65;
// Ripples cross the deposit direction and fade before a pixel resolves their spacing.
const DUNE_RIPPLE_M = 1.4;
const DUNE_RIPPLE_BEND_M = 30.0;
const DUNE_RIPPLE_GAIN = 0.045;
// The relief's real slope distinguishes a gently rising stoss from a lee face.
const DUNE_FACE_SLOPE = vec2f(0.015, 0.16);
const DUNE_LEE_SHADE = 0.12;
const DUNE_STOSS_LIGHT = 0.035;
const DUNE_GRAIN_VARIATION = 0.07;
const DUNE_RIPPLE_DRY = vec2f(0.2, 0.7);
fn dune_share(p: Spot) -> f32 {
  let skin = DUNE_SKIN_SHARE * ease(DUNE_SKIN_M.x, DUNE_SKIN_M.y, p.dune);
  return mix(skin, 1.0, ease(DUNE_COVER_M.x, DUNE_COVER_M.y, p.dune))
    * (1.0 - p.sand) * (1.0 - p.rock) * select(1.0, 0.0, p.depth > 0.0);
}
fn dune_colour(p: Spot) -> vec3f {
  let crest = ease(DUNE_CREST_M.x, DUNE_CREST_M.y, p.dune);
  let hollow = (1.0 - crest) * DUNE_HOLLOW_SHARE;
  // A fossil has a known formation wind; a modern fall line alone has no upwind sign.
  let face = dot(p.dune_slope, p.dune_way) * p.dune_fossil;
  let lee = ease(DUNE_FACE_SLOPE.x, DUNE_FACE_SLOPE.y, -face);
  let stoss = ease(DUNE_FACE_SLOPE.x, DUNE_FACE_SLOPE.y, face);
  let grain = 1.0 + DUNE_GRAIN_VARIATION * clamp(p.place_n, -1.0, 1.0);
  let dry = mix(mix(DUNE_BODY_RGB, DUNE_HOLLOW_RGB, hollow), DUNE_CREST_RGB, crest)
    * grain * (1.0 - DUNE_LEE_SHADE * lee + DUNE_STOSS_LIGHT * stoss);
  let wet = ease(DUNE_WETNESS.x, DUNE_WETNESS.y, max(p.wet, p.filled));
  return mix(dry, DUNE_WET_RGB, DUNE_WET_MIX * wet);
}
fn dune_ripple(p: Spot, dune: f32) -> f32 {
  let dry = 1.0 - ease(DUNE_RIPPLE_DRY.x, DUNE_RIPPLE_DRY.y, max(p.wet, p.filled));
  let shown = shows_at(DUNE_RIPPLE_M, p.e) * dune * dry * (1.0 - clamp(p.canopy, 0.0, 1.0));
  if (shown <= 0.0 || dot(p.dune_way, p.dune_way) < 0.5) { return 1.0; }
  let bend = noise(p.at / DUNE_RIPPLE_BEND_M, 211).x;
  let phase = dot(p.at, p.dune_way) / DUNE_RIPPLE_M + bend;
  return 1.0 + DUNE_RIPPLE_GAIN * shown * sin(2.0 * PI * phase);
}

// The washes under the marks follow clay, local cover and moisture. A trail
// or a channel exposes its own ground. These are pigments in linear light.
const LOAM_PAINT = vec3f(0.495, 0.283, 0.155);
const CLAY_PAINT = vec3f(0.405, 0.177, 0.134);
const GRASS_PAINT = vec3f(0.328, 0.44, 0.103);
const SHADE_PAINT = vec3f(0.086, 0.257, 0.143);
// Pale, mineral ground along the low coastal apron. Shade, deep
// humus and fine mud shelter the darker soil from bleaching.
const APRON_M = vec2f(2.0, 105.0);
const APRON_PAINT = vec3f(0.846, 0.541, 0.308);
const SOIL_WASH = 0.54; const SOIL_CLAY_SHARE = vec2f(0.1, 0.58);
const MEADOW_K = vec2f(267.0, 282.0); const MEADOW_COVER = vec2f(0.012, 0.56);
const MEADOW_SHADE = vec2f(0.55, 0.62); const MEADOW_WASH = 0.82;
// Raised flecks sit inside broader cool and warm deposits in the soil.
const DAB_M = 0.29; const DAB_STREAM = 759;
const FLECK = mat2x2f(6.0, 3.5, -2.0, 13.0);
const DAB_COOL = vec3f(0.39, 0.83, 1.09); const DAB_HOT = vec3f(1.52, 1.22, 0.78);
// At altitude the loose mantle thins and fragments of the local bed show
// through. Use the underlying slope for drainage and the smaller folds for
// broken edges. The same fraction selects stony ground at walking scale.
const SOIL_GRADE = vec2f(0.075, 0.57);
const SOIL_FOOT_M = vec2f(90.0, 820.0);
const SILT_PAINT = vec3f(0.178, 0.129, 0.077);
const SOIL_OCHRE = vec3f(0.54, 0.30, 0.139);
const SOIL_SHALE = vec3f(0.307, 0.310, 0.362);
fn stone_soil(p: Spot) -> f32 {
  let peak = alpine_height(p.z, earth.view.z);
  let ledge = mix(p.shore_slope, p.slope / max(earth.look.x, 0.001), 0.32);
  let drain = smoothstep(SOIL_GRADE.x, SOIL_GRADE.y, ledge + 0.11 * peak);
  return drain * (0.48 + 0.52 * peak) * (1.0 - 0.72 * saturate(p.wet)) * (1.0 - saturate(p.sand));
}

fn ground_wash(p: Spot, soil_rgb: vec3f, running: bool) -> vec3f {
  let earth_colour = mix(LOAM_PAINT, CLAY_PAINT, smoothstep(SOIL_CLAY_SHARE.x, SOIL_CLAY_SHARE.y, p.grain.y));
  let low = 1.0 - smoothstep(APRON_M.x, APRON_M.y, max(0.0, p.z - earth.view.z));
  let sun = low * (1.0 - saturate(p.canopy + p.low)) * (1.0 - humus(p.grain.z)) * (1.0 - p.wet);
  let exposed = mix(soil_rgb, earth_colour, SOIL_WASH * (1.0 - dry_ground(p)));
  let foot = smoothstep(SOIL_FOOT_M.x, SOIL_FOOT_M.y, p.z - earth.view.z);
  let peak = alpine_height(p.z, earth.view.z);
  let rock = stone_soil(p);
  let damp = (1.0 - foot) * (1.0 - rock) * saturate(p.wet + 0.47 * p.filled);
  let deposit = mix(exposed, SILT_PAINT, 0.72 * damp);
  let base = mix(deposit, APRON_PAINT, 0.67 * sun * (1.0 - p.rock));
  let bed = select(p.ground, p.bed, dot(p.bed, p.bed) > 0.0);
  let mineral = mix(mix(SOIL_OCHRE, SOIL_SHALE, peak), bed, 0.34);
  let talus = mix(base, mineral, rock);
  let turf = mix(GRASS_PAINT, vec3f(0.49, 0.421, 0.188), foot * (0.35 + 0.65 * peak));
  let meadow = mix(turf, SHADE_PAINT, saturate(dot(MEADOW_SHADE, vec2f(p.canopy, p.wet))));
  let living = saturate(p.low + p.canopy);
  let site = smoothstep(MEADOW_COVER.x, MEADOW_COVER.y, living) * smoothstep(MEADOW_K.x, MEADOW_K.y, p.t);
  let cleared = select(max(p.trail, p.sand), 1.0, running || p.depth > 0.0);
  let flat = mix(talus, meadow, site * (1.0 - cleared) * MEADOW_WASH * (1.0 - 0.57 * rock));
  let shows = shows_at(DAB_M, p.e);
  if (shows <= 0.0) { return flat; }
  let pool = noise_l(lat_turned(DAB_M, vec2f(0.0)), DAB_STREAM).x;
  let grain = noise_l(lat(FLECK, vec2f(0.0)), DAB_STREAM + 1);
  let flecks = shows_at(0.091, p.e);
  let cut = clamp(dot(grain.yz, vec2f(0.053, 0.083)), -0.21, 0.21);
  let pigment = mix(DAB_COOL, DAB_HOT, smoothstep(-0.71, 0.68, pool + flecks * 0.43 * grain.x));
  let strength = mix(0.47, 1.0, site) * shows;
  return flat * mix(vec3f(1.0), pigment * (1.0 + flecks * cut), strength);
}

const COMPOSE_WIND_SOIL = 0.07;
fn ground_of(p: Spot, running: bool) -> Ground {
  var g: Ground;
  g.rgb = p.ground;
  g.kind = BARE;
  g.warm = 1.0;
  g.grain = grain_seen(p);
  // Ground the plants cover whole shows none of its soil, bed, stones or things: none of them is drawn. The
  // waves' swash (`swash_of`) strips the plants where it runs as far as its waves are high against the sea's: the sea's
  // swash bares its beach, a lake's small waves leave its plants standing to the water.
  var stripped = waves_strip(p, p.swash.x);
  var grain = vec3f(0.0);
  var coast = 0.0;
  if (p.sand > 0.0) {
    grain = shore_grain(p);
    if (styled()) {
      g.shell = tropical_sand(p, grain);
      coast = g.shell / max(p.sand, 1e-6);
      if (p.depth <= 0.0) {
        // Clean quartz beaches stay pale outside the tropical shell
        // belt. Keep muddy deltas, gravel, cliff faces and lake shores.
        // Wave sorting in shore_grain already removes the silt fraction.
        // A deposit can supply clean sand even where shells cannot collect.
        let washed_beach = p.sand * p.sea * saturate(1.0 - grain.x - grain.y);
        let clean = washed_beach * (1.0 - max(p.mouth, p.mud)) * (1.0 - p.ice);
        let quartz = clean * mix(QUARTZ_SHARE.x, QUARTZ_SHARE.y, p.shell_reach);
        let strand = max(quartz, ease(WHITE_SHARE.x, WHITE_SHARE.y, g.shell)) * (1.0 - p.rock);
        g.white = strand * (1.0 - ease(SWASH_DRY, 1.0, p.swash.x));
        // The storm strip is kept open below the first tufts on a shell beach.
        let reach = run_up(waves_of(p.sea, p.fetch), p.shore_slope);
        stripped = max(stripped, max(washed_beach, strand * (1.0 - ease(reach, STORM_RUN_UP * reach, over_level(p)))));
      }
    }
  }
  let plants = p.cover.a * stands_in(p.depth, 0.0) * (1.0 - stripped);
  if (plants >= 1.0) { return Ground(p.cover.rgb / p.cover.a, 0.0, PLANTS, 1.0, g.grain, seen_of(p, 1.0), wet_through(p), 0.0, 0.0); }
  g.rgb = mix(g.rgb, TUNDRA, ease(278.0, 266.0, p.t) * 0.7);
  g.rgb = mix(g.rgb, UPLAND, ease(1200.0, 2600.0, p.z) * 0.5);
  var dune = 0.0;
  if (styled()) {
    g.rgb = mix(ground_wash(p, g.rgb, running), dry_ground_colour(p), DRY_GROUND_MIX * dry_ground(p));
    // Fine aligned variation belongs to exposed loose soil, below the real plants.
    g.rgb *= 1.0 + COMPOSE_WIND_SOIL * p.wind_gap * (1.0 - min(p.canopy, 1.0));
    dune = select(dune_share(p), 0.0, running);
    g.rgb = mix(g.rgb, dune_colour(p), dune);
    g.warm *= 1.0 - dune;
  }
  // In the style a beach of sand is the loose ground's own colour lightened toward washed sand (`BEACH_OWN`); of pebbles,
  // the colour of the bed they are worn from; of mud, the loose ground's own (`shore_grain`).
  if (p.sand > 0.0) {
    g.rgb = mix(g.rgb, beach_colour(p, grain, coast), p.sand * (1.0 - grain.y));
    g.rgb = mix(g.rgb, WHITE_SAND, g.white);
    g.warm = (1.0 - p.sand * (1.0 - grain.y)) * (1.0 - g.white);
  }
  // In the style the soil has its grain (crag.wgsl `floor_of`). Where the loose ground thins its bed shows, in the
  // style as slabs or, where steep, a cliff's face (`rock_face`); it holds plants only in its cracks. Slope alone
  // never bares the ground.
  let steep = p.slope / earth.look.x;
  var bed = p.bed;
  var drift = vec2f(0.0);
  if (styled()) {
    drift = beach_drift(p, g.shell);
    // Thin loose ground shows its lag of stones from above (`lag_of`): the lightness of the rock's photograph, which
    // bare bed shows too, as far as the photograph shows at the pixel (from afar it is its mean: nothing is read).
    let lag = lag_of(p) * (1.0 - min(p.canopy, 1.0)) * rock_shows(p.e);
    var stones_seen = vec3f(1.0);
    if (p.rock > 0.0 || lag > 0.0) { stones_seen = rock_detail(p.e); }
    let lagged = 1.0 + LAG_SEEN * lag * (dot(stones_seen, LUMA) - 1.0);
    // A burn scar takes the floor (burn.wgsl `burnt_floor`) and as much of the soil's own tint.
    let textured = floor_of(g.rgb, p.e, p.canopy * (1.0 - p.trail), p.needle * (1.0 - p.trail), p.wet, p.wet_forest, g.grain, vec2f(p.basin, p.hollow)) * soil_detail(p, drift.x) * lagged;
    let floor = mix(textured, g.rgb, DUNE_SMOOTH * dune) * dune_ripple(p, dune) * (1.0 - TRAIL_PACKED * p.trail);
    let burnt = burnt_floor(floor, p);
    // The ash and char lie thin: the ground's own grain shows through them by `SCAR_GRAIN` of its lightness.
    let grain_seen = dot(floor, LUMA) / max(dot(g.rgb, LUMA), 1e-6);
    g.rgb = beach_wrack(burnt.rgb * mix(1.0, grain_seen, SCAR_GRAIN * burnt.a), p, drift.y * (1.0 - plants));
    g.warm *= 1.0 - burnt.a;
    // Exposed bed takes the same moisture and swash response as its loose stones.
    if (p.rock > 0.0) {
      bed = rock_face(p.bed, p.z + p.rock_h, p.at, steep, p.e, alpine_of(p) * ease(0.1, 0.6, steep)) * stones_seen;
      let rock_wet = max(p.swash.x, p.wet);
      if (rock_wet > 0.0) { bed = wet_stone(bed, p.shade, rock_wet, 0.0); }
    }
  }
  g.rgb = mix(g.rgb, bed, p.rock);
  if (styled()) { g.rgb = washed(g.rgb, p.wash); }
  if (p.rock > 0.5) { g.kind = ROCK; }
  g.bare = 1.0 - plants;
  g.seen = seen_of(p, plants);
  g.peat = wet_through(p);
  // A channel places its stones with their wet line and wakes in river_on. The
  // submerged bed keeps its gravel photograph, clear of dry objects and plants.
  if (running) { return g; }
  // Stones over it (stone.wgsl): scree, on bare bed, and in a channel; none on a beach.
  if (styled()) {
    let thin = 1.0 - ease(0.0, SCREE_LOOSE_M, p.loose);
    let alpine_thin = 1.0 - ease(0.0, ALPINE_SCREE_LOOSE_M, p.loose);
    let scree = max(max(SCREE * ease(SCREE_FROM, SCREE_FULL, steep) * mix(thin * thin, alpine_thin, alpine_of(p)) * p.below, PAVEMENT * lag_of(p)), max(STONES_ON_BED * p.rock, p.blocks)) * (1.0 - p.sand);
    let sunk = SUNK_MOST * ease(0.0, SUNK_LOOSE_M, p.loose);
    // The scree's angular blocks, then the channel's worn stones, from one place in the code, as wet as the swash leaves them
    // (and a channel's, as its ground is soaked). (Dry open ground's
    // stones are the things on the ground, things.wgsl `objects`.)
    for (var k = 0; k < rolled(2); k++) {
      var s = Stony(scree * (1.0 - plants), SCREE_STONE_M, 1.0, 0.0, sunk, STONE_RARE, p.swash.x);
      if (k == 1) { s = Stony(p.stony * (1.0 - p.sand), p.stone, p.small, p.worn, BED_SUNK, 0.0, max(soaked(p), p.swash.x)); }
      let st = stones(p.e, s, DRY, sooted(select(min(p.bed * SCREE_LIFT, vec3f(1.0)), p.bed, k == 1), p), 61 + 8 * k);
      g.rgb = mix(g.rgb, st.rgb / max(st.a, 1e-4), st.a);
    }
    // Loose matter lies below the large fragments. Plants cover their feet
    // once, in the cover pass common to all ground.
    let groups = arranged_objects(dry_filler(g.rgb, p, 1.0 - plants), p, 1.0 - plants, drift.y);
    g.rgb = groups.rgb;
    if (groups.a > 0.5) { g.kind = ROCK; }
  }
  if (plants > 0.0) { g.rgb = mix(g.rgb, p.cover.rgb / p.cover.a, plants); }
  if (plants >= 0.5) { g.kind = PLANTS; }
  return g;
}

// How soaked the ground of spot p is, 0..1: as wet as the field says, and wetter the nearer it lies over the liquid's
// surface (the capillary fringe); soaked under it.
fn soaked(p: Spot) -> f32 { return 1.0 - (1.0 - p.wet) * (1.0 - exp(-p.over / FRINGE_M)); }

// Waves run up a shore past the still level and soak it to their run-up (water.wgsl `run_up`), the run-up ragged along
// the shore by `SWASH_VARY` of itself over `SWASH_VARY_M` (the waves' groups) and a third of that over a fifth of it:
// the sand is soaked at the water's edge and drier up the swash, `SWASH_DRY` soaked at its top, where it dries out over
// the last `SWASH_EDGE` of it; the film on it lies `SWASH_CALM` calmer than standing liquid. The last bore leaves foam
// up `BORE_REACH` of the run-up: a soft band at the water's edge `BORE_EDGE_M` wide, broken where the clumps' noise
// falls (`BORE_EDGE` of it white), and small clumps where two octaves of noise `BORE_CLUMP_M` across pass a level that
// rises from `BORE_DENSE` at the water's edge to `BORE_SPARSE` at the band's top, over `BORE_SOFT` of it, `BORE_FOAM`
// of them white.
const SWASH_VARY = 0.25; const SWASH_VARY_M = 12.0; const SWASH_DRY = 0.4; const SWASH_EDGE = 0.25;
const SWASH_CALM = 0.8;
const BORE_REACH = 0.15; const BORE_CLUMP_M = 0.7; const BORE_DENSE = 0.75; const BORE_SPARSE = 1.2;
const BORE_SOFT = 0.3; const BORE_FOAM = 0.5; const BORE_EDGE = 0.3; const BORE_EDGE_M = 0.8;
// The swash on ground `over` m over standing liquid (`NO_LIQUID_M` far from any), `sea` of it the sea's, of slope
// `slope` (rise over run), at `at` seen at `e` m a pixel: how soaked it leaves the ground, and the
// share of it the last bore's foam covers (from afar, where its clumps do not show, their mean).
fn swash_of(over: f32, waves: vec2f, slope: f32, at: vec2f, e: f32) -> vec2f {
  let reach = run_up(waves, slope);
  if (over >= (1.0 + 1.4 * SWASH_VARY) * reach) { return vec2f(0.0); }
  let ragged = noise_turned(at / SWASH_VARY_M, 111) + 0.35 * noise_turned(at / (0.2 * SWASH_VARY_M), 113);
  let up = over / (reach * (1.0 + SWASH_VARY * ragged));
  let wet = mix(1.0, SWASH_DRY, min(up, 1.0)) * (1.0 - ease(1.0 - SWASH_EDGE, 1.0, up));
  let band = 1.0 - ease(0.0, BORE_REACH, up);
  let edge = BORE_EDGE / BORE_FOAM * (1.0 - ease(0.0, max(BORE_EDGE_M, e), over / max(slope, 1e-3)));
  var foam = 0.3 * edge;
  if (band > 0.0 && !unseen(BORE_CLUMP_M)) {
    let level = mix(BORE_SPARSE, BORE_DENSE, band);
    let n = noise_l(lat_turned(BORE_CLUMP_M, vec2f(0.0)), 112).x + 0.4 * noise_l(lat_turned(0.35 * BORE_CLUMP_M, vec2f(0.5)), 114).x;
    let clumps = smoothstep(level, level + BORE_SOFT, n);
    let shows = shows_at(BORE_CLUMP_M, e);
    foam = max(band * mix(0.2 * (1.0 - level), clumps, shows), edge * mix(0.3, ease(0.1, 0.6, n), shows));
  }
  // Sheltered lake waves leave fewer bubbles. Even on open coasts,
  // separate fronts reach the shore, leaving quiet gaps between them.
  let breaker = ease(-0.65, 0.68, ragged) * min(1.0, waves.x / SEA_WAVE.x);
  return vec2f(wet, foam * breaker);
}

// Ground g soaked to s, lit by `lit` (its shade's multiplier): its bare part (on peat its soil seen, `wets`) the darker the more soaked (and in the
// style tinted by its grain as far as it takes the tint, and darkened by its organic matter as far as its soil is seen,
// style.wgsl `bare_tint`).
fn soil(g: Ground, s: f32, lit: f32) -> vec3f {
  let tint = select(vec3f(1.0), bare_tint(g.bare * g.warm, g.seen * g.warm, g.grain), styled());
  return lit_by(g.rgb * (1.0 - WET_DARK * s * wets(g)) * tint, lit);
}

// Colour `c` (linear) lit by `lit`; in the style, with its cool shade and warm light (style.wgsl `relief_tint`).
fn lit_by(c: vec3f, lit: f32) -> vec3f { return select(c * lit, relief_tint(c, lit), styled()); }

// The light on ground of slope `slope` (as drawn) that the sun lights `x` times as much as flat ground, over the light
// on flat ground: no more than `LIT_MOST`, and no less than the sky's light on it, `SKY_LIGHT` of the light on flat
// ground times the share of the sky the slope sees, (1 + cos slope) / 2 (an even sky, Liu and Jordan 1963). So a slope
// turned away from the sun is lit by the sky alone, the less the steeper, and still shows its shape.
const SKY_LIGHT = 0.4; const LIT_MOST = 1.45;
fn light(x: f32, slope: f32) -> f32 {
  let steep = EXAGGERATE * slope;
  return clamp(x, SKY_LIGHT * 0.5 * (1.0 + 1.0 / sqrt(1.0 + steep * steep)), LIT_MOST);
}

// Whether the colour of spot p reads its ground: always over the liquid; under it, where any of its bed shows through
// (no bed shows through water deeper than shows any of it).
fn reads_ground(p: Spot) -> bool {
  if (p.depth <= 0.0) { return true; }
  if (styled()) { return exp(-2.0 * CLEAR_ATTENUATION.b * p.depth) > SHOWS; }
  return through(p.depth).b > SHOWS;
}

// The ground spot p's colour reads (`ground_of`), the bed of running water where `running` (always read); black where
// it is not read.
// Each pixel's colours read it at one place in the code (land.wgsl `fs`), so its rock and stones are compiled once.
fn ground_for(p: Spot, running: bool) -> Ground {
  if (!running && !reads_ground(p)) { return Ground(vec3f(0.0), 1.0, BARE, 1.0, p.grain, 1.0, 0.0, 0.0, 0.0); }
  // Water and its bed do not inherit a scar calculated for the adjacent dry part of the pixel.
  var surface = p;
  if (running || p.depth > 0.0) { surface.scar = vec4f(0.0); }
  return ground_of(surface, running);
}

// Bare steep ground shows its relief `BARE_RELIEF` more (its slopes' light and shade drawn that much stronger), fully
// from the slope `BARE_STEEP.y`, none under `.x`: no plants soften it, and a fresh scarp or a crater's wall stands out.
const BARE_RELIEF = 0.8; const BARE_STEEP = vec2f(0.2, 0.6);
// High ground shows its relief more strongly. Height is above the sea, not an absolute world coordinate.
const ALPINE_RELIEF = 0.46;
fn alpine_of(p: Spot) -> f32 { return alpine_detail(p.z, earth.view.z, p.e); }
// The light on spot p over the light on flat ground, in the view drawn (`light`, in the style `relief_light`): on its
// ground (`lit_at`), and on snow lying over it (`snow_light_at`: snow shows the relief as `snow_lit` says, and hides
// the plants, so its steep ground is bare).
fn lit_at(p: Spot) -> f32 { return lit_on(p, 0.0, (1.0 - p.cover.a) * ease(BARE_STEEP.x, BARE_STEEP.y, p.slope)); }
fn snow_light_at(p: Spot) -> f32 { return lit_on(p, 1.0, ease(BARE_STEEP.x, BARE_STEEP.y, p.slope)); }
// The Earth light trades some of the steep-side gain for more separation on hills and room for the walls' fill light.
const EARTH_HILL_RELIEF = 1.37; const EARTH_WALL_RELIEF = 0.2;
fn lit_on(p: Spot, snow: f32, bare: f32) -> f32 {
  let departure = snow_lit(p.shade, snow) - 1.0;
  if (styled()) {
    return filled(relief_light(1.0 + departure * (EARTH_HILL_RELIEF + (EARTH_WALL_RELIEF + ALPINE_RELIEF * alpine_of(p)) * bare)), p.fill);
  }
  return light(1.0 + departure * (1.0 + BARE_RELIEF * bare), p.slope);
}
