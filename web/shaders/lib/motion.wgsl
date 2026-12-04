// The motion of water seen from above. A body of standing liquid and a channel's running water each have a surface
// that changes with the page's real time (between.wgsl): the map draws it at the time it is drawn at, and writes what
// the surface needs to move (the share of the pixel that is moving water and a few numbers, as bytes, `Motion`) into
// two more targets; the light pass of web/src/map.ts (still.wgsl) reads them and moves the surface of the picture drawn,
// at every beat, without drawing the map again. Both call the functions here with the same numbers (each quantised to
// its byte first), so the picture drawn and the picture moved agree at the time it was drawn at.

// The page's real time wraps after this many seconds (web/src/between.ts `REAL_WRAP_S`): every motion here comes round
// at the wrap with no jump (a whole number of its cycles in it).
const WRAP_S = 4096.0;
const TAU = 6.2831853;

// What a pixel tells the light pass: `a` holds the share of the pixel that is moving water, 0..`WEIGHT_MOST` as 0..1,
// the kind of motion (`MOTION_*`) and two numbers; `b` one more. Nothing: zeros.
const MOTION_STANDING = 0.5; const MOTION_RUNNING = 1.0; const WEIGHT_MOST = 2.0;
struct Motion { a: vec4f, b: vec4f }
var<private> motion_out: Motion = Motion(vec4f(0.0), vec4f(0.0));
// What the pixel as a whole tells (the live map's program writes it to its two targets).
var<private> motion_final: Motion = Motion(vec4f(0.0), vec4f(0.0));
// A number 0..1 as the byte it is kept in.
fn quant(x: f32) -> f32 { return round(clamp(x, 0.0, 1.0) * 255.0) / 255.0; }

// The wind over the water at the point `at` (m from the map's corner), m/s east and south, and the page's real time, s:
// land.wgsl reads the world's own wind (web/src/land.ts `windIn`), a program with none a steady wind along `WIND_WAY`
// (no_motion.wgsl).
// The wind of the world's squares, east and south, m/s, in a texture of the latest frame over the frame before, blended
// by `share` (between.wgsl); `square` is the point in squares from the map's corner.
@group(0) @binding(31) var wind_tex: texture_2d<f32>;
@group(0) @binding(32) var wind_sampler: sampler;
fn wind_in(square: vec2f, share: f32) -> vec2f {
  let size = vec2f(textureDimensions(wind_tex));
  let rows = 0.5 * size.y;
  let p = clamp(square, vec2f(0.5), vec2f(size.x - 0.5, rows - 0.5));
  let latest = textureSampleLevel(wind_tex, wind_sampler, p / size, 0.0).xy;
  let before = textureSampleLevel(wind_tex, wind_sampler, (p + vec2f(0.0, rows)) / size, 0.0).xy;
  return mix(before, latest, share);
}

