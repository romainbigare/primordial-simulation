// The flood's water: ONE look for every liquid a flood puts over land, the wave's moving torrent (lib/torrent.wgsl, the
// wave's canvas) and the standing sheet it leaves (colour.wgsl, the map). Muddy brown water that streaks along its
// current, with the sun and sky on its small waves, mats of debris that gather in the shallows, and lines of tan foam; the
// current's speed (0 still .. 1 a torrent) sets how streaked, how rough and how littered it is. It reads the photographs
// of the small waves and of the debris through `water_at` and `surge_at`, which the program that includes it defines over
// its own textures (wave.wgsl its canvas's, tex.wgsl the map's). Colours in linear light.

// The torrent's lit water (the sheet's own colours, flood_map.wgsl), linear, its froth, the dark gaps of the froth, and the ground wetted by it.
const TORRENT_WATER_RGB = 0.6 * FLOOD_BODY + 0.4 * FLOOD_BODY_DEEP; const FLOOD_FOAM_RGB = vec3f(0.5, 0.39, 0.27);
const FLOOD_GAP_RGB = vec3f(0.04, 0.03, 0.019); const FLOOD_WET_RGB = vec3f(0.03, 0.023, 0.015);
// The flood water's colour where the sun's light on its surface is `sun` (1 flat), the share of its streaks that are
// pale `streak` (0..1) and the debris' mats `mats` (0..1) float on it.
fn flood_water(sun: f32, streak: f32, mats: f32) -> vec3f {
  let water = TORRENT_WATER_RGB * (0.55 + 0.45 * sun) * (0.7 + 0.6 * streak);
  return mix(water, FLOOD_GAP_RGB * 0.8, 0.8 * mats);
}

// How streaked and how rough a still flood is, against a torrent's (1).
const CALM_STREAK = 0.35; const CALM_ROUGH = 0.45;
// The photographs repeat every this many m (as tex.wgsl lays them: the sea's first size, the debris'); each size of the
// small waves is turned from the last by `WAVE_TURN_K` radians, so no tile's repeat shows.
const SEA_M = 8.0; const DEBRIS_M = 1.2; const WAVE_TURN_K = 0.9;
// The share of the debris' mats.
const FLOOD_MATS = 0.9;
// From `FAR_E.x` to `.y` m a pixel the torrent's relief fades by `FAR_FLAT`, its colour brightens by `FAR_BRIGHT` and it
// reflects `FAR_GLOSS` more of the sky.
const FAR_E = vec2f(2.0, 10.0); const FAR_FLAT = 0.8; const FAR_BRIGHT = 0.15; const FAR_GLOSS = 0.6;
const NOISE_K = 911;

// The turn of `WAVE_TURN_K` radians `k` times, as a matrix (which stands the photograph's slopes in the wave's frame by
// its transpose).
fn turned(k: f32) -> mat2x2f {
  let t = WAVE_TURN_K * k;
  return mat2x2f(cos(t), sin(t), -sin(t), cos(t));
}

// The slope of the small waves on the liquid at `q` m, seen at `e` m a pixel: east and south, as the map's sea's, at
// sizes up to the kilometre (each larger one gentler).
fn sea_slope(q: vec2f, e: f32, way: mat2x2f) -> vec2f {
  var s = vec2f(0.0);
  for (var k = 0; k < rolled(5); k++) {
    let side = SEA_M * pow(5.0, f32(k));
    let shown = shows_at(0.25 * side, e);
    if (shown > 0.0) {
      let turn = turned(0.7 * f32(k) + 0.3);
      s += shown * 0.9 * pow(0.7, f32(k)) * (transpose(turn) * (water_at(q, side, 0, e, turn * way).rg - 0.5));
    }
  }
  return s;
}


// What a flood tells of a place (`flood_body`): its place in the water's frame (`q`, m: along the way it runs, then across
// it, carried with the water), how far behind its front (`x`, in `radius`s: shallow near its edge, 0 at the bore; a
// standing sheet is far behind any), the length that sets its features (`radius`, m), the way it runs (`toward`, a unit
// vector, east and south), the speed of its current (`speed`, 0 still .. 1 a torrent), how deep it is (`depth`, 0..1: its
// cover) and how wet the ground it left is (`wet`, 0..1).
struct Torrent { q: vec2f, x: f32, radius: f32, toward: vec2f, speed: f32, depth: f32, wet: f32 }

// The body of a flood's water: its colour (rgb), the share of it streaked pale (`streak`) and under mats of debris
// (`mats`), and the slope of its surface (`slope`, east and south).
struct FloodBody { rgb: vec3f, streak: f32, flow: f32, mats: f32, big: vec2f, slope: vec2f }

