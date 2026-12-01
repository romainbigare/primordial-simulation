// uses: draw.wgsl
// Tsunami's waves over the map (web/src/brush-wave.ts, god-wave.ts), drawn on a canvas of their own over it while waves
// are under way. Each wave is a wall of liquid that rolls in from the open low ground toward the brush: a long front,
// bowed forward in its middle and ragged, that casts a shadow and throws spray ahead of it; on it a breaking crest of
// foam; behind it the wave's face, lit by the sun as a steep slope, its back of dark deep liquid streaked with foam
// that runs back to the open low ground. Past the brush's centre it runs up the land, slows, turns to a sheet of turbid
// liquid laced with foam and drains away. The foam and the small waves on it are the water's photographs and sea of
// web/textures/water.png (ambientCG Foam001 and Foam002, CC0; SOURCES.md): the foam's lace laid at several sizes, so it
// shows its texture from far and near. Colours are the screen's shares, 0..1, premultiplied.

struct Waves {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), and the metres a pixel takes.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin, and how many waves there are.
  corner: vec4f,
  // Of each wave: where it breaks, m from the origin, and the way it comes from (a unit vector, toward the open low
  // ground; none: a ring that runs out from there); its radius, m, how far out it starts (of a ring: how far out it
  // breaks), m, its age and the time it rolls in, s.
  at: array<vec4f, 4>,
  run: array<vec4f, 4>,
}
@group(0) @binding(2) var<uniform> waves: Waves;
// The water's two layers (web/textures/water.png): a sea of small waves (red and green its slope east and south) and
// the foam's lace (red and green, each even over 0..1; blue its light over its mean, halved).
@group(0) @binding(3) var water_tex: texture_2d_array<f32>;
@group(0) @binding(4) var water_sampler: sampler;

// The water's photographs repeat every this many m (as tex.wgsl lays them: its sea's first size, the foam's tile).
const SEA_M = 8.0; const FOAM_M = 6.0;
// The foam's lace is laid at `FOAM_SIZES` sizes, each `FOAM_STEP` times the last from `FOAM_M`, and drawn where it
// shows (`shows_at` of `FOAM_SHOWN` of its tile): from far the large lace, near the fine. Over them lie swirls of foam
// `SWIRL_RADII` radii across (noise), which carry the foam's pattern seen from far.
const FOAM_SIZES = 5; const FOAM_STEP = 4.5; const FOAM_SHOWN = 0.12; const SWIRL_RADII = vec2f(0.05, 0.16);
// The swirls weigh this much against a lace; a stroke of foam fades in over this much of the summed lace about its
// threshold (a photograph's foam thins at its edge).
const SWIRL_WEIGHT = 0.6; const FOAM_SOFT = 0.15; const FOAM_COARSER = 0.5;
// The foam's light over its mean, as the lace's photograph gives it, held within this range (its darkest texels are the
// gaps between bubbles, which seen whole are not black).
const LIGHT_RANGE = vec2f(0.55, 1.3);
// Along the way the wave runs its foam is drawn this many times longer than across it: streaks.
const STREAK = 1.6;
// The fixed way across a ring's front its noise runs along (a unit vector, east and south).
const RING_SIDE = vec2f(0.6, 0.8);
// The liquid's places are stirred by `STIR_RADII` radii of noise `STIR_SIZE` radii across, so its foam swirls.
const STIR_RADII = 0.04; const STIR_SIZE = 0.12;

