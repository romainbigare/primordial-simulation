// Water seen from above: a flat surface over its bed. Light that reaches the bed and comes back is absorbed on the
// way down and up (Beer–Lambert), red the most and blue the least, so the bed shows through the shallows and fades with
// depth into the colour of deep water; the surface reflects a little of the sky by the angle it is seen at (Fresnel,
// in Schlick's form, Schlick 1994) and the sun where a ripple faces it. A sea, a lake and a river are the same water;
// water is turbid with the load it carries (`loaded_k`, `loaded_deep`).

// The diffuse attenuation of clear water for red, green and blue light, 1/m (Jerlov's oceanic water; Pope and Fry 1997
// for pure water), and the light that comes back from water too deep to show its bed (linear, a reflectance).
const ATTENUATION = vec3f(0.35, 0.07, 0.03);
const DEEP_WATER = vec3f(0.0044, 0.027, 0.107);
// The share of light a liquid's surface reflects straight up (Fresnel at normal incidence, refractive index 1.33); the
// sky's light seen at its zenith and at its horizon, which a surface reflects as it is turned (a clear sky is bluest
// and darkest overhead and paler towards the horizon: Rayleigh scattering over a longer path), and the sun's (linear,
// over the light of sunlit flat ground).
const REFLECT_UP = 0.02;
const SKY = vec3f(0.61, 0.73, 0.87);
const SKY_ZENITH = vec3f(0.42, 0.58, 0.86); const SKY_HORIZON = vec3f(0.78, 0.84, 0.90);
const SUN = vec3f(1.0, 0.96, 0.83);
// The sun shows in a wave as sharply as this power of the cosine between its slope and the half-way light, at most
// this share of its light (the sun's disc is small: a glint is a sparkle, not a sheet).
const GLINT_POWER = 150.0;
const GLINT_MOST = 0.4;
// Waves too small for the pixel to show still reflect more of the sky and the sun on the mean than a flat surface: a
// surface of mean square slope s² seen from the map's view reflects `ROUGH_SKY` s² more of the sky's light and
// `ROUGH_GLINT` s² of the sun's (the mean of `surface_seen` over the water's waves, fitted for slopes of 0.05 to 0.3).
const ROUGH_SKY = 0.35; const ROUGH_GLINT = 0.04;

// The way to the eye of the map's angled view: from the south, 35 degrees above the horizon (the sprites' camera,
// web/textures/SOURCES.md), east, south and up.
const MAP_VIEW = vec3f(0.0, 0.8192, 0.5736);

// What a liquid's surface of slope g (east, south) adds of the sky and the sun lit from the north-west (`LIGHT`), seen
// from straight above.
fn surface_light(g: vec2f) -> vec3f { return surface_seen(g, vec3f(0.0, 0.0, 1.0), 0.0); }

// The same seen from the way `view` (a unit vector, east, south and up), with waves of mean square slope `hidden` too
// small to show (`ROUGH_SKY`): the sky it mirrors by the way it reflects the eye's ray (`SKY_ZENITH`).
fn surface_seen(g: vec2f, view: vec3f, hidden: f32) -> vec3f {
  let n = normalize(vec3f(-g, 1.0));
  let cosine = dot(n, view);
  let fresnel = REFLECT_UP + (1.0 - REFLECT_UP) * pow(1.0 - max(cosine, 0.0), 5.0);
  let ray = 2.0 * cosine * n - view;
  let sky = mix(SKY_HORIZON, SKY_ZENITH, clamp(ray.z, 0.0, 1.0));
  let half_way = normalize(LIGHT + view);
  let glint = pow(max(dot(n, half_way), 0.0), GLINT_POWER);
  return (fresnel + ROUGH_SKY * hidden) * sky + (GLINT_MOST * glint + ROUGH_GLINT * hidden) * SUN;
}

// A lake's and the sea's ripples in the style (the owner's choice over the waves' tiles, tex.wgsl `waves_read`): their
// longest wavelength, m, the octaves below it (each half as long, the last 3 cm: a phone zoomed to 2 cm a pixel sees
// ripples, not the blur of 25 cm ones), and the slope of each.
const RIPPLE_LONGEST_M = 8.0;
const RIPPLE_OCTAVES = 9;
const RIPPLE_SLOPE = 0.05;

