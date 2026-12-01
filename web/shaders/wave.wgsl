// uses: draw.wgsl water.wgsl
// Tsunami's waves over the map (web/src/brush-wave.ts, god-wave.ts), drawn on a canvas of their own over it while waves
// are under way. Each wave is a wall of liquid that rolls in from the open low ground toward the brush, seen from
// above: a long front, bowed forward in its middle and ragged, that casts a shadow and throws spray ahead of it. Behind
// the front the wall's face rises steeply to a crest and falls away in a long back, over which a train of lesser swells
// follows (an undular bore, Favre 1935), each a band of light and shade. The liquid is deep and dark where it is thick,
// green-lit where the sun shines through the thin lip, and reflects the sky and the sun in its small waves. The crest
// is breaking white water of real foam: bubbles lit by their own relief, thick and bright where they are packed,
// translucent over the liquid where they thin, and left behind the break in long streaks that the churning drags out
// and that fade into the liquid. Past the brush's centre the wave runs up the land, slows, turns to a sheet of turbid
// liquid whose foam turns tan, flecked with debris, and drains away. The foam, the small waves and the debris are the
// photographs of web/textures/water.png (ambientCG Foam001, CC0) and surge.png (ambientCG Foam003 and Poly Haven
// wood_chip_path, CC0; SOURCES.md), the foam's lace laid at several sizes so it shows its texture from far and near.
// Colours are the screen's shares, 0..1, premultiplied.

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
// The tsunami's three layers (web/textures/surge.png): a third foam (red its lace, even over 0..1; green and blue its
// relief, the normal's east and south); the relief of the first foam (red and green) and the third's light over its
// mean, halved (blue); and the flecks of a muddy flood, as colours.
@group(0) @binding(5) var surge_tex: texture_2d_array<f32>;

// The photographs repeat every this many m (as tex.wgsl lays them: the sea's first size, the foam's tile, the debris').
const SEA_M = 8.0; const FOAM_M = 1.5; const DEBRIS_M = 1.2;
// The foam's lace is laid at `FOAM_SIZES` sizes, each `FOAM_STEP` times the last from `FOAM_M`, and drawn where it
// shows (`shows_at` of `FOAM_SHOWN` of its tile): from far the large lace, near the fine. Each size is turned from the
// last by `FOAM_TURN` radians, so no tile's repeat shows. Over them lie swirls of foam `SWIRL_RADII` radii across
// (noise), which carry the foam's pattern seen from far.
const FOAM_SIZES = 6; const FOAM_STEP = 4.5; const FOAM_SHOWN = 0.12; const FOAM_TURN = 0.9; const SWIRL_RADII = vec3f(0.02, 0.06, 0.18);
// The swirls weigh this much against a lace; a stroke of foam fades in over this much of the summed lace about its
// threshold (a photograph's foam thins at its edge).
// (A size that weighs less than `FOAM_LEAST` of the finest is not read.)
const FOAM_LEAST = 0.05; const SWIRL_WEIGHT = 0.7; const FOAM_SOFT = 0.12; const FOAM_FILM = 0.15; const FOAM_COARSER = 0.5;
// The foam's light over its mean, as the lace's photograph gives it, held within this range (its darkest texels are the
// gaps between bubbles, which seen whole are not black).
const LIGHT_RANGE = vec2f(0.5, 1.35);
// How steep the relief of a bubble is, as the slope its normal map's xy gives per unit.
const FOAM_RELIEF = 4.5;
// Along the way the wave runs its foam is drawn `STREAK` times longer than across it at the front, `STREAK_BACK` more
// far behind it (from `STREAK_FROM` radii to `STREAK_TO`): the churning drags it into streaks.
const STREAK = 1.4; const STREAK_BACK = 2.2; const STREAK_FROM = 0.2; const STREAK_TO = 2.5;
// The fixed way across a ring's front its noise runs along (a unit vector, east and south).
const RING_SIDE = vec2f(0.6, 0.8);
// The liquid's places are stirred by `STIR_RADII` radii of noise `STIR_SIZE` radii across, so its foam swirls.
const STIR_RADII = 0.015; const STIR_SIZE = 0.12;
// The foam is carried with the water, which runs `FLOW` of the wave's own way: its pattern slides back from the front.
const FLOW = 0.7;