// A wave's front lies its start out when it is launched and comes in at one speed, reaching the brush's centre as it
// breaks; then it runs up past it `RUN_RADII` radii, slowing over `RUN_S` s, and drains away over `DRAIN_S` s.
const RUN_RADII = 0.9; const RUN_S = 0.9; const DRAIN_S = 2.6;
// A wave rises over its first `RISE_S` s; its front reaches `WIDTH_RADII` radii to each side of its way at the brush,
// wider far out by `WIDTH_FAR` of its distance, fading out from `ENDS.x` of that to `.y`; its sides trail by
// `BOW_RADII` radii; its front is ragged by `RAGGED_RADII` radii of noise `RAGGED_SIZE` radii across, and finer.
const RISE_S = 0.5; const WIDTH_RADII = 2.6; const WIDTH_FAR = 0.35; const ENDS = vec2f(0.45, 1.0); const BOW_RADII = 0.9;
const RAGGED_RADII = 0.09; const RAGGED_SIZE = 0.4;
// Across the wave, radii from its front: its crest of breaking foam `CREST_RADII` deep; the spray and its mist
// `SPRAY_RADII` ahead; its shadow `SHADOW_RADII` ahead; its liquid fades out behind it from `FADE_RADII.x` to `.y`.
const CREST_RADII = 0.3; const SPRAY_RADII = 0.5; const SHADOW_RADII = 0.6;
const FADE_RADII = vec2f(1.4, 4.0);
// The wave's height over its width for its light: a wall this many times as high as it is deep, so its face is steep.
const STEEP = 1.6;
// Colours, linear: the deep liquid, the wave's face lit through its lip, the turbid sheet on the land, foam in the sun,
// foam in shade, the mist, and the sky the liquid reflects.
const DEEP_RGB = vec3f(0.01, 0.045, 0.2); const LIP_RGB = vec3f(0.03, 0.25, 0.36); const TURBID_RGB = vec3f(0.15, 0.13, 0.085);
const FOAM_RGB = vec3f(0.85, 0.88, 0.88); const FOAM_SHADE_RGB = vec3f(0.36, 0.48, 0.58); const MIST_RGB = vec3f(0.78, 0.82, 0.84);
const SKY_RGB = vec3f(0.25, 0.38, 0.55);
// How much each shows: the shadow's darkness, the mist's cover, the liquid's cover at its densest.
const SHADOW = 0.35; const MIST = 0.8; const BODY = 0.96;
// The finest wisps of the mist are this many m across, and a fifth of that.
const WISP_M = 8.0;
// A drop of the spray shows while it is under `DROP_PX.x` pixels across, and none from `.y`.
const DROP_PX = vec2f(3.0, 6.0);
// The sheet of liquid on the land, once the wave broke, covers this much of the liquid's cover: the ground shows through.
const SHEET = 0.8;
// The crest's foam covers at least this share of it.
const CREST_SOLID = 0.85;
const NOISE_K = 911;

// The wave's photograph's layer `layer` at `q` m (along the wave's way and across it), tiles `side` m, seen at `e` m a
// pixel: its texel.
fn water_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  let uv = way * q / side;
  let g = e / side;
  return textureSampleGrad(water_tex, water_sampler, uv, layer, way * vec2f(g, 0.0), way * vec2f(0.0, g));
}

// The foam over a place `q` m of a wave of radius `radius` m, seen at `e` m a pixel, that covers about the share
// `amount` of it: the lace at each of its sizes that shows and the swirls, each even over 0..1, summed (the finest that
// shows weighs most, each coarser `FOAM_COARSER` times less, so near the photograph's lace shows as it is) and brought
// back to the spread of one, a stroke of foam where that passes the share's threshold; and its light (about 1).
fn foam(q: vec2f, amount: f32, radius: f32, e: f32, way: mat2x2f) -> vec2f {
  var sum = 0.0;
  var weights = 0.0;
  var light = 0.0;
  var lit = 0.0;
  var rank = 0.0;
  var side = FOAM_M;
  for (var k = 0; k < rolled(FOAM_SIZES); k++) {
    let shown = shows_at(FOAM_SHOWN * side, e);
    if (shown > 0.0) {
      let t = water_at(q + vec2f(37.0, 11.0) * f32(k) * side, side, 1, e, way);
      let w = shown * pow(FOAM_COARSER, rank);
      sum += w * (select(t.r, t.g, (k & 1) == 1) - 0.5);
      weights += w * w;
      light += w * (1.0 + 3.0 * (t.b - 0.5));
      lit += w;
      rank += shown;
    }
    side *= FOAM_STEP;
  }
  for (var j = 0; j < rolled(2); j++) {
    let size = SWIRL_RADII[j] * radius;
    let shown = SWIRL_WEIGHT * shows_at(0.5 * size, e) * pow(FOAM_COARSER, rank);
    let n = noise(way * q / size, NOISE_K + 10 + j).x;
    sum += shown * (smoothstep(-EVEN_ONE, EVEN_ONE, n) - 0.5);
    weights += shown * shown;
  }
  let v = 0.5 + select(0.0, sum / sqrt(max(weights, 1e-6)), weights > 0.0);
  let edge = 1.0 - amount;
  return vec2f(ease(edge - FOAM_SOFT, edge + FOAM_SOFT, v), select(1.0, clamp(light / max(lit, 1e-3), LIGHT_RANGE.x, LIGHT_RANGE.y), lit > 0.0));
}

// The slope of the small waves on the liquid at `q` m, seen at `e` m a pixel: east and south, as the map's sea's.
fn ripples(q: vec2f, e: f32, way: mat2x2f) -> vec2f {
  var s = vec2f(0.0);
  for (var k = 0; k < rolled(3); k++) {
    let side = SEA_M * pow(5.0, f32(k));
    let shown = shows_at(0.25 * side, e);
    if (shown > 0.0) { s += shown * 0.9 * (water_at(q, side, 0, e, way).rg - 0.5); }
  }
  return s;
}

