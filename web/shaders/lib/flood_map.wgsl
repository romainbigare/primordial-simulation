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


// A standing sheet is a shallow, very muddy pond (colour.wgsl: the lake's optics with the flood's load, its small waves
// damped), with what a flood has and a pond lacks, all of it fixed in the world and drawn out along the current
// (`FLOOD_DRIFT`, a unit vector, east and south): wind slicks (glassy, dark patches of water, mirror-like, beside rougher,
// paler water), plumes of silt (paler and darker brown streaks that eddies bend), long lines where the current converges
// that gather foam and rafts of sticks, and the sky's brightness across it. Its small ripples vary in size and way.
// The depth, m, from which the sheet is silt water and not the ground wet: none at `.x`, all from `.y`.
const FLOOD_SHOWS_M = vec2f(0.02, 0.4);
const FLOOD_TINT = vec3f(1.2, 1.04, 0.58); const FLOOD_RIPPLE = 0.9; const FLOOD_GLOSS = 0.9;
const FLOOD_WOOD_RGB = vec3f(0.13, 0.1, 0.065); const FLOOD_DRIFT = vec2f(0.6, 0.8);
// The size, m, of the slicks (two scales), of the plumes (along the current and across it, two scales) and of the lines
// that gather foam and sticks (along and across).
const PLUME_PX = 14.0;
const SLICK_SIZE_M = vec2f(260.0, 90.0); const PLUME_SIZE_M = vec4f(140.0, 22.0, 45.0, 7.0); const LINE_SIZE_M = vec2f(170.0, 26.0);
fn flood_over_water(water: vec3f, p: Spot) -> vec3f {
  let across = vec2f(-FLOOD_DRIFT.y, FLOOD_DRIFT.x);
  // The place in the current's frame, bent by eddies (slow noise that swirls it).
  let eddy = 16.0 * vec2f(noise(p.at / 170.0, NOISE_K + 60).x, noise(p.at / 170.0 + 7.3, NOISE_K + 61).x);
  let f = p.at + eddy;
  let along = dot(f, FLOOD_DRIFT);
  let side = dot(f, across);
  // Wind slicks: soft-edged glassy patches.
  let slick = ease(-0.1, 0.5, 0.7 * noise(p.at / SLICK_SIZE_M.x, NOISE_K + 62).x + 0.5 * noise(p.at / SLICK_SIZE_M.y, NOISE_K + 63).x);
  // Plumes of silt, drawn out along the current.
  // (From far a plume is no narrower than a few pixels, or it would be a speckle: `PLUME_PX`.)
  let sizes = max(PLUME_SIZE_M, PLUME_PX * p.e * vec4f(3.0, 1.0, 1.6, 0.6));
  let plume = 0.65 * noise(vec2f(along / sizes.x, side / sizes.y), NOISE_K + 64).x + 0.35 * noise(vec2f(along / sizes.z, side / sizes.w), NOISE_K + 65).x;
  let silt = (1.0 + 0.32 * plume) * mix(vec3f(0.97, 0.98, 1.0), vec3f(1.06, 1.0, 0.9), 0.5 + 0.5 * plume) * mix(1.0, 0.8, slick);
  // The sky across it: a faint large-scale brightness, stronger in the slicks.
  let sky = 0.55 + 0.9 * (0.5 + 0.5 * noise(p.at / 520.0, NOISE_K + 66).x);
  // Ripples that vary in size (amplitude) and way (a turn of the slope), calm in a slick.
  let surf = waves_read(p.e, vec2f(0.0), wave_patch(p.e));
  let turn = 0.9 * noise(p.at / 17.0, NOISE_K + 67).x;
  let spin = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn));
  let size = 0.6 + 0.8 * (0.5 + 0.5 * noise(p.at / 11.0, NOISE_K + 68).x);
  let calm = mix(1.2, 0.18, slick);
  let ripple = sqrt(0.5 * SEA_MSS * FLOOD_RIPPLE) * size * calm * (spin * surf.xy);
  let mirror = FLOOD_GLOSS * mix(1.0, 2.4, slick) * sky * surface_seen(ripple, MAP_VIEW, SEA_MSS * FLOOD_RIPPLE * calm * (1.0 - waves_shown(p.e)));
  var rgb = water * FLOOD_TINT * silt + mirror;
  // Lines where the current converges, parallel to it, thin (none from far, where they would be a haze): some gather
  // foam, some rafts of sticks in clusters.
  let lines = 1.0 - ease(2.0, 8.0, p.e);
  // They wander and curve with the current (their side bent by slow noise along it), break into segments, vary in width,
  // and merge and split where two noises that cross at a shallow angle meet.
  let bend = 26.0 * noise(vec2f(along / 130.0, 0.37), NOISE_K + 73).x + 9.0 * noise(vec2f(along / 38.0, 0.81), NOISE_K + 74).x;
  let wander = side + bend;
  let swell = 0.6 + 0.8 * (0.5 + 0.5 * noise(vec2f(along / 60.0, side / 30.0), NOISE_K + 75).x);
  let width = swell * (0.016 + 0.35 * p.e / LINE_SIZE_M.y);
  let r1 = noise(vec2f(along / LINE_SIZE_M.x, wander / LINE_SIZE_M.y), NOISE_K + 69).x;
  let r2 = noise(vec2f((along + 0.4 * wander) / (0.7 * LINE_SIZE_M.x), wander / (1.5 * LINE_SIZE_M.y)), NOISE_K + 70).x;
  let l1 = 1.0 - ease(0.4 * width, width, min(abs(r1), abs(r2) + 0.1));
  let l2 = 1.0 - ease(0.4 * width, width, min(abs(r2), abs(r1) + 0.15));
  // Foam is lace: a thin, faint filament that fades in and out along its line and breaks up into ragged flecks.
  let broken = ease(0.15, 0.65, noise(vec2f(along / 22.0, wander / 9.0), NOISE_K + 71).x);
  let lace = ease(-0.15, 0.55, noise(p.at / 0.45, NOISE_K + 76).x + 0.6 * noise(p.at / 0.13, NOISE_K + 77).x);
  let foam = l1 * broken * mix(1.0, lace, shows_at(0.45, p.e)) * lines;
  let sticks = dot(surge_at(p.at, DEBRIS_M, 2, p.e, mat2x2f(1.0, 0.0, 0.0, 1.0)).rgb, vec3f(1.0 / 3.0));
  let cluster = ease(0.0, 0.6, noise(vec2f(along / 18.0, wander / 5.0), NOISE_K + 72).x);
  let raft = l2 * cluster * (0.35 + 0.65 * ease(0.15, 0.25, sticks)) * lines;
  rgb = mix(rgb, FLOOD_FOAM_RGB * (0.55 + 0.2 * sky), 0.3 * foam);
  rgb = mix(rgb, FLOOD_WOOD_RGB * (0.5 + 3.0 * sticks), 0.85 * raft);
  // Where it is shallow the ground shows through, not the silt: the sheet's look comes in over its first decimetres.
  return mix(water, flood_lines(rgb, p.at, p.depth, p.e, 0.1, max(foam, raft)), ease(FLOOD_SHOWS_M.x, FLOOD_SHOWS_M.y, p.depth));
}