// The slope (east, south) of a liquid's surface at the pixel, seen at `e` m a pixel: octaves of ripples fixed
// in the world, each turned from the last so they stand in no grid, each fading out as it shrinks below a few pixels
// (it would only flicker).
fn ripples(e: f32) -> vec2f {
  var g = vec2f(0.0);
  var wave = RIPPLE_LONGEST_M;
  // The octave's turn from the world's axes; a turn of about 37 degrees between octaves.
  var rot = mat2x2f(1.0, 0.0, 0.0, 1.0);
  let turn = mat2x2f(0.8, 0.6, -0.6, 0.8);
  for (var k = 0; k < RIPPLE_OCTAVES; k++) {
    // An octave fades out by half its wavelength a pixel: none shows in a draw of pixels that large (draw.wgsl
    // `LEAST_E`).
    if (least_e() >= 0.5 * wave) { break; }
    let shown = 1.0 - ease(wave / 8.0, wave / 2.0, e);
    if (shown > 0.0) { g += shown * RIPPLE_SLOPE * (transpose(rot) * noise_l(lat(rot * (1.0 / wave), vec2f(0.0)), k).yz); }
    wave *= 0.5;
    rot = turn * rot;
  }
  return g;
}

// The wind roughens standing liquid unevenly, and a rougher patch sends back more of the bright sky near the horizon,
// a calmer one less (seen from the air a lake is streaked and blotched by its wind; from memory): gusts run in lanes
// along the wind (`WIND_WAY`, a unit vector east and south) `GUST_LANE_M.x` long and `.y` wide, and cat's paws,
// patches `PAW_M` across, `PAW` as strong, roughen it between them; close, the wind's streaks lie along it in lines
// `WINDROW_M.y` apart and some `WINDROW_M.x` long (windrows, Langmuir 1938), `WINDROW_W` of the noise wide (no
// narrower than a pixel and a half), `WINDROW` as rough. Where the wind roughens it by r (`gusts`, about -1..1, 0 on
// the mean) the surface sends back `GUST_SHEEN` r more of the sky's light, and its ripples are `GUST_RIPPLE` r steeper.
const WIND_WAY = vec2f(0.91, 0.415); const GUST_LANE_M = vec2f(2400.0, 450.0); const PAW_M = 150.0; const PAW = 0.7;
const WINDROW_M = vec2f(400.0, 30.0); const WINDROW_W = 0.1; const WINDROW = 1.0;
const GUST_SHEEN = 0.008; const GUST_RIPPLE = 0.6;
const GUST_STREAM = 220; const PAW_STREAM = 221; const WINDROW_STREAM = 222;
// A patch of the wind's roughness shows from `SWAY_PX.x` pixels across, fully from `.y`: smaller, it reads as a stain,
// not as water.
const SWAY_PX = vec2f(6.0, 16.0);
fn sway_shows(size: f32, e: f32) -> f32 { return select(ease(SWAY_PX.x * e, SWAY_PX.y * e, size), 0.0, least_e() >= size / SWAY_PX.x); }
// The lattice of cells `size.x` m long along the wind and `size.y` m across it.
fn wind_lat(size: vec2f) -> Lat {
  return lat(mat2x2f(WIND_WAY.x / size.x, -WIND_WAY.y / size.y, WIND_WAY.y / size.x, WIND_WAY.x / size.y), vec2f(0.0));
}
fn gusts(e: f32) -> f32 {
  var r = 0.0;
  let lanes = sway_shows(GUST_LANE_M.y, e);
  if (lanes > 0.0) { r += lanes * noise_l(wind_lat(GUST_LANE_M), GUST_STREAM).x; }
  let paws = sway_shows(PAW_M, e);
  if (paws > 0.0) { r += PAW * paws * noise_l(lat_turned(PAW_M, vec2f(0.0)), PAW_STREAM).x; }
  let rows = sway_shows(WINDROW_M.y, e);
  if (rows > 0.0) {
    let n = noise_l(wind_lat(WINDROW_M), WINDROW_STREAM);
    // (The noise's change across a pixel, from its slope along and across the wind.)
    let px = length(n.yz / WINDROW_M) * e;
    r += WINDROW * rows * (1.0 - smoothstep(0.0, max(WINDROW_W, 1.5 * px), abs(n.x)));
  }
  return r;
}