// ---- Standing liquid: waves that travel.
// Its surface is a sum of wave trains (linear waves: Airy; capillary-gravity: Kinsman 1965), `TRAINS` in each of
// `TRAIN_OCTAVES` octaves of wavelength from `TRAIN_LONGEST_M` down, each travelling along its direction at the phase
// speed of its wavelength, c = sqrt(g / k + (σ / ρ) k) (`GRAVITY`, `CAPILLARY`), so a long swell runs on and the ripples on
// it creep; the phases are bent by noise over `TRAIN_WARP_M` wavelengths (waves are not regular) by `TRAIN_WARP` of a
// cycle, and each train is as strong as its direction lies to the wind (waves are built by the wind and spread about
// it: the long ones narrowly, to `TRAIN_SPREAD` as the exponent of their cosine, the small ripples every way). Each
// octave has the slope `RIPPLE_SLOPE` (water.wgsl) the wind (`wind_strength`) makes of it, no longer than the fetch lets
// the wind raise (`longest_wave`, at least the style's `RIPPLE_LONGEST_M`), and in shallow water no steeper than its depth lets a wave of its length be
// (`SHALLOW_SLOPE` the depth over the wavelength: a wave breaks when its height passes some 0.8 of its depth).
// The trains of `LANE_M` and longer are the wind's lanes and gust fronts, not waves the fetch raised: the wind ruffles any
// liquid in bands and patches that slide along it (seen from the air a lake and a sea are streaked by their wind), of
// the slope `LANE_SLOPE` the wind makes of them, spread about it as widely as `LANE_SPREAD` as the exponent of their
// cosine, none over water shallower than `LANE_DEEP_M` (it lies calm), a faint change of the light where a pixel is a few metres (`LANE_NEAR`: their share `.x` up to `.y` m a pixel, whole from `.z`; no gusts roughen them: they are the gusts), and slide with the wind, at
// `LANE_WIND_SHARE` of the reference wind `WIND_M_S` (a gust front and a cat's paw are carried by the air near the
// surface, not by the speed of waves; Stull 2000, from memory); their strength is that of the seen wind (`seen_strength`: the
// world's own wind of the place, `wind_in`, shown no lighter than `WIND_SEEN_LEAST`) and the way they lie the world's own, but their slide the one reference wind (a phase driven by the wind of each place would
// shear apart as the time passes). The waves under them run at their own speed, c = sqrt(g / k + (σ / ρ) k).
// A train's wave vector lies on the lattice whose cell is `LATTICE_M` (the origin of a draw is a whole multiple of it,
// field-window.ts `ORIGIN_STEP_M`), so its phase is exact over any distance from the map's corner, and its frequency
// is a whole number of cycles in the real time's wrap, so it comes round with no jump.
const TRAIN_LONGEST_M = 512.0; const TRAIN_OCTAVES = 15; const TRAINS = 5; const TRAIN_LEN = 0.4;
const TRAIN_WARP = 0.8; const TRAIN_WARP_M = 1.0; const TRAIN_SPREAD = 3.0; const TRAIN_STREAM = 240;
const SHALLOW_SLOPE = 0.5; const LATTICE_M = 1024.0;
// The slope of a ripple of the style (water.wgsl `ripples`) is `RIPPLE_SLOPE` times the gradient of its noise, whose root
// mean square is some `RIPPLE_GAIN` times the noise's own: a train of the same octave is as steep, up to `GAIN_LONG_M.x`
// m long; the longer swells keep the slope of the style alone (`GAIN_LONG_M.y`) so they do not show as bands. Between a pixel of `GAIN_MID_E.x` and `GAIN_MID_E.z` m the gain is `RIPPLE_GAIN.y` and the
// reach `GAIN_LONG_M.z` (most at `GAIN_MID_E.y`), so the grain of a lake shows at a middle distance as it does close up.
const RIPPLE_GAIN = vec2f(2.5, 3.2); const GAIN_LONG_M = vec3f(10.0, 20.0, 28.0); const GAIN_MID_E = vec3f(0.3, 2.0, 6.0);
const LANE_NEAR = vec3f(0.25, 2.0, 12.0);
const LANE_M = 64.0; const LANE_SLOPE = 0.03; const LANE_SPREAD = 2.0; const LANE_DEEP_M = 4.0; const LANE_WIND_SHARE = 0.5;
const CAPILLARY = 7.3e-5;
// The sky is brighter toward the sun: a wave face turned toward it (the way of `LIGHT`) mirrors more of that sky, by
// `SKY_GRADIENT` of the sky's light for each unit of slope (a swell of slope 0.05 lights its sunward face 0.8 % more).
const SKY_GRADIENT = 0.16;
const SUN_WAY = vec2f(-0.7071, -0.7071);
// The wind's strength over liquid, by the mean square slope it raises (Cox and Munk 1954: `MSS_CALM` in a calm, a
// share of `MSS_PER_M_S` for each m/s more), as the share of the slope of the reference wind `WIND_M_S` (water.wgsl);
// under `WIND_CALM_M_S` the wind has no way of its own (the waves keep `WIND_WAY`).
const MSS_CALM = 0.003; const MSS_PER_M_S = 0.00512; const WIND_CALM_M_S = 0.3;

// What the light pass needs of standing liquid, as its bytes decode: the height of its waves as a share of the sea's
// (water.wgsl `waves_of`: its fetch), how calm it lies (snow, mud: 1 is not calmed), its depth, m.
struct Standing { waves: f32, calm: f32, depth: f32 }
const CALM_MOST = 2.0; const DEPTH_MOST_M = 64.0;
// The bytes of standing liquid with waves `waves` high (share of the sea's), calm `calm` and depth `depth` m, 0..1 each.
fn standing_coded(waves: f32, calm: f32, depth: f32) -> vec3f {
  return vec3f(quant(sqrt(waves)), quant(calm / CALM_MOST), quant(sqrt(depth / DEPTH_MOST_M)));
}
fn standing_of(code: vec3f) -> Standing { return Standing(code.x * code.x, code.y * CALM_MOST, code.z * code.z * DEPTH_MOST_M); }

