// The flood's standing sheet on the map: a pond of muddy water with the flood's debris and foam (lib/flood.wgsl). It reads
// the photographs of the small waves and the debris through the map's detail strip (tex.wgsl), the debris as the
// sticks of the dark mud's photograph.

fn water_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  if (!models_ready()) { return vec4f(0.5, 0.5, 0.5, 1.0); }
  let g = e / side;
  return textureSampleGrad(detail_tex, detail_sampler, way * q / side, WATER_FROM + layer, way * vec2f(g, 0.0), way * vec2f(0.0, g));
}
// The debris' flecks, as colours that `flood_body` reads back to light (its `pow(.., 2.2)` and gain 4).
fn surge_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  if (!models_ready()) { return vec4f(0.1, 0.08, 0.05, 1.0); }
  let g = e / side;
  let c = photo(DARK_MUD_TEX, way * q / side, way * vec2f(g, 0.0), way * vec2f(0.0, g));
  return vec4f(pow(c * 0.25, vec3f(1.0 / 2.2)), 1.0);
}

// A standing sheet is a shallow, very muddy pond over the land it drowned (colour.wgsl): the ground, its plants and the
// wood the flood left show through it as far as the silt lets light pass (Beer-Lambert: `FLOOD_K` per m, two ways) and
// fade into the water's own colour, a light sandy tan where it is shallow over the pale ground, a dark brown where it is
// deep. It has what a flood has and a pond lacks, all of it fixed in the world: wind slicks (glassy, dark patches of
// water, mirror-like, clearer, beside rougher, paler water), clouds of silt (murkier and clearer, lighter and darker
// brown, from the sheet's size down to a centimetre, each size drawn out a little along the current), lines where the
// current converges that gather foam and rafts of sticks, soft clouds in the sky it mirrors, and a margin of lace foam,
// wrack and wet mud where it thins to its shore. Its small ripples vary in size and way.
//
// The current runs one way over a stretch of the sheet and another over the next (`flood_ways`: eddies and the lie of
// the land turn it from place to place), so no single grain runs over the whole sheet.
const FLOOD_RIPPLE = 0.9; const FLOOD_GLOSS = 1.0;
// The slopes of the swells (two sizes), of the style's ripples (a share of theirs), and the pixel sizes, m, over which the
// ripples fade out (a flood's surface is smooth from far); how steep the faces drawn for their light are (a multiple),
// and how much of the water's colour their light and shade move.
const SWELL_SLOPE = vec2f(0.009, 0.007); const FLOOD_WAVELET = 0.8; const WAVELETS_E = vec2f(0.1, 0.7);
const FLOOD_SHADE = 0.8; const FLOOD_FACES = 0.12;
// From `FLOOD_FAR_E.x` to `.y` m a pixel a deep sheet loses `FLOOD_FAR_LIGHT` of its darkening with depth.
const FLOOD_FAR_E = vec2f(3.0, 20.0); const FLOOD_FAR_LIGHT = 0.75;
const FLOOD_WOOD_RGB = vec3f(0.13, 0.1, 0.065);
// The size, m, of the slicks (two scales), of the clouds in the sky it mirrors, and of the stretches over which the
// current keeps one way; how sharply one way takes over from the next (the share of a way grows as this power of its noise).
const CLOUD_M = 900.0; const SLICK_SIZE_M = vec2f(260.0, 90.0); const WAY_M = 240.0; const WAY_SHARP = 3.0;
// The three ways the current runs (unit vectors, east and south, a third of a turn apart), and the least share of a way
// that is drawn.
const FLOOD_WAY_A = vec2f(0.6, 0.8); const FLOOD_WAY_B = vec2f(-0.9928, 0.1196); const FLOOD_WAY_C = vec2f(0.3928, -0.9195); const WAY_LEAST = 0.03;
// The clouds of silt: the size of the largest, m (across the current), each next one `SILT_STEP` times smaller and `SILT_GAIN`
// times as strong; how much longer than across a cloud is along the current (the larger sizes only: from `SILT_ROUND_M`
// down they are round); how many sizes there are, how many of them are drawn out, and the least pixels across the largest.
const SILT_M = 90.0; const SILT_STEP = 0.29; const SILT_GAIN = 0.8; const SILT_LONG = 2.2; const SILT_ROUND_M = 3.0; const SILT_SIZES = 7; const SILT_DRAWN = 4; const SILT_FAR_PX = 14.0;
// The lines where the current converges: their size along the current and across it, m.
const LINE_SIZE_M = vec2f(170.0, 26.0);
// The lines fade out between these pixel sizes, m: from farther their thin foam and sticks would be hairs.
const LINES_E = vec2f(0.3, 2.5);