// The open sea's swell runs with the wind (its waves `SEA_WAVE` long), its crests bent by `SWELL_BEND` of a wavelength
// over noise `SWELL_BEND_M` across and stronger and weaker along them by `SWELL_GROUPS` of that noise (a swell comes
// in groups); where a crest's face is turned to the sun it sends back `SWELL_SHEEN` more of the sky's light, less on
// its back. It shows as its wavelength takes the pixels a patch of the wind's does (`SWAY_PX`). The share of that
// sheen at the pixel at `at`, seen at `e` m a pixel, -1..1.
const SWELL_BEND = 0.8; const SWELL_BEND_M = 350.0; const SWELL_GROUPS = 0.5; const SWELL_SHEEN = 0.009; const SWELL_STREAM = 223;
fn swell(at: vec2f, e: f32) -> f32 {
  let shown = sway_shows(SEA_WAVE.y, e);
  if (shown <= 0.0) { return 0.0; }
  let n = noise_l(lat_turned(SWELL_BEND_M, vec2f(0.0)), SWELL_STREAM).x;
  let phase = 2.0 * PI * (dot(at, WIND_WAY) / SEA_WAVE.y + SWELL_BEND * n);
  return shown * (1.0 - SWELL_GROUPS + SWELL_GROUPS * n) * sin(phase);
}

// The bed under standing liquid is drawn as uneven as a real one, which the samples are too coarse to hold: the depth
// its colour reads moves by up to `BED_SWAY` of itself either way (as its logarithm) by the noise of its samples' place
// (rock.wgsl `Place.n`, from a kilometre down), so the open water shows banks and deeps and the shallows break into
// irregular shoals; its waterline stays where it is. The share of its depth the colour reads where that noise is `n`.
const BED_SWAY = 0.35;
fn bed_sway(n: f32) -> f32 { return exp(BED_SWAY * n); }

// The share of the light that crosses `depth` m of standing water down to its bed and back, for red, green and blue.
fn through(depth: f32) -> vec3f { return exp(-2.0 * ATTENUATION * depth); }

// Bed `bed` (linear, lit) seen through `depth` m of standing water (0: a wet film) whose surface has slope g, carrying
// `load` g/m³.
fn water_over(bed: vec3f, depth: f32, g: vec2f, load: f32) -> vec3f {
  return seen_through(bed, depth, g, loaded_k(ATTENUATION, load), loaded_deep(DEEP_WATER, load));
}