// One wave over the pixel at `p` m from the origin, seen at `e` m a pixel: its colour in linear light, premultiplied,
// and its cover.
fn one_wave(p: vec2f, at: vec4f, run: vec4f, e: f32) -> vec4f {
  let radius = run.x;
  let start = run.y;
  let age = run.z;
  let travel = run.w;
  let rel = p - at.xy;
  // A ring (no way, `at.zw` none): it runs out from `at`, its way back toward there; else a front from the way `at.zw`.
  let ring = dot(at.zw, at.zw) < 0.25;
  let rho = max(length(rel), 1e-3);
  let toward = select(at.zw, -rel / rho, ring);
  let side_way = vec2f(-toward.y, toward.x);
  // Along the wave's way (toward the open low ground, or the ring's middle) and across it, m: of a ring, from where it
  // breaks `start` m out, and across along one fixed way (its noise has no seam round the ring).
  let a = select(dot(rel, toward), start - rho, ring);
  let b = select(dot(rel, side_way), dot(rel, RING_SIDE), ring);
  let broke = age - travel;
  let front = select(-RUN_RADII * radius * (1.0 - exp(-broke / RUN_S)), start * (1.0 - age / travel), broke < 0.0);
  let power = ease(0.0, RISE_S, age) * select(exp(-broke / (RUN_S + DRAIN_S)), 1.0, broke < 0.0);
  let drained = select(1.0 - ease(0.3 * DRAIN_S, DRAIN_S + RUN_S, broke), 1.0, broke < 0.0);
  if (power * drained <= 0.002) { return vec4f(0.0); }
  // Its front: bowed and ragged, moving with the wave (the noise slides along it as the wave comes in).
  let width = radius * (WIDTH_RADII + WIDTH_FAR * max(front, 0.0) / radius);
  let across = select(b / width, 0.0, ring);
  let n1 = noise(vec2f(b / (RAGGED_SIZE * radius), 0.35 * age), NOISE_K).x;
  let n2 = noise(vec2f(b / (0.1 * radius), 0.9 * age), NOISE_K + 1).x;
  let n3 = noise(vec2f(b / (0.025 * radius), 1.7 * age), NOISE_K + 5).x;
  let swept = front + BOW_RADII * radius * across * across + RAGGED_RADII * radius * n1;
  let x = (a - swept) / radius - RAGGED_RADII * (0.4 * n2 + 0.12 * n3);
  // (The wave's height and light follow its front without its finer rag, which only tears its foam's edge.)
  let x_body = (a - swept) / radius;
  let ends = 1.0 - ease(ENDS.x, ENDS.y, abs(across) + 0.2 * n1 + 0.1 * noise(vec2f(a / (0.3 * radius), b / (0.3 * radius)), NOISE_K + 6).x);
  if (ends <= 0.0 || x < -SPRAY_RADII - 0.1 || x > FADE_RADII.y) { return vec4f(0.0); }
  // The liquid's places as it moves with the front, and the way it runs (its foam is streaked along it).
  let flat = vec2f(a - front, b);
  let q = flat + STIR_RADII * radius * vec2f(noise(flat / (STIR_SIZE * radius), NOISE_K + 12).x, noise(flat / (STIR_SIZE * radius) + vec2f(5.2, 1.3), NOISE_K + 12).x);
  let way = mat2x2f(1.0 / STREAK, 0.0, 0.0, 1.0);
  let strength = power * ends;
  var out = vec4f(0.0);
  // Its shadow on the land ahead.
  if (x < 0.0) {
    let shade = SHADOW * strength * ease(-SHADOW_RADII, 0.0, x) * select(1.0, drained, broke > 0.0);
    out = vec4f(0.0, 0.0, 0.0, shade);
  }
  // The liquid behind the front: its height (a steep face, a long back) lights its slope; its surface its ripples.
  if (x > 0.0) {
    // (Its height (x / c) e^(1 - x / c) peaks at the crest, c = `CREST_RADII`; its slope falls through none there.)
    let u = x_body / CREST_RADII;
    let dh = (1.0 - u) * exp(1.0 - u) / CREST_RADII;
    let swell = noise(vec2f(a / (0.35 * radius), b / (0.6 * radius)), NOISE_K + 7);
    let slope = STEEP * strength * dh * toward + 0.1 * swell.yz + 0.6 * ripples(q, e, way);
    let n = normalize(vec3f(-slope, 1.0));
    let sun = max(dot(n, LIGHT), 0.0) / LIGHT.z;
    let sheen = 0.02 + 0.35 * pow(1.0 - n.z, 1.3);
    let lip = ease(1.0, 0.1, x_body) * strength;
    let after = ease(0.0, RUN_S + 0.5, broke);
    var liquid = mix(DEEP_RGB, LIP_RGB, lip) * (0.55 + 0.45 * sun) + SKY_RGB * sheen;
    liquid = mix(liquid, TURBID_RGB * (0.6 + 0.4 * sun), 0.6 * after);
    // Foam: all of the crest, ragged at its back; whitewater thinning behind it in streaks; lace over the turbid sheet.
    let crest = 1.0 - ease(0.5 * CREST_RADII, 1.5 * CREST_RADII, x_body + 0.3 * CREST_RADII * noise(q / (0.08 * radius), NOISE_K + 13).x);
    let wake = (0.75 * exp(-x / 0.5) + 0.04) * strength + 0.35 * after;
    let f = foam(q, clamp(max(0.98 * crest * strength, wake), 0.0, 0.985), radius, e, way);
    let foam_rgb = mix(FOAM_SHADE_RGB, FOAM_RGB, ease(0.1, 1.1, sun)) * f.y;
    // (The crest is foam through and through: no hole in it shows the deep.)
    let rgb = mix(liquid, foam_rgb, max(f.x, CREST_SOLID * crest * strength));
    let cover = BODY * mix(1.0, SHEET, after) * strength * drained * (1.0 - ease(FADE_RADII.x, FADE_RADII.y, x)) * ease(0.0, 0.03, x);
    out = vec4f(rgb * cover, cover) + (1.0 - cover) * out;
  }
  // The spray thrown ahead of the crest: a mist in billows, and drops.
  if (x < 0.6 * CREST_RADII && broke < RUN_S + 0.5 * DRAIN_S) {
    let billow = noise(vec2f(a / (0.12 * radius) + 1.5 * age, b / (0.2 * radius)), NOISE_K + 2).x;
    let fine = noise(vec2f(a / (0.03 * radius) + 3.0 * age, b / (0.05 * radius)), NOISE_K + 3).x;
    let reach = ease(-SPRAY_RADII * (0.6 + 0.5 * billow), 0.0, x) * (1.0 - ease(0.0, 0.6 * CREST_RADII, x));
    // (Near, the mist's own wisps, `WISP_M` m across and a fifth of that, come in as they show.)
    var wisps = 0.0;
    for (var k = 0; k < rolled(2); k++) {
      let size = WISP_M * pow(0.2, f32(k));
      wisps += shows_at(0.5 * size, e) * noise(vec2f(a / size + 2.0 * age, b / (1.6 * size)), NOISE_K + 8 + k).x * (0.35 - 0.12 * f32(k));
    }
    let mist = MIST * strength * reach * ease(-0.7, 0.5, billow + 0.45 * fine + wisps) * select(1.0, 1.0 - ease(0.0, RUN_S + 0.5 * DRAIN_S, broke), broke > 0.0);
    // Drops: a speck in some cells of a lattice `drop` m across that slides ahead with the spray.
    let drop = max(0.0015 * radius, 3.0 * e);
    let cell = floor(vec2f(q.x / drop + 2.0 * age, q.y / drop));
    let w = lowbias(vec2i(cell), NOISE_K + 4);
    let inside = fract(vec2f(q.x / drop + 2.0 * age, q.y / drop)) - vec2f(byte_of(w, 0u), byte_of(w, 1u)) * 0.6 - 0.2;
    // (A drop is a speck of a few pixels: seen nearer, it would be a disc, and it fades out into the mist first.)
    let speck = select(0.0, 1.0 - ease(0.05, 0.2, length(inside)), byte_of(w, 2u) < 0.15 * reach) * (1.0 - ease(DROP_PX.x * e, DROP_PX.y * e, 0.4 * drop));
    let haze = min(mist + 0.8 * speck * strength, 0.95);
    out = vec4f(MIST_RGB * haze, haze) + (1.0 - haze) * out;
  }
  return out;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = waves.frame.xy;
  pix_local = waves.corner.xy + v.px * waves.frame.z;
  let e = waves.frame.z;
  var out = vec4f(0.0);
  // The oldest first, the newer over it: a wave coming in rides over the last one's sheet.
  for (var k = 0; k < rolled(i32(waves.corner.z)); k++) {
    let w = one_wave(pix_local, waves.at[k], waves.run[k], e);
    out = w + (1.0 - w.a) * out;
  }
  if (out.a <= 0.0) { return vec4f(0.0); }
  return vec4f(srgb(out.rgb / out.a) * out.a, out.a);
}