// The share of each way the current runs at `at` m: three shares that add to one, each grown from a slow noise.
fn flood_ways(at: vec2f) -> vec3f {
  let n = vec3f(noise(at / WAY_M, NOISE_K + 100).x, noise(at / WAY_M + 4.3, NOISE_K + 101).x, noise(at / WAY_M + 9.1, NOISE_K + 102).x);
  let w = exp(WAY_SHARP * n);
  return w / (w.x + w.y + w.z);
}

// Noise of stream k, 3 m across or finer exact at any zoom (draw.wgsl `lat`), over cells `size` m along the way `way` and
// `size.y` across it, the place moved by `warp` m.
fn along_noise(way: vec2f, size: vec2f, warp: vec2f, k: i32) -> f32 {
  let across = vec2f(-way.y, way.x);
  let m = mat2x2f(vec2f(way.x / size.x, across.x / size.y), vec2f(way.y / size.x, across.y / size.y));
  return noise_l(lat(m, vec2f(dot(warp, way) / size.x, dot(warp, across) / size.y) + vec2f(0.37, 0.71)), k).x;
}
// The same drawn out along each way of the current by its share there (`ways`).
fn drawn_noise(ways: vec3f, size: vec2f, warp: vec2f, k: i32) -> f32 {
  var v = 0.0;
  if (ways.x > WAY_LEAST) { v += ways.x * along_noise(FLOOD_WAY_A, size, warp, k); }
  if (ways.y > WAY_LEAST) { v += ways.y * along_noise(FLOOD_WAY_B, size, warp, k + 1); }
  if (ways.z > WAY_LEAST) { v += ways.z * along_noise(FLOOD_WAY_C, size, warp, k + 2); }
  return v;
}

// How much of the liquid at a point is a flood's silt-laden water and how much the clear water it runs into: where the
// flood stands deeper than the clear water (`flood` over `depth`, m) it is all the flood's, and out from there the
// silt thins as the reach of the flood's samples falls (`reach`, 0..1: flood_at), its front frayed by eddies, tongues drawn
// out along the current's ways and finer swirls, so no line parts brown water from clear. The eddies' sizes, m, and
// their weights (each size of the swirls shows as far as a pixel at `e` m resolves it), and the reach between which the
// silt goes from thin to as thick as the flood's.
const SILT_EDDY_M = vec3f(600.0, 150.0, 38.0); const SILT_EDDY = vec3f(0.16, 0.08, 0.06); const SILT_FRONT = vec2f(0.0, 0.45);
// The finest swirls fade out between these pixel sizes, m: from farther they would be a speckle, not a swirl.
const SILT_SWIRL_E = vec2f(1.0, 3.0);
fn silt_share(at: vec2f, reach: f32, flood: f32, depth: f32, e: f32) -> f32 {
  let sheet = select(0.0, ease(0.0, 1.0, flood / depth), flood > 0.0);
  if (reach <= 0.0) { return sheet; }
  let ways = flood_ways(at);
  var eddies = 0.0;
  for (var k = 0; k < rolled(3); k++) {
    let size = SILT_EDDY_M[k];
    var n: f32;
    if (k < 2) { n = drawn_noise(ways, vec2f(SILT_LONG * size, size), vec2f(0.0), 230 + 3 * k); } else { n = noise_l(lat_turned(size, vec2f(0.43)), 240).x; }
    eddies += SILT_EDDY[k] * shows_at(size, e) * select(1.0, 1.0 - ease(SILT_SWIRL_E.x, SILT_SWIRL_E.y, e), k == 2) * n;
  }
  return max(sheet, ease(SILT_FRONT.x, SILT_FRONT.y, reach + eddies));
}

// The silt's clouds at `at` m, seen at `e` m a pixel: how light the water is from them, -1..1 (the sizes that show, each
// weighing `SILT_GAIN` of the one before, brought back to a spread of one), and how murky, from the two largest alone.
struct Silt { light: f32, murk: f32 }
fn silt_of(at: vec2f, ways: vec3f, warp: vec2f, e: f32) -> Silt {
  var sum = 0.0;
  var murk = 0.0;
  var weights = 0.0;
  var gain = 1.0;
  var size = SILT_M;
  for (var k = 0; k < rolled(SILT_SIZES); k++) {
    // (The largest cloud is never smaller than `SILT_FAR_PX` pixels, so from far the sheet is clouds, not a speckle.)
    let shown = select(shows_at(size, e), 1.0, k == 0);
    let cloud = max(size, SILT_FAR_PX * e);
    if (shown > 0.0) {
      var n: f32;
      if (k < SILT_DRAWN && cloud > SILT_ROUND_M) {
        n = drawn_noise(ways, vec2f(SILT_LONG * cloud, cloud), warp, 20 + 3 * k);
      } else {
        n = noise_l(lat_turned(cloud, vec2f(0.29 * f32(k))), 40 + k).x;
      }
      sum += shown * gain * n;
      if (k < 2) { murk += gain * n; }
      weights += shown * shown * gain * gain;
    }
    gain *= SILT_GAIN;
    size *= SILT_STEP;
  }
  return Silt(select(0.0, sum / sqrt(weights), weights > 0.0), murk / 1.3);
}