// Running water holds what it washed from the soil, the dissolved organic matter that takes the blue most: a stream
// that carries no load attenuates as the clearer inland waters do, a few tenths per m (Kirk 1994, from memory).
const RUNNING_CLEAR = vec3f(0.5, 0.25, 0.5);
// The load a liquid carries in suspension attenuates its light by `LOAD_ATTENUATION` per m for each g/m³ (the specific
// attenuation of suspended mineral grains, some 0.03 to 0.1 m²/g; Kirk 1994, from memory), about even over the colours
// (silt scatters and takes them alike; the blue a little more): water carrying 10 g/m³ still shows a bed a metre down,
// at 100 g/m³ none past a few decimetres.
const LOAD_ATTENUATION = vec3f(0.05, 0.052, 0.056);
// What comes back from water too deep to show its bed moves to what its grains send back, `LOADED_WATER` (a muddy
// river's water-leaving reflectance, about 0.1 in the red, a little less in the green and blue: the brown-grey of silt;
// from memory), as its load over its load and `LOAD_HALF` g/m³ (the reflectance of turbid water saturates with its
// load: Nechad and others 2010).
const LOADED_WATER = vec3f(0.13, 0.105, 0.07); const LOAD_HALF = 50.0;
// The attenuation `k` of water, 1/m, carrying `load` g/m³.
// The water of a tsunami's flood, one look for the wave that carries it (wave.wgsl) and the water it leaves standing on
// the land (live_map.wgsl): thick with mud, `FLOOD_RGB` (linear) where it is seen as the wave's turbid body, and as the
// map's water it carries `FLOOD_LOAD_G` g/m³ (core/src/edit/surge.rs `FLOOD_LOAD`).
const FLOOD_RGB = vec3f(0.15, 0.13, 0.085); const FLOOD_LOAD_G = 100.0;
// The flood water that stands over the land (`FLOOD_LOAD_G` of load), seen from above: slow swirls of paler and darker
// mud in patches `FLOOD_SWIRL_M` m across (the water's own pattern: a flood's streaks of suspended silt, Kirk 1994, from
// memory), mats of debris (`FLOOD_MAT_M` across) that gather in the shallows, and lines of tan foam where the water
// slows and thins along its margin and in slicks, `FLOOD_FOAM_M` apart. `water` is the water as the lake's optics paint
// it, `depth` its depth, m, `e` m a pixel.
const FLOOD_SWIRL_M = vec3f(220.0, 45.0, 9.0); const FLOOD_MAT_M = vec2f(14.0, 3.5); const FLOOD_FOAM_M = 28.0;
// The share of a lake's small waves and sheen a flood's sheet keeps.
const FLOOD_CALM = 0.3;
const FLOOD_DEBRIS_RGB = vec3f(0.045, 0.03, 0.018); const FLOOD_TAN_RGB = vec3f(0.42, 0.33, 0.22);
fn flood_standing(water: vec3f, depth: f32, e: f32) -> vec3f {
  let shallow = 1.0 - ease(0.08, 0.9, depth);
  let swirl = 0.5 * noise_l(lat_turned(FLOOD_SWIRL_M.x, vec2f(0.1)), 120).x + 0.35 * noise_l(lat_turned(FLOOD_SWIRL_M.y, vec2f(0.3)), 121).x
    + 0.25 * shows_at(FLOOD_SWIRL_M.z, e) * noise_l(lat_turned(FLOOD_SWIRL_M.z, vec2f(0.6)), 122).x;
  // Paler and warmer where the silt is thick, darker and cooler where it is not.
  var rgb = water * vec3f(1.12, 1.0, 0.82) * (1.0 + 0.35 * swirl) * mix(vec3f(0.9, 0.97, 1.08), vec3f(1.12, 1.0, 0.82), 0.5 + 0.5 * swirl);
  // Mats of debris in clumps, thickest in the shallows, flecked with twigs near.
  let clump = noise_l(lat_turned(FLOOD_MAT_M.x, vec2f(0.2)), 123).x + 0.5 * noise_l(lat_turned(FLOOD_MAT_M.y, vec2f(0.7)), 124).x;
  let twigs = mix(1.0, 0.55 + 0.45 * ease(-0.3, 0.4, noise_l(lat_turned(0.7, vec2f(0.4)), 125).x), shows_at(0.7, e));
  let mats = ease(0.1, 0.7, clump + 0.5 * shallow) * (0.25 + 0.75 * shallow) * twigs;
  rgb = mix(rgb, FLOOD_DEBRIS_RGB * (1.0 + 0.5 * swirl), 0.75 * mats);
  // Lines of foam: the zeros of a noise, in slicks, and a fringe of it at the margin.
  let line = 1.0 - ease(0.03, 0.2, abs(noise_l(lat_turned(FLOOD_FOAM_M, vec2f(0.5)), 126).x));
  let slick = ease(-0.4, 0.4, noise_l(lat_turned(3.0 * FLOOD_FOAM_M, vec2f(0.9)), 127).x);
  let fringe = (1.0 - ease(0.0, 0.12, depth)) * (0.5 + 0.5 * ease(-0.5, 0.3, noise_l(lat_turned(2.0, vec2f(0.2)), 128).x));
  let foam = clamp(0.55 * line * slick * (0.3 + 0.7 * shallow) + 0.7 * fringe, 0.0, 1.0) * (1.0 - 0.6 * mats);
  return mix(rgb, FLOOD_TAN_RGB * (0.8 + 0.3 * swirl), foam);
}
fn loaded_k(k: vec3f, load: f32) -> vec3f { return k + LOAD_ATTENUATION * load; }
// The light `deep` that comes back from water too deep to show its bed, carrying `load` g/m³.
fn loaded_deep(deep: vec3f, load: f32) -> vec3f { return mix(deep, LOADED_WATER, load / (load + LOAD_HALF)); }

