// The wave's torrent over the land (wave.wgsl): the flood's water (lib/flood.wgsl `flood_body`) behind a bright, ragged,
// foaming bore, its froth the third foam's lace of the photographs of the wave's canvas (web/textures/water.png and
// surge.png: ambientCG Foam001 and Foam003 and Poly Haven wood_chip_path, CC0; SOURCES.md). It defines the hooks the flood's
// look reads its photographs by (`water_at`, `surge_at`).

// ---- Its photographs and their foam. ----

// The foam's tile repeats every this many m.
const FOAM_M = 1.5;
// The foam's lace is laid at `FOAM_SIZES` sizes, each `FOAM_STEP` times the last from `FOAM_M`, and drawn where it
// shows (`shows_at` of `FOAM_SHOWN` of its tile): from far the large lace, near the fine. Each size is turned from the
// last by `FOAM_TURN` radians, so no tile's repeat shows. Over them lie swirls of foam `SWIRL_RADII` radii across
// (noise), which carry the foam's pattern seen from far.
const FOAM_SIZES = 6; const FOAM_STEP = 4.5; const FOAM_SHOWN = 0.12; const FOAM_TURN = WAVE_TURN_K; const SWIRL_RADII = vec3f(0.02, 0.06, 0.18);
// The swirls weigh this much against a lace; a stroke of foam fades in over this much of the summed lace about its
// threshold (a photograph's foam thins at its edge).
// (A size that weighs less than `FOAM_LEAST` of the finest is not read.)
const FOAM_LEAST = 0.05; const SWIRL_WEIGHT = 0.7; const FOAM_SOFT = 0.12; const FOAM_FILM = 0.04; const FOAM_COARSER = 0.5;
// The foam's light over its mean, as the lace's photograph gives it, held within this range (its darkest texels are the
// gaps between bubbles, which seen whole are not black).
const LIGHT_RANGE = vec2f(0.5, 1.35);
// How steep the relief of a bubble is, as the slope its normal map's xy gives per unit.
const FOAM_RELIEF = 4.5;
// The torrent's cover where deep, how much thinner it is toward its edge (`TORRENT_THIN`), the share of its mats and of
// the wetted ground's cover, and the depth of the bore, radii.
const TORRENT_COVER = 0.97; const TORRENT_THIN = 0.0; const WET_SHARE = 0.4; const BORE_RADII = 0.07;
// The foam's cover over thin water: at least this share of it is lace's; the crest's foam hides the liquid under it.
const FOAM_THIN = 0.5;
// The water's two layers (web/textures/water.png): a sea of small waves (red and green its slope east and south) and
// the foam's lace (red and green, each even over 0..1; blue its light over its mean, halved).
@group(0) @binding(3) var water_tex: texture_2d_array<f32>;
@group(0) @binding(4) var water_sampler: sampler;
// The tsunami's three layers (web/textures/surge.png): a third foam (red its lace, even over 0..1; green and blue its
// relief, the normal's east and south); the relief of the first foam (red and green) and the third's light over its
// mean, halved (blue); and the flecks of a muddy flood, as colours.
@group(0) @binding(5) var surge_tex: texture_2d_array<f32>;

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

// The torrent's colour in linear light and its cover, seen at `e` m a pixel, its foam drawn out along its way by `way`.
fn torrent(pl: Torrent, way: mat2x2f, e: f32) -> vec4f {
  let radius = pl.radius;
  let b = flood_body(pl, way, e);
  var rgb = b.rgb;
  let bent = pl.q + vec2f(0.0, 0.1 * radius * noise(vec2f(pl.q.x / (0.6 * radius), pl.q.y / (0.25 * radius)), NOISE_K + 40).x);
  // Froth: a bright ragged bore at the front, then bands of it that stream back.
  let bore = 1.0 - ease(0.0, BORE_RADII, pl.x + 0.03 * noise(pl.q / (0.02 * radius), NOISE_K + 46).x);
  let bands = 0.45 * exp(-pl.x / 0.45) * (0.4 + 0.9 * b.streak) + 0.3 * ease(0.1, 0.7, b.flow) * exp(-pl.x / 1.2);
  let amount = clamp(max(0.92 * bore, bands), 0.0, 0.985);
  let f = foam(bent, amount, radius, e, way);
  let nf = normalize(vec3f(-(0.4 * b.big + f.slope), 1.0));
  let lit = clamp(dot(nf, LIGHT) / LIGHT.z, 0.0, 1.5);
  let froth = FLOOD_FOAM_RGB * mix(vec3f(0.7, 0.8, 1.0), vec3f(1.0), ease(0.2, 1.1, lit)) * lit_share(lit) * f.light;
  let opaque = mix(FOAM_THIN, 1.0, ease(0.2, 0.8, amount));
  rgb = mix(rgb, mix(FLOOD_GAP_RGB, froth, f.cover), max(f.cover * opaque, 0.6 * bore));
  // Opaque where deep, thinning toward the back where the ground shows through; the wetted ground it leaves is dark.
  let deep = TORRENT_COVER * (1.0 - TORRENT_THIN * ease(0.5, 1.6, pl.x)) * pl.depth;
  let wet = WET_SHARE * pl.wet;
  let cover = max(deep, wet) * ease(0.0, 0.02, pl.x) * (1.0 - ease(FADE_RADII.x, FADE_RADII.y, pl.x));
  rgb = mix(FLOOD_WET_RGB, rgb, deep / max(max(deep, wet), 1e-3));
  return vec4f(rgb, cover);
}