// A wave's front lies its start out when it is launched and comes in at one speed, reaching the brush's centre as it
// breaks; then it runs up past it `RUN_RADII` radii, slowing over `RUN_S` s, and drains away over `DRAIN_S` s.
const RUN_RADII = 0.9; const RUN_S = 0.9; const DRAIN_S = 2.6;
// Over the land the front picks up mud at once: its foam turns tan, and the gaps in it brown, over the first `MUDDY_S` s.
const MUDDY_S = 0.5;
// The mist over the muddy front is this much as light: it is thrown up from mud.
const MUDDY_MIST = 0.3;
// A wave rises over its first `RISE_S` s; its front reaches `WIDTH_RADII` radii to each side of its way at the brush,
// wider far out by `WIDTH_FAR` of its distance, fading out from `ENDS.x` of that to `.y`; its sides trail by
// `BOW_RADII` radii; its front is ragged by `RAGGED_RADII` radii of noise `RAGGED_SIZE` radii across, and finer.
const RISE_S = 0.5; const WIDTH_RADII = 2.6; const WIDTH_FAR = 0.35; const ENDS = vec2f(0.45, 1.0); const BOW_RADII = 0.9;
const RAGGED_RADII = 0.11; const RAGGED_SIZE = 0.4;
// Across the wave, radii from its front: its crest of breaking foam `CREST_RADII` deep; the spray and its mist
// `SPRAY_RADII` ahead; its shadow `SHADOW_RADII` ahead; its liquid fades out behind it from `FADE_RADII.x` to `.y`.
const CREST_RADII = 0.3; const SPRAY_RADII = 0.35; const SHADOW_RADII = 0.6;
const FADE_RADII = vec2f(1.6, 4.5);
// The wave's height over its width for its light: a wall this many times as high as it is deep, so its face is steep.
const STEEP = 1.6;
// The train of swells behind the crest: `TRAIN_SLOPE` the slope of the first, a wave `TRAIN_RADII` radii long, falling
// off over `TRAIN_FALL` radii, its crest lines bent by `TRAIN_BEND` of a wavelength over noise `TRAIN_BEND_RADII` radii
// across and its strength swung by `TRAIN_GROUPS` of that noise.
const TRAIN_SLOPE = 0.55; const TRAIN_RADII = 0.5; const TRAIN_FALL = 1.8; const TRAIN_BEND = 0.7; const TRAIN_BEND_RADII = 0.45;
const TRAIN_GROUPS = 0.5;
// Colours, linear: the deep liquid of the thick wall, the light through its thin lip, the turbid sheet on the land, foam
// in the sun, the tint foam takes in shade (the sky's), tan foam on the sheet, the brown of the gaps in it, and the mist.
const WALL_DEEP = vec3f(0.003, 0.026, 0.062); const LIP_RGB = vec3f(0.025, 0.2, 0.2); const TURBID_RGB = vec3f(0.15, 0.13, 0.085);
const FOAM_RGB = vec3f(0.64, 0.66, 0.67); const FOAM_SHADE_RGB = vec3f(0.62, 0.78, 1.0); const FOAM_TAN_RGB = vec3f(0.17, 0.105, 0.055); const MUD_GAP_RGB = vec3f(0.045, 0.032, 0.02);
const MIST_RGB = vec3f(0.78, 0.82, 0.84);
// How much each shows: the shadow's darkness, the mist's cover, the liquid's cover at its densest.
const SHADOW = 0.35; const MIST = 0.4; const BODY = 0.96;
// The finest wisps of the mist are this many m across, and a fifth of that.
const WISP_M = 8.0;
// A drop of the spray shows while it is under `DROP_PX.x` pixels across, and none from `.y`.
const DROP_PX = vec2f(3.0, 6.0);
// The sheet of liquid on the land, once the wave broke, covers this much of the liquid's cover: the ground shows through.
const SHEET = 0.8;
// The crest's foam covers at least this share of it; the share of foam's light that reaches its gaps.
const FOAM_THIN = 0.5; const CREST_SOLID = 0.55; const GAP_LIGHT = 0.4;
// The foam behind the crest: `WAKE_FRONT` of it right behind, falling off over `WAKE_RADII` radii to a floor of
// `WAKE_FLOOR`, in streaks (`STREAK_CELLS`: radii along and across the streaks' noise), and long thin lines of
// `LINE_SHARE` of it reaching back `LINE_RADII` radii.
const WAKE_FRONT = 0.8; const WAKE_RADII = 0.38; const WAKE_FLOOR = 0.0; const STREAK_CELLS = vec2f(1.6, 0.05);
const LINE_SHARE = 0.7; const LINE_RADII = 2.2; const LINE_CELLS = vec2f(2.5, 0.1);
// The turbid sheet is laced with foam in patches, `SHEET_FOAM` of full.
const SHEET_FOAM = 0.4;
const NOISE_K = 911;