// Bed `bed` (linear, lit) seen through `depth` m of water of diffuse attenuation `k`, 1/m, whose surface has slope g,
// over the light `deep` that comes back from it where it is too deep to show its bed.
fn seen_through(bed: vec3f, depth: f32, g: vec2f, k: vec3f, deep: vec3f) -> vec3f { return seen_from(bed, depth, g, k, deep, vec3f(0.0, 0.0, 1.0)); }
// The same seen from the way `view` (`surface_seen`).
fn seen_from(bed: vec3f, depth: f32, g: vec2f, k: vec3f, deep: vec3f, view: vec3f) -> vec3f {
  let t = exp(-2.0 * k * depth);
  return bed * t + deep * (1.0 - t) + surface_seen(g, view, 0.0);
}

// Waves at a shore, as their height and their length in deep water, m (L = g T² / 2π): the open sea's, a metre and six
// seconds (Sverdrup and Munk 1947); a lake's as a fresh wind of `WIND_M_S` raises them over its fetch F, the length of
// open water it blows over (the pond's, tape/src/table.rs), fetch-limited (Shore Protection Manual 1984): H = 0.0016
// √(g F / U²) U² / g and T = 0.2857 (g F / U²)^(1/3) U / g, no higher than the sea's.
const SEA_WAVE = vec2f(1.0, 56.0); const WIND_M_S = 10.0; const GRAVITY = 9.81;
// The waves of standing liquid `sea` of it the sea's (the rest a lake's of fetch `fetch` m).
fn waves_of(sea: f32, fetch: f32) -> vec2f {
  let u2g = WIND_M_S * WIND_M_S / GRAVITY;
  let x = fetch / u2g;
  let t = 0.2857 * pow(x, 1.0 / 3.0) * WIND_M_S / GRAVITY;
  let lake = min(vec2f(0.0016 * sqrt(x) * u2g, GRAVITY * t * t / (2.0 * PI)), SEA_WAVE);
  return mix(lake, SEA_WAVE, sea);
}
// The light a liquid's waves focus on its bed (tex.wgsl `waves_read`) shows by up to `CAUSTICS` in the shallows, fading
// out to none where it is `CAUSTIC_DEEP_M` deep (the waves' focus lies within a few of their lengths).
const CAUSTICS = 0.6; const CAUSTIC_DEEP_M = 0.8;
// The mean square slope of the sea's surface in a wind of `WIND_M_S` (Cox and Munk 1954: 0.003 + 0.00512 U), and of
// standing liquid `sea` of it the sea's, of fetch `fetch` m (`waves_of`): a lake's as much less as its waves are lower
// than the sea's, no less than `LAKE_MSS_LEAST` of it (a pond's surface still ripples).
const SEA_MSS = 0.003 + 0.00512 * WIND_M_S; const LAKE_MSS_LEAST = 0.15;
fn standing_mss(sea: f32, fetch: f32) -> f32 { return SEA_MSS * max(waves_of(sea, fetch).x / SEA_WAVE.x, LAKE_MSS_LEAST); }
// The height over the still level the swash of waves `w` (`waves_of`) reaches up a shore of slope `slope` (rise over
// run), m: the run-up that 2% of them pass, R = 1.1 (0.35 β √(H L) + √(H L (0.563 β² + 0.004)) / 2) (Stockdon and
// others 2006).
fn run_up(w: vec2f, slope: f32) -> f32 {
  let hl = sqrt(w.x * w.y);
  return 1.1 * (0.35 * slope * hl + 0.5 * hl * sqrt(0.563 * slope * slope + 0.004));
}