// The longest wave, m, the wind raises over liquid whose waves are `waves` of the sea's height (the inverse of water.wgsl
// `waves_of` for a lake: H = 0.0016 sqrt(g F / U²) U² / g, L = g T² / 2π, T = 0.2857 (g F / U²)^(1/3) U / g).
fn longest_wave(waves: f32) -> f32 {
  if (waves >= 1.0) { return SEA_WAVE.y; }
  let u2g = WIND_M_S * WIND_M_S / GRAVITY;
  let x = pow(waves * SEA_WAVE.x / (0.0016 * u2g), 2.0);
  let t = 0.2857 * pow(x, 1.0 / 3.0) * WIND_M_S / GRAVITY;
  return GRAVITY * t * t / TAU;
}

// Sun glitter. A pixel too big to show its facets holds many (slopes spread by the wind: Cox and Munk 1954), and each
// facet that mirrors the sky or the sun to the eye glints for a fraction of a second as the waves turn it. Seen from far
// the glints of a pixel come and go at random: the rough surface's light (`hidden`) is multiplied by `twinkle`, a number
// of mean 1 that is a random draw of each cell the size of a pixel (a power of 2 m, fixed in the world), at a new one
// `GLITTER_HZ` times a second and blended between, with a long tail (many dim moments, a few bright), by up to
// `GLITTER_DEPTH` of its spread, from `GLITTER_E.x` m a pixel to `.y` (nearer, the facets show as waves). The cells of a
// whole number of draws come round in the real time's wrap.
const GLITTER_E = vec2f(4.0, 24.0); const GLITTER_DEPTH = 0.3; const GLITTER_HZ = 3.0; const GLITTER_STREAM = 270;
fn twinkle(e: f32, t: f32) -> f32 {
  let depth = GLITTER_DEPTH * ease(GLITTER_E.x, GLITTER_E.y, e);
  if (depth <= 0.0) { return 1.0; }
  let size = exp2(ceil(log2(e)));
  let cell = vec2i(floor(pix_origin / size)) + vec2i(floor(pix_local / size));
  let draws = i32(WRAP_S * GLITTER_HZ);
  let s = t * GLITTER_HZ;
  let i = i32(floor(s)) % draws;
  let u = mix(unit(cell, GLITTER_STREAM * draws + i), unit(cell, GLITTER_STREAM * draws + (i + 1) % draws), smoothstep(0.0, 1.0, s - floor(s)));
  return max(1.0 + depth * (-log(1.0 - 0.999 * u) - 1.0), 0.0);
}

// What the surface adds to the light: its slope east and south, the mean square slope of the waves too small to show,
// and the share of the sky's light its sunward faces send back more.
struct Seas { g: vec2f, hidden: f32, sheen: f32 }

// The wind's strength over liquid as a share of the reference wind's slope.
fn wind_strength(speed: f32) -> f32 { return sqrt((MSS_CALM + MSS_PER_M_S * speed) / SEA_MSS); }
// The wind the look shows: a light wind is shown as `WIND_SEEN_LEAST` m/s, so waves always show; a stronger wind is shown
// as it is. (A choice of the look, not physics: the way of the wind is the world's own.)
const WIND_SEEN_LEAST = 5.5;
fn seen_strength(wind: vec2f) -> f32 { return wind_strength(max(length(wind), WIND_SEEN_LEAST)); }

// Train `n` of octave `j` of wavelength `wave`: its lattice vector (cells of `LATTICE_M`), its direction (east, south),
// the whole number of its cycles in the real time's wrap and where its phase starts, 0..1.
struct Train { cells: vec2f, way: vec2f, cycles: f32, start: f32 }
fn train_of(j: i32, n: i32, wave: f32) -> Train {
  let h = lowbias(vec2i(j, n), TRAIN_STREAM);
  let theta = TAU * (f32(n) + 0.9 * byte_of(h, 0u)) / f32(TRAINS) + 0.7 * f32(j);
  let len = wave * (1.0 - 0.5 * TRAIN_LEN + TRAIN_LEN * byte_of(h, 1u));
  let cells = round(vec2f(cos(theta), sin(theta)) * LATTICE_M / len);
  let k = length(cells) * TAU / LATTICE_M;
  let omega = select(sqrt(GRAVITY * k + CAPILLARY * k * k * k), LANE_WIND_SHARE * WIND_M_S * k, wave >= LANE_M);
  return Train(cells, normalize(cells), round(omega * WRAP_S / TAU), byte_of(h, 2u));
}
// The share of the octave's noise that bends the phase of train `n` (each its own sign and share).
fn warp_of(n: i32) -> f32 { return select(select(select(select(0.9, -1.1, n == 3), 0.6, n == 2), -0.8, n == 1), 1.0, n == 0); }