// The photograph's layer `layer` of `water_tex` at `q` m (along the wave's way and across it), turned by `turn`, tiles
// `side` m, seen at `e` m a pixel: its texel.
fn water_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  let uv = way * q / side;
  let g = e / side;
  return textureSampleGrad(water_tex, water_sampler, uv, layer, way * vec2f(g, 0.0), way * vec2f(0.0, g));
}
// The same of `surge_tex`.
fn surge_at(q: vec2f, side: f32, layer: i32, e: f32, way: mat2x2f) -> vec4f {
  let uv = way * q / side;
  let g = e / side;
  return textureSampleGrad(surge_tex, water_sampler, uv, layer, way * vec2f(g, 0.0), way * vec2f(0.0, g));
}

// The turn of `FOAM_TURN` radians `k` times, as a matrix (which stands the photograph's slopes in the wave's frame by
// its transpose).
fn turned(k: f32) -> mat2x2f {
  let t = FOAM_TURN * k;
  return mat2x2f(cos(t), sin(t), -sin(t), cos(t));
}

// The share of the foam's full light a surface lit `lit` (1 flat, in the sun) takes: its shaded sides keep the sky's.
fn lit_share(lit: f32) -> f32 { return mix(0.3, 1.0, ease(0.0, 1.0, lit)) + 0.3 * max(lit - 1.0, 0.0); }

// What the foam makes of a place: the share it covers, its light (about 1) and the slope of its bubbles.
struct Foam { cover: f32, light: f32, slope: vec2f }