// The sheen of the sheet's surface at `p`, the slope (east, south) of its waves: swells tens of metres long, the
// photographed small waves turned this way and that (their size and way vary), and the style's ripples, octave by octave
// down to 3 cm; calm in a slick.
fn flood_slope(p: Spot, f: vec2f, calm: f32) -> vec2f {
  let surf = waves_read(p.e, vec2f(0.0), wave_patch(p.e));
  let turn = 0.9 * noise(p.at / 17.0, NOISE_K + 67).x;
  let spin = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn));
  let size = 0.6 + 0.8 * (0.5 + 0.5 * noise(p.at / 11.0, NOISE_K + 68).x);
  let swells = SWELL_SLOPE.x * noise(f / 46.0, NOISE_K + 90).yz + SWELL_SLOPE.y * noise(f / 17.0 + 5.0, NOISE_K + 91).yz;
  let small = (1.0 - ease(WAVELETS_E.x, WAVELETS_E.y, p.e)) * (sqrt(0.5 * SEA_MSS * FLOOD_RIPPLE) * size * (spin * surf.xy) + FLOOD_WAVELET * ripples(p.e));
  return calm * (swells * (1.0 - 0.7 * ease(1.0, 8.0, p.e)) + small);
}

// Lines where the current converges, along the way `way` (parallel to it, thin, none from far, where they would be a haze):
// some gather foam, some rafts of sticks in clusters. They wander and curve with the current (their side bent by slow
// noise along it), break into segments, vary in width, and merge and split where two noises that cross at a shallow angle
// meet. The share of foam and of rafts they hold at `f` m (the place in the current's frame).
fn flood_converge(f: vec2f, way: vec2f, e: f32) -> vec2f {
  let across = vec2f(-way.y, way.x);
  let along = dot(f, way);
  let side = dot(f, across);
  let bend = 26.0 * noise(vec2f(along / 130.0, 0.37), NOISE_K + 73).x + 9.0 * noise(vec2f(along / 38.0, 0.81), NOISE_K + 74).x;
  let wander = side + bend;
  let swell = 0.6 + 0.8 * (0.5 + 0.5 * noise(vec2f(along / 60.0, side / 30.0), NOISE_K + 75).x);
  let width = swell * (0.016 + 0.35 * e / LINE_SIZE_M.y);
  let r1 = noise(vec2f(along / LINE_SIZE_M.x, wander / LINE_SIZE_M.y), NOISE_K + 69).x;
  let r2 = noise(vec2f((along + 0.4 * wander) / (0.7 * LINE_SIZE_M.x), wander / (1.5 * LINE_SIZE_M.y)), NOISE_K + 70).x;
  let l1 = 1.0 - ease(0.4 * width, width, min(abs(r1), abs(r2) + 0.1));
  let l2 = 1.0 - ease(0.4 * width, width, min(abs(r2), abs(r1) + 0.15));
  // Foam is lace: a thin, faint filament that fades in and out along its line and breaks up into ragged flecks.
  let broken = ease(0.15, 0.65, noise(vec2f(along / 22.0, wander / 9.0), NOISE_K + 71).x);
  let cluster = ease(0.0, 0.6, noise(vec2f(along / 18.0, wander / 5.0), NOISE_K + 72).x);
  return vec2f(l1 * broken, l2 * cluster);
}