// The surface of standing liquid `m` at the point of the draw (`pix_origin`, `pix_local`), seen at `e` m a pixel, at real
// time `t` s, over wind `wind` (m/s, east and south), roughened by the wind's gusts by `gust` (water.wgsl `gusts`).
fn standing_waves(m: Standing, wind: vec2f, gust: f32, e: f32, t: f32) -> Seas {
  let speed = length(wind);
  let way = select(WIND_WAY, wind / max(speed, 1e-6), speed > WIND_CALM_M_S);
  let steady = seen_strength(wind) * m.calm;
  let strength = steady * max(1.0 + GUST_RIPPLE * gust, 0.0);
  let longest = max(longest_wave(m.waves), RIPPLE_LONGEST_M);
  let gain_mid = ease(GAIN_MID_E.x, GAIN_MID_E.y, e) * (1.0 - ease(GAIN_MID_E.y, GAIN_MID_E.z, e));
  var g = vec2f(0.0);
  var hidden = 0.0;
  for (var j = 0; j < TRAIN_OCTAVES; j++) {
    let wave = TRAIN_LONGEST_M * exp2(-f32(j));
    let long = 1.0 - ease(0.7 * longest, 1.3 * longest, wave);
    let cap = mix(1.0, SHALLOW_SLOPE * m.depth / wave, ease(0.3, 1.0, wave));
    let lane = wave >= LANE_M;
    let a = select(min(mix(mix(RIPPLE_GAIN.x, RIPPLE_GAIN.y, gain_mid), 1.0, ease(GAIN_LONG_M.x, mix(GAIN_LONG_M.y, GAIN_LONG_M.z, gain_mid), wave)) * RIPPLE_SLOPE * strength * long, cap), LANE_SLOPE * steady * ease(0.0, LANE_DEEP_M, m.depth) * mix(LANE_NEAR.x, 1.0, ease(LANE_NEAR.y, LANE_NEAR.z, e)), lane);
    let shown = 1.0 - ease(wave / 4.0, wave / 2.0, e);
    // What of the octave is too small to show reflects as a rough surface (water.wgsl `ROUGH_SKY`).
    hidden += (1.0 - shown) * a * a;
    if (shown <= 0.0 || a <= 0.0) { continue; }
    var trains: array<Train, 5>;
    var share = array<f32, 5>(0.0, 0.0, 0.0, 0.0, 0.0);
    var total = 0.0;
    let spread = select(TRAIN_SPREAD * ease(0.15, 6.0, wave), LANE_SPREAD, lane);
    for (var n = 0; n < TRAINS; n++) {
      trains[n] = train_of(j, n, wave);
      share[n] = exp(spread * log(max(0.5 + 0.5 * dot(trains[n].way, way), 1e-4)));
      total += share[n] * share[n];
    }
    let warp = noise_l(lat_axes(TRAIN_WARP_M * wave, vec2f(0.0)), TRAIN_STREAM + j).x;
    let env = 1.0 + 0.35 * warp;
    for (var n = 0; n < TRAINS; n++) {
      let r = trains[n];
      let strength_n = a * sqrt(2.0 / total) * share[n] * env;
      if (strength_n < 1e-4) { continue; }
      let cycles = dot(r.cells, pix_local) / LATTICE_M + TRAIN_WARP * warp_of(n) * warp + r.start - fract(r.cycles * (t / WRAP_S));
      g += shown * strength_n * cos(TAU * cycles) * r.way;
    }
  }
  return Seas(g, hidden * twinkle(e, t), SKY_GRADIENT * dot(g, SUN_WAY));
}
// The light the surface `s` adds (linear, the map's view): what `surface_seen` mirrors of the sky and the sun, and the
// sky's light more on the faces turned to the sun.
fn standing_light(s: Seas) -> vec3f { return surface_seen(s.g, MAP_VIEW, s.hidden) + s.sheen * SKY; }