// The foam over a place `q` m of a wave of radius `radius` m, seen at `e` m a pixel, that covers about the share
// `amount` of it: the lace at each of its sizes that shows and the swirls, each even over 0..1, summed (the finest that
// shows weighs most, each coarser `FOAM_COARSER` times less, so near the photograph's lace shows as it is) and brought
// back to the spread of one, a stroke of foam where that passes the share's threshold; its light, and the slope of its
// bubbles. Foam001 and Foam003 take the sizes by turns.
fn foam(q: vec2f, amount: f32, radius: f32, e: f32, way: mat2x2f) -> Foam {
  var sum = 0.0;
  var weights = 0.0;
  var light = 0.0;
  var lit = 0.0;
  var slope = vec2f(0.0);
  var rank = 0.0;
  var side = FOAM_M;
  for (var k = 0; k < rolled(FOAM_SIZES); k++) {
    let shown = shows_at(FOAM_SHOWN * side, e);
    let w = shown * pow(FOAM_COARSER, rank);
    if (w > FOAM_LEAST) {
      let turn = turned(f32(k));
      let at = q + vec2f(37.0, 11.0) * f32(k) * side;
      let relief = surge_at(at, side, 1, e, turn * way);
      var lace = 0.0;
      var tone = 0.0;
      var bubbles = vec2f(0.0);
      if ((k & 1) == 0) {
        let t = water_at(at, side, 1, e, turn * way);
        lace = t.r; tone = t.b; bubbles = relief.rg;
      } else {
        let t = surge_at(at, side, 0, e, turn * way);
        lace = t.r; tone = relief.b; bubbles = t.gb;
      }
      sum += w * (lace - 0.5);
      weights += w * w;
      light += w * (1.0 + 3.0 * (tone - 0.5));
      slope += w * (-2.0 * FOAM_RELIEF) * (transpose(turn) * (bubbles - 0.5));
      lit += w;
    }
    rank += shown;
    side *= FOAM_STEP;
  }
  for (var j = 0; j < rolled(3); j++) {
    let size = SWIRL_RADII[j] * radius;
    let shown = SWIRL_WEIGHT * shows_at(0.5 * size, e) * pow(FOAM_COARSER, rank);
    let n = noise(way * q / size, NOISE_K + 10 + j).x;
    sum += shown * (smoothstep(-EVEN_ONE, EVEN_ONE, n) - 0.5);
    weights += shown * shown;
  }
  let v = 0.5 + select(0.0, sum / sqrt(max(weights, 1e-6)), weights > 0.0);
  // (Thin foam is a film, not specks: its edge is the softer the less there is.)
  let edge = 1.0 - amount;
  let soft = FOAM_SOFT + FOAM_FILM * (1.0 - ease(0.1, 0.6, amount));
  var out: Foam;
  out.cover = ease(edge - soft, edge + soft, v);
  out.light = select(1.0, clamp(light / max(lit, 1e-3), LIGHT_RANGE.x, LIGHT_RANGE.y), lit > 0.0);
  out.slope = select(vec2f(0.0), slope / lit, lit > 0.0);
  return out;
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

// Where a pixel stands in a wave, in the wave's own frame.
struct Place {
  // Along the wave's way (toward the open low ground) and across it, m from where it breaks.
  a: f32, b: f32,
  // Radii behind the front (negative ahead of it), and the same without the front's fine rag.
  x: f32, x_body: f32,
  // How far the front has come, m, and since it broke, s (negative before).
  came: f32, broke: f32,
  // The wave's strength over its length, its share still standing, and how much it turned to a sheet on the land.
  strength: f32, drained: f32, after: f32, muddy: f32,
  radius: f32, age: f32, toward: vec2f, front: f32, ok: bool,
}

// The place of the pixel at `p` m from the origin in the wave (`ok` false where the wave does not reach it).
fn place(p: vec2f, at: vec4f, run: vec4f) -> Place {
  var out: Place;
  out.ok = false;
  let radius = run.x;
  let start = run.y;
  let age = run.z;
  let travel = run.w;
  let rel = p - at.xy;
  // A ring (no way, `at.zw` none): it runs out from `at`, its way back toward there; else a front from the way `at.zw`.
  let ring = dot(at.zw, at.zw) < 0.25;
  let rho = max(length(rel), 1e-3);
  let toward = select(at.zw, -rel / rho, ring);
  // Along the wave's way (toward the open low ground, or the ring's middle) and across it, m: of a ring, from where it
  // breaks `start` m out, and across along one fixed way (its noise has no seam round the ring).
  let a = select(dot(rel, toward), start - rho, ring);
  let b = select(dot(rel, vec2f(-toward.y, toward.x)), dot(rel, RING_SIDE), ring);
  let broke = age - travel;
  let front = select(-RUN_RADII * radius * (1.0 - exp(-broke / RUN_S)), start * (1.0 - age / travel), broke < 0.0);
  let power = ease(0.0, RISE_S, age) * select(exp(-broke / (RUN_S + DRAIN_S)), 1.0, broke < 0.0);
  let drained = select(1.0 - ease(0.3 * DRAIN_S, DRAIN_S + RUN_S, broke), 1.0, broke < 0.0);
  if (power * drained <= 0.002) { return out; }
  // Its front: bowed and ragged, moving with the wave (the noise slides along it as the wave comes in).
  let width = radius * (WIDTH_RADII + WIDTH_FAR * max(front, 0.0) / radius);
  let across = select(b / width, 0.0, ring);
  let n1 = noise(vec2f(b / (RAGGED_SIZE * radius), 0.35 * age), NOISE_K).x;
  let n2 = noise(vec2f(b / (0.1 * radius), 0.9 * age), NOISE_K + 1).x;
  let n3 = noise(vec2f(b / (0.025 * radius), 1.7 * age), NOISE_K + 5).x;
  let swept = front + BOW_RADII * radius * across * across + RAGGED_RADII * radius * n1;
  let ends = 1.0 - ease(ENDS.x, ENDS.y, abs(across) + 0.2 * n1 + 0.1 * noise(vec2f(a / (0.3 * radius), b / (0.3 * radius)), NOISE_K + 6).x);
  let x = (a - swept) / radius - RAGGED_RADII * (0.4 * n2 + 0.12 * n3);
  if (ends <= 0.0 || x < -SPRAY_RADII - 0.1 || x > FADE_RADII.y) { return out; }
  out.a = a; out.b = b; out.x = x; out.x_body = (a - swept) / radius;
  out.came = start - front; out.front = front; out.broke = broke;
  out.strength = power * ends; out.drained = drained; out.after = ease(0.0, RUN_S + 0.5, broke); out.muddy = ease(0.0, MUDDY_S, broke);
  out.radius = radius; out.age = age; out.toward = toward; out.ok = true;
  return out;
}

// The slope along the wave's way of the swells that follow the crest at `x` radii behind it, over `b` m across and `a`
// m along: each crest a band of light and shade (the first as steep as `TRAIN_SLOPE`).
fn train_slope(pl: Place) -> f32 {
  let bend = noise(vec2f(pl.a / (TRAIN_BEND_RADII * pl.radius), pl.b / (TRAIN_BEND_RADII * pl.radius)), NOISE_K + 20).x;
  let groups = 1.0 - TRAIN_GROUPS + TRAIN_GROUPS * (0.5 + 0.5 * noise(vec2f(pl.a / (0.6 * pl.radius), pl.b / (0.25 * pl.radius)), NOISE_K + 21).x);
  let phase = 2.0 * PI * (pl.x_body / TRAIN_RADII + TRAIN_BEND * bend);
  return TRAIN_SLOPE * groups * exp(-pl.x_body / TRAIN_FALL) * ease(0.05, 0.4, pl.x_body) * cos(phase);
}

// The liquid behind the front at `pl`, seen at `e` m a pixel: its colour in linear light and its cover. `q` is the
// place of its small waves and foam (m, carried with the water).
fn liquid(pl: Place, q: vec2f, way: mat2x2f, e: f32) -> vec4f {
  let radius = pl.radius;
  // (Its height (x / c) e^(1 - x / c) peaks at the crest, c = `CREST_RADII`; its slope falls through none there.)
  let u = pl.x_body / CREST_RADII;
  let dh = (1.0 - u) * exp(1.0 - u) / CREST_RADII;
  let height = clamp(u * exp(1.0 - u), 0.0, 1.0) + 0.3 * exp(-pl.x_body / 1.5);
  let heave = noise(vec2f(pl.a / (0.35 * radius), pl.b / (0.6 * radius)), NOISE_K + 7);
  let lip = ease(1.0, 0.1, pl.x_body) * pl.strength;
  let big = (STEEP * pl.strength * dh + train_slope(pl)) * pl.toward + 0.1 * heave.yz;
  // The small waves are steeper where the liquid is wild, at the crest.
  let chop = 0.45 + 0.9 * lip;
  let small = chop * sea_slope(q, e, mat2x2f(1.0, 0.0, 0.0, 1.0));
  let n = normalize(vec3f(-(big + small), 1.0));
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 1.6);
  let thick = clamp(height, 0.0, 1.0);
  // The liquid: dark and deep where thick, light through its lip, and the sky and the sun on its small waves.
  var rgb = mix(DEEP_WATER, WALL_DEEP, thick) * (0.55 + 0.45 * sun) + LIP_RGB * lip * (0.35 + 0.65 * ease(0.0, 1.2, sun)) + surface_seen(big + small, vec3f(0.0, 0.0, 1.0), 0.0);
  // Over the land it is a turbid sheet, flecked with debris (the photograph's bark and wood).
  let fleck = surge_at(q + vec2f(5.0, 3.0), DEBRIS_M, 2, e, mat2x2f(1.0, 0.0, 0.0, 1.0)).rgb;
  let debris = 4.0 * pow(fleck, vec3f(2.2));
  let debris_light = dot(debris, vec3f(1.0 / 3.0));
  let blotch = 0.8 + 0.4 * noise(q / (0.1 * radius), NOISE_K + 30).x;
  rgb = mix(rgb, TURBID_RGB * blotch * mix(vec3f(1.0), debris, 0.6) * (0.6 + 0.4 * sun), 0.6 * max(pl.after, pl.muddy));
  // Foam: all of the crest, ragged at its back; whitewater thinning behind it in streaks and long lines; lace over the
  // turbid sheet.
  let ahead = 1.0 - ease(0.5 * CREST_RADII, 1.5 * CREST_RADII, pl.x_body + 0.3 * CREST_RADII * noise(q / (0.08 * radius), NOISE_K + 13).x);
  let streaks = 0.3 + 1.1 * ease(-0.6, 0.7, noise(vec2f(q.x / (STREAK_CELLS.x * radius), q.y / (STREAK_CELLS.y * radius)), NOISE_K + 31).x);
  let ridge = noise(vec2f(q.x / (LINE_CELLS.x * radius), q.y / (LINE_CELLS.y * radius)), NOISE_K + 32).x;
  // (Some lines are missing and each comes and goes along its length.)
  let some = ease(-0.4, 0.5, noise(vec2f(q.x / (0.7 * radius), q.y / (0.35 * radius)), NOISE_K + 34).x);
  let lines = LINE_SHARE * some * (1.0 - ease(0.04, 0.3, abs(ridge))) * exp(-pl.x / LINE_RADII);
  let blotch_foam = ease(-0.2, 0.6, noise(q / (0.15 * radius), NOISE_K + 33).x);
  let wake = (WAKE_FRONT * exp(-pl.x / WAKE_RADII) * streaks + WAKE_FLOOR + lines) * pl.strength + SHEET_FOAM * blotch_foam * pl.after;
  let amount = clamp(max(0.9 * ahead * pl.strength, wake), 0.0, 0.985);
  let f = foam(q, amount, radius, e, way);
  // Each bubble's relief takes the light; the gaps between them lie in their own shade.
  let nf = normalize(vec3f(-(0.4 * big + f.slope), 1.0));
  let lit = clamp(dot(nf, LIGHT) / LIGHT.z, 0.0, 1.5);
  var foam_rgb = FOAM_RGB * mix(FOAM_SHADE_RGB, vec3f(1.0), ease(0.2, 1.1, lit)) * lit_share(lit) * f.light;
  foam_rgb = mix(foam_rgb, FOAM_TAN_RGB * mix(vec3f(1.0), vec3f(debris_light), 0.5) * (0.5 + 0.5 * lit), 0.85 * pl.muddy);
  let solid = CREST_SOLID * (1.0 - 0.4 * pl.muddy) * ahead * pl.strength;
  let gap = mix(mix(rgb, foam_rgb * GAP_LIGHT, 0.6), MUD_GAP_RGB, 0.7 * pl.muddy);
  // (Thin foam lets the liquid show through; the thick crest hides it.)
  let opaque = mix(FOAM_THIN, 1.0, ease(0.2, 0.8, amount));
  rgb = mix(rgb, mix(gap, foam_rgb, f.cover), max(f.cover * opaque, solid));
  let cover = BODY * mix(1.0, SHEET, pl.after) * pl.strength * pl.drained * (1.0 - ease(FADE_RADII.x, FADE_RADII.y, pl.x)) * ease(0.0, 0.03, pl.x);
  return vec4f(rgb, cover);
}

