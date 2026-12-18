// The surface of running water that moves (a flow map), for the programs that draw channels (river_water.wgsl) and the
// light pass: the numbers it needs are motion.wgsl's.
// The surface of running water seen at `e` m a pixel, running `down` (a unit vector) with the signs `flow` of its flow
// (lib/flow.wgsl `flow_signs`), white over `white` of it, at real time `t` s: its slope east and south, the mean square
// slope of the waves too small to show, the light they focus on its bed (1 on the mean), and the share of it foam covers.
// Its pattern runs down the flow (a flow map: two copies slid along it, each faded out as it starts again and the other
// at its full, so it never stretches and never jumps; Vlachos 2010): each copy runs `FLOW_CYCLE_M` of the slowest water's
// slide in `FLOW_CYCLE_S` (a whole number of cycles in the real time's wrap, `FLOW_CYCLES`), a pool's at that pace, a
// riffle's `PACE_ROUGH` more and a steep reach's `PACE_FAST` more; the second copy is set `FLOW_COPY_M` off. A pool lies
// smooth, of mean square slope `POOL_MSS`; a riffle's water is broken, up to `RIFFLE_MSS` (as steep as wind waves of
// 8 m/s by Cox and Munk 1954); a channel too narrow for its pools and riffles to show is `ROUGH_FAR` (river_water.wgsl) broken, the mean of
// a reach. Foam is white water's lace (tex.wgsl `foam_read`): a share s of the water white covers the texels of the lace
// over 1 - s, softened over `FOAM_SOFT` of it either side, so its mean is s at any zoom; its light varies by `FOAM_TONE`
// of the lace's own.
const POOL_MSS = 0.01; const RIFFLE_MSS = 0.045;
const FLOW_CYCLE_M = 2.0; const FLOW_CYCLES = 716.0; const PACE_ROUGH = 1.0; const PACE_FAST = 2.0; const FLOW_COPY_M = vec2f(1.37, 2.71);
const FOAM_SOFT = 0.12; const FOAM_TONE = 0.6;
// White water is broken water that the flow draws out: each cell of the lace is drawn smeared down the flow, `FOAM_SMEAR_M` m
// long, or `FOAM_SMEAR_PX` pixels where that is shorter (a streak longer than the lace's cells in pixels averages their
// holes away: close up the lace keeps its gaps) (`FOAM_TAPS` reads along it, each its share of the foam, so the mean share
// stays `white`) and its edge across the flow
// lies soft over `FOAM_EDGE_M` m either side, the width of the film of its bubbles' last rows. The lace's edge is also
// moved by the finer lace (`foam_fine`, cells `FOAM_FINE_M`) by up to `FOAM_FINE_CUT` of the lace's value, so its edge is
// ragged as a bubble raft's is, not a smooth blot.
const FOAM_SMEAR_M = 1.2; const FOAM_SMEAR_PX = 12.0; const FOAM_TAPS = 9; const FOAM_EDGE_M = 0.04; const FOAM_FINE_CUT = 0.3;
// The share of the water that foam of share `white` covers at `e` m a pixel, with the foam's light, over the lace slid `drift`
// m, running `down` (a unit vector): both -1 where the lace is finer than a few pixels (its mean, `white`, is the foam).
fn foam_lace(e: f32, drift: vec2f, down: vec2f, white: f32) -> vec2f {
  let middle = foam_read(e, drift);
  if (middle.x < 0.0) { return middle; }
  let cut = 1.0 - white + FOAM_FINE_CUT * (foam_fine(e, drift) - 0.5);
  let across = vec2f(-down.y, down.x) * FOAM_EDGE_M;
  var share = smoothstep(cut - FOAM_SOFT, cut + FOAM_SOFT, foam_read(e, drift - across).x)
    + smoothstep(cut - FOAM_SOFT, cut + FOAM_SOFT, foam_read(e, drift + across).x);
  for (var k = 0; k < rolled(FOAM_TAPS); k++) {
    let along = down * (min(FOAM_SMEAR_M, FOAM_SMEAR_PX * e) * (f32(k) / f32(FOAM_TAPS - 1) - 0.5));
    share += smoothstep(cut - FOAM_SOFT, cut + FOAM_SOFT, foam_read(e, drift - along).x);
  }
  return vec2f(share / f32(FOAM_TAPS + 2), middle.y);
}
// A reach's water rolls in long ripples and swirls that the pixel's size shows when its waves are too small to: `ROLL_OCTAVES`
// octaves of noise from `ROLL_LONGEST_M` down, each half as long, of slope `ROLL_SLOPE` of the reach's, which slide
// down the flow as the waves do (two copies faded one into the other) at `ROLL_SPEED_M_S` of a pool's water, a whole
// number of the copy's cycles in the real time's wrap, each fading out as it shrinks below a few pixels (it would flicker).
const ROLL_SLOPE = 0.7; const ROLL_SPEED_M_S = 1.0; const ROLL_STREAM = 260;
fn rolls(e: f32, down: vec2f, pace: f32, t: f32) -> vec2f {
  let turn = mat2x2f(cos(TURN_A), sin(TURN_A), -sin(TURN_A), cos(TURN_A));
  var g = vec2f(0.0);
  var weights = 0.0;
  for (var j = 0; j < rolled(ROLL_OCTAVES); j++) {
    let size = ROLL_LONGEST_M * exp2(-f32(j));
    let shown = 1.0 - ease(size / 8.0, size / 2.0, e);
    if (shown <= 0.0) { continue; }
    let cycle = fract(round(ROLL_SPEED_M_S * REAL_WRAP_S / size) * t / REAL_WRAP_S);
    for (var k = 0; k < rolled(2); k++) {
      let phase = fract(cycle + 0.5 * f32(k));
      let weight = 1.0 - abs(2.0 * phase - 1.0);
      let slid = down * (pace * size * phase) + f32(k) * FLOW_COPY_M * size;
      let n = noise_l(lat_turned(size, -(turn * slid) / size), ROLL_STREAM + j);
      g += shown * weight * (transpose(turn) * n.yz);
      weights += shown * shown * weight * weight;
    }
  }
  return g / sqrt(max(weights, 1.0));
}
struct Surface { g: vec2f, hidden: f32, caustic: f32, foam: f32, tone: f32 }
fn running_surface(e: f32, down: vec2f, flow: vec3f, white: f32, t: f32) -> Surface {
  let mss = mix(POOL_MSS, RIFFLE_MSS, flow.x);
  let pace = 1.0 + PACE_ROUGH * flow.x + PACE_FAST * flow.z;
  let cycle = fract(FLOW_CYCLES * t / REAL_WRAP_S);
  let laced = shows_at(FOAM_LACE_M, e);
  let mottle = wave_patch(e);
  var g = vec2f(0.0);
  var weights = 0.0;
  var s = Surface(vec2f(0.0), mss * (1.0 - waves_shown(e)), 0.0, 0.0, 0.0);
  for (var k = 0; k < rolled(2); k++) {
    let phase = fract(cycle + 0.5 * f32(k));
    let weight = 1.0 - abs(2.0 * phase - 1.0);
    let drift = down * (pace * FLOW_CYCLE_M * phase) + f32(k) * FLOW_COPY_M;
    let w = waves_read(e, drift, mottle);
    g += weight * w.xy;
    weights += weight * weight;
    s.caustic += weight * w.z;
    var lace = vec2f(-1.0, 0.5);
    if (white > 0.0) { lace = foam_lace(e, drift, down, white); }
    s.foam += weight * select(white, lace.x, lace.x >= 0.0);
    s.tone += weight * lace.y;
  }
  // (The two copies' slopes are summed as random waves are: their spread kept whole as the weights shift.)
  s.g = sqrt(0.5 * mss) * (g / sqrt(max(weights, 1e-6)) + ROLL_SLOPE * rolls(e, down, pace, t));
  s.foam = mix(white, s.foam, laced);
  s.tone = mix(1.0, 2.0 * s.tone, FOAM_TONE * laced);
  return s;
}
// What the light pass needs of running water: the way it runs (0..1 of a turn) and how broken and how fast it is (the
// first and third of the signs of its flow, quantised to their bytes).
fn running_coded(down: vec2f, flow: vec3f) -> vec3f { return vec3f(quant(fract(atan2(down.y, down.x) / TAU)), quant(flow.x), quant(flow.z)); }
fn running_down(code: vec3f) -> vec2f { return vec2f(cos(TAU * code.x), sin(TAU * code.x)); }
fn running_flow(code: vec3f) -> vec3f { return vec3f(code.y, 0.0, code.z); }
// Bright facets face the sun. Slopes in units of the calm pool's rms slope, so unresolved ripples
// leave no flat white veil. The map and the moving light pass mirror the same fraction of the sky.
const GLINT_SLOPES = vec2f(0.45, 2.2); const GLINT_SKY = 0.19;
fn running_glint(g: vec2f) -> vec3f {
  let tilt = dot(g, normalize(LIGHT.xy)) / sqrt(0.5 * POOL_MSS);
  return GLINT_SKY * SKY * smoothstep(GLINT_SLOPES.x, GLINT_SLOPES.y, tilt);
}
// The light the surface of running water adds (linear, the map's view).
fn running_light(s: Surface) -> vec3f { return surface_seen(s.g, MAP_VIEW, s.hidden) + running_glint(s.g); }