fn flood_over_water(water: vec3f, bed: vec3f, p: Spot) -> vec3f {
  let ways = flood_ways(p.at);
  // The place bent by eddies (slow noise that swirls it).
  let warp = 16.0 * vec2f(noise(p.at / 170.0, NOISE_K + 60).x, noise(p.at / 170.0 + 7.3, NOISE_K + 61).x);
  let f = p.at + warp;
  // Wind slicks: soft-edged glassy patches.
  let slick = ease(-0.1, 0.5, 0.7 * noise(p.at / SLICK_SIZE_M.x, NOISE_K + 62).x + 0.5 * noise(p.at / SLICK_SIZE_M.y, NOISE_K + 63).x);
  // Clouds in the sky it mirrors: soft shapes, brighter than the open sky, over a faint large-scale brightness.
  let cloud = ease(-0.2, 0.7, 0.7 * noise(p.at / CLOUD_M, NOISE_K + 66).x + 0.4 * noise(p.at / (0.31 * CLOUD_M) + 3.1, NOISE_K + 78).x);
  let sky = 0.5 + 0.35 * (0.5 + 0.5 * noise(p.at / 520.0, NOISE_K + 79).x) + 0.9 * cloud;
  let slope = flood_slope(p, f, mix(1.2, 0.18, slick));
  let hidden = SEA_MSS * FLOOD_RIPPLE * mix(1.2, 0.18, slick) * (1.0 - waves_shown(p.e));
  let mirror = FLOOD_GLOSS * mix(1.0, 1.8, slick) * (0.5 + 0.5 * sky) * surface_seen(slope, MAP_VIEW, hidden);
  // The light on the waves' faces: the sun lights the slopes that face it and leaves the others in shade.
  let facing = clamp(dot(normalize(vec3f(-FLOOD_SHADE * slope, 1.0)), LIGHT) / LIGHT.z, 0.0, 2.0);
  // What the light does in the silt: it reaches the bed and comes back through `turbid` times the silt (murkier in a
  // cloud, clearer in a slick), so the bed fades into the water's colour, which is lighter over a shallow bed (the
  // silt scatters the sky's light up from a thin layer only) and darker, browner and bluer in a deep body.
  let silt = silt_of(p.at, ways, warp, p.e);
  let turbid = clamp(1.0 + 0.25 * silt.murk - 0.3 * slick, 0.55, 1.6);
  let sight = exp(-2.0 * FLOOD_K * turbid * p.depth);
  // (From far the silt scatters the sky's light up from the whole body: a deep sheet is a light tan, not dark brown.)
  let far = ease(FLOOD_FAR_E.x, FLOOD_FAR_E.y, p.e);
  let body = mix(FLOOD_BODY, FLOOD_BODY_DEEP, (1.0 - FLOOD_FAR_LIGHT * far) * ease(FLOOD_DEEP_M.x, FLOOD_DEEP_M.y, p.depth * turbid))
    * mix(vec3f(0.96, 0.99, 1.03), vec3f(1.05, 1.0, 0.92), 0.5 + 0.5 * silt.murk) * (0.75 + 0.35 * sky) * (1.0 - 0.15 * slick)
    * (1.0 + 0.16 * silt.murk + 0.3 * silt.light) * (1.0 - FLOOD_FACES + FLOOD_FACES * facing);
  let seen = mix(bed, BEACH_SAND * BED_TONE, 0.12);
  var rgb = seen * sight * (1.0 - FLOOD_FACES + FLOOD_FACES * facing) + body * (1.0 - sight) + mirror * ease(0.0, 0.06, p.depth);
  // Foam and rafts along the lines of the current's convergence, each way's by its share.
  let lines = 1.0 - ease(LINES_E.x, LINES_E.y, p.e);
  var gathered = vec2f(0.0);
  if (lines > 0.0) {
    if (ways.x > WAY_LEAST) { gathered += ways.x * flood_converge(f, FLOOD_WAY_A, p.e); }
    if (ways.y > WAY_LEAST) { gathered += ways.y * flood_converge(f, FLOOD_WAY_B, p.e); }
    if (ways.z > WAY_LEAST) { gathered += ways.z * flood_converge(f, FLOOD_WAY_C, p.e); }
  }
  let lace = ease(-0.15, 0.55, noise_l(lat_turned(0.45, vec2f(0.41)), NOISE_K + 76).x + 0.6 * noise_l(lat_turned(0.13, vec2f(0.17)), NOISE_K + 77).x);
  let foam = gathered.x * mix(1.0, lace, shows_at(0.45, p.e)) * lines;
  let sticks = dot(surge_at(p.at, DEBRIS_M, 2, p.e, mat2x2f(1.0, 0.0, 0.0, 1.0)).rgb, vec3f(1.0 / 3.0));
  let raft = gathered.y * (0.35 + 0.65 * ease(0.15, 0.25, sticks)) * lines;
  rgb = mix(rgb, FLOOD_FOAM_RGB * (0.55 + 0.2 * sky), 0.3 * foam);
  rgb = mix(rgb, FLOOD_WOOD_RGB * (0.5 + 3.0 * sticks), 0.85 * raft);
  // (Over its last centimetres the water is the lake's film over the ground: `water`.)
  return mix(water, flood_lines(rgb, p.at, p.depth, p.e, 0.1, max(foam, raft), flood_rise(p.slope / earth.look.x, p.e)), ease(0.0, FILM_M, p.depth));
}