// The spray thrown ahead of the crest at `pl`, seen at `e` m a pixel, premultiplied: a mist in billows, and drops. `q`
// is the place of its drops (m).
fn spray(pl: Place, q: vec2f, e: f32) -> vec4f {
  let radius = pl.radius;
  let a = pl.a; let b = pl.b; let age = pl.age;
  let billow = noise(vec2f(a / (0.14 * radius) + 1.5 * age, b / (0.14 * radius)), NOISE_K + 2).x;
  let fine = noise(vec2f(a / (0.04 * radius) + 3.0 * age, b / (0.04 * radius)), NOISE_K + 3).x;
  let reach = ease(-SPRAY_RADII * (0.6 + 0.5 * billow), 0.0, pl.x) * (1.0 - ease(0.0, 0.25 * CREST_RADII, pl.x));
  // (Near, the mist's own wisps, `WISP_M` m across and a fifth of that, come in as they show.)
  var wisps = 0.0;
  for (var k = 0; k < rolled(2); k++) {
    let size = WISP_M * pow(0.2, f32(k));
    wisps += shows_at(0.5 * size, e) * noise(vec2f(a / size + 2.0 * age, b / (1.6 * size)), NOISE_K + 8 + k).x * (0.35 - 0.12 * f32(k));
  }
  let gone = select(1.0, 1.0 - ease(0.0, RUN_S + 0.5 * DRAIN_S, pl.broke), pl.broke > 0.0);
  let mist = MIST * pl.strength * reach * ease(-0.7, 0.5, billow + 0.45 * fine + wisps) * gone;
  // Drops: a speck in some cells of a lattice `drop` m across that slides ahead with the spray.
  let drop = max(0.0015 * radius, 3.0 * e);
  let cell = floor(vec2f(q.x / drop + 2.0 * age, q.y / drop));
  let w = lowbias(vec2i(cell), NOISE_K + 4);
  let inside = fract(vec2f(q.x / drop + 2.0 * age, q.y / drop)) - vec2f(byte_of(w, 0u), byte_of(w, 1u)) * 0.6 - 0.2;
  // (A drop is a speck of a few pixels: seen nearer, it would be a disc, and it fades out into the mist first.)
  let speck = select(0.0, 1.0 - ease(0.05, 0.2, length(inside)), byte_of(w, 2u) < 0.08 * reach) * (1.0 - ease(DROP_PX.x * e, DROP_PX.y * e, 0.4 * drop));
  let haze = min(mist + 0.8 * speck * pl.strength, 0.95);
  return vec4f(MIST_RGB * mix(1.0, MUDDY_MIST, pl.muddy) * haze, haze);
}