// The flood water at `pl`, seen at `e` m a pixel, its pattern drawn out along its way by `way`: its streaks, the sun and
// sky on its small waves (rougher the faster it runs, `CALM_ROUGH` of that when still), and its mats of debris.
fn flood_body(pl: Torrent, way: mat2x2f, e: f32) -> FloodBody {
  let radius = pl.radius;
  let q = pl.q;
  // The flow's lines bend across the way it runs (slow noise), and its streaks are long and thin, the more the faster it runs.
  let bent = q + vec2f(0.0, 0.1 * radius * noise(vec2f(q.x / (0.6 * radius), q.y / (0.25 * radius)), NOISE_K + 40).x);
  // (Across the current the streaks are as wide as the current is slow: a torrent's are long and thin, a still flood's blots.)
  let across = mix(vec2f(0.25, 0.1), vec2f(0.03, 0.01), pl.speed);
  let flow = 0.6 * noise(vec2f(bent.x / (0.5 * radius), bent.y / (across.x * radius)), NOISE_K + 41).x + 0.4 * noise(vec2f(bent.x / (0.15 * radius), bent.y / (across.y * radius)), NOISE_K + 42).x;
  let streak = 0.5 + 0.5 * flow * mix(CALM_STREAK, 1.0, pl.speed);
  let swirl = noise(q / (0.25 * radius), NOISE_K + 43);
  // (Seen from far a flood is flat and glossy, not relief: its slopes fade out with the pixel.)
  let far = ease(FAR_E.x, FAR_E.y, e);
  let rough = mix(CALM_ROUGH, 1.0, pl.speed);
  let big = (1.0 - FAR_FLAT * far) * rough * (0.15 * swirl.yz + 0.05 * flow * pl.toward);
  let small = (1.0 - FAR_FLAT * far) * rough * 1.3 * sea_slope(bent, e, way);
  let n = normalize(vec3f(-(big + small), 1.0));
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 1.6);
  // Mats of debris: clumps (noise a few percent of the flood across, drawn out along the flow), thickest near the front
  // and in the shallows, textured by the photograph's bark and wood.
  let clump = noise(vec2f(bent.x / (0.1 * radius), bent.y / (0.035 * radius)), NOISE_K + 44).x + 0.4 * noise(vec2f(bent.x / (0.03 * radius), bent.y / (0.012 * radius)), NOISE_K + 45).x;
  let mats = ease(0.15, 0.6, clump) * (0.25 + 0.75 * exp(-pl.x / 0.5)) * FLOOD_MATS;
  let fleck = 4.0 * pow(surge_at(bent, DEBRIS_M, 2, e, mat2x2f(1.0, 0.0, 0.0, 1.0)).rgb, vec3f(2.2));
  var rgb = (1.0 + FAR_BRIGHT * far) * flood_water(sun, streak, mats) + (0.5 + FAR_GLOSS * far) * surface_seen(big + small, vec3f(0.0, 0.0, 1.0), 0.0);
  rgb = mix(rgb, dot(fleck, vec3f(1.0 / 3.0)) * TORRENT_WATER_RGB * 1.8, mats * 0.6);
  return FloodBody(rgb, streak, flow, mats, big, small);
}

// Foam over flood water `rgb` that is `depth` m deep at `q` m: flecks of foam gathered into slicks where the water is
// slack, and at its shore (under `SHORE_M` of depth) a lace of pale foam broken into ragged tongues with a line of wrack
// (dark sticks and reeds) at the waterline. `mats` of the water lie under debris. The surface rises `rise` m across a
// pixel there: a band of the shore is no wider in depth than `SHORE_M.y`, so a pixel that spans more of the depth holds
// it only in part, and the lace and the wrack fade as the pixel outgrows them (they are no line from far).
const SLICK_M = 90.0;
const SHORE_FOAM_RGB = vec3f(0.36, 0.3, 0.22); const SHORE_WRACK_RGB = vec3f(0.07, 0.055, 0.04); const SHORE_M = vec2f(0.03, 0.3);
// (The finer noises are of the lattice that is exact at any zoom, draw.wgsl `lat`: a place far from the map's corner is
// no float's step.)
fn flood_lines(rgb: vec3f, q: vec2f, depth: f32, e: f32, speed: f32, mats: f32, rise: f32) -> vec3f {
  let slick = ease(-0.1, 0.6, noise(q / SLICK_M, NOISE_K + 52).x) * mix(1.0, 0.5, speed);
  let flecks = ease(0.3, 0.8, noise_l(lat_turned(1.3, vec2f(0.23)), NOISE_K + 55).x * shows_at(1.3, e) + 0.5 * noise_l(lat_turned(0.4, vec2f(0.61)), NOISE_K + 56).x * shows_at(0.4, e));
  let lace = ease(-0.25, 0.45, noise_l(lat_turned(2.2, vec2f(0.77)), NOISE_K + 84).x * shows_at(2.2, e) + 0.7 * noise_l(lat_turned(0.6, vec2f(0.19)), NOISE_K + 85).x * shows_at(0.6, e));
  let kept = SHORE_M.y / (SHORE_M.y + rise);
  let fringe = kept * (1.0 - ease(SHORE_M.x, SHORE_M.y, depth)) * (0.3 + 0.7 * lace);
  let waterline = kept * (1.0 - ease(0.0, 0.07, depth)) * (0.55 + 0.45 * lace);
  let foam = clamp(0.12 * slick * flecks + 0.3 * fringe + 0.25 * waterline, 0.0, 1.0) * (1.0 - 0.6 * mats);
  let sticks = ease(0.25, 0.65, noise_l(lat_turned(0.8, vec2f(0.53)), NOISE_K + 86).x + 0.5 * noise_l(lat_turned(0.27, vec2f(0.89)), NOISE_K + 87).x) * shows_at(0.3, e);
  let wrack = kept * (1.0 - ease(SHORE_M.x, 0.45 * SHORE_M.y, depth)) * sticks;
  return mix(mix(rgb, SHORE_FOAM_RGB, foam), SHORE_WRACK_RGB, 0.6 * wrack);
}