// One wave over the pixel at `p` m from the origin, seen at `e` m a pixel: its colour in linear light, premultiplied,
// and its cover.
fn one_wave(p: vec2f, at: vec4f, run: vec4f, e: f32) -> vec4f {
  let pl = place(p, at, run);
  if (!pl.ok) { return vec4f(0.0); }
  let radius = pl.radius;
  // The liquid's places as it moves with the front (carried back at `FLOW` of the wave's way), stirred; and the way it
  // runs (its foam is streaked along it, more the farther behind the front).
  let flat = vec2f(pl.a + FLOW * pl.came, pl.b);
  let q = flat + STIR_RADII * radius * vec2f(noise(flat / (STIR_SIZE * radius), NOISE_K + 12).x, noise(flat / (STIR_SIZE * radius) + vec2f(5.2, 1.3), NOISE_K + 12).x);
  let streak = STREAK + STREAK_BACK * ease(STREAK_FROM, STREAK_TO, pl.x);
  let way = mat2x2f(1.0 / streak, 0.0, 0.0, 1.0);
  var out = vec4f(0.0);
  // Its shadow on the land ahead.
  if (pl.x < 0.0) {
    out = vec4f(0.0, 0.0, 0.0, SHADOW * pl.strength * ease(-SHADOW_RADII, 0.0, pl.x) * select(1.0, pl.drained, pl.broke > 0.0));
  }
  if (pl.x > 0.0) {
    let l = liquid(pl, q, way, e);
    out = vec4f(l.rgb * l.a, l.a) + (1.0 - l.a) * out;
  }
  if (pl.x < 0.25 * CREST_RADII && pl.broke < RUN_S + 0.5 * DRAIN_S) {
    let s = spray(pl, vec2f(pl.a - pl.front, pl.b), e);
    out = s + (1.0 - s.a) * out;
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
