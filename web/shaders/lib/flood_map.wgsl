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
// deep. It has what a flood has and a pond lacks, all of it fixed in the world and drawn out along the current
// (`FLOOD_DRIFT`, a unit vector, east and south): wind slicks (glassy, dark patches of water, mirror-like, clearer, beside
// rougher, paler water), plumes of silt (murkier and clearer streaks that eddies bend), long lines where the current
// converges that gather foam and rafts of sticks, soft clouds in the sky it mirrors, and a margin of lace foam, wrack
// and wet mud where it thins to its shore. Its small ripples vary in size and way.
const FLOOD_RIPPLE = 0.9; const FLOOD_GLOSS = 1.0;
// The slopes of the swells (two sizes), of the style's ripples (a share of theirs), of the standing waves over a shoal and
// their depth from crest to crest, m, and the pixel sizes, m, over which the ripples fade out (a flood's surface is
// smooth from far); how steep the faces drawn for their light are (a multiple), and how much of the water's
// colour their light and shade move.
const SWELL_SLOPE = vec2f(0.009, 0.007); const FLOOD_WAVELET = 0.8; const SHOAL_SLOPE = 0.02; const WAVELETS_E = vec2f(0.1, 0.7); const SHOAL_WAVE_M = 0.3;
const FLOOD_SHADE = 0.8; const FLOOD_FACES = 0.12;
const FLOOD_WOOD_RGB = vec3f(0.13, 0.1, 0.065); const FLOOD_DRIFT = vec2f(0.6, 0.8);
// The size, m, of the slicks (two scales), of the plumes (along the current and across it, two scales), of the lines
// that gather foam and sticks (along and across), and of the clouds in the sky it mirrors.
const PLUME_PX = 14.0; const CLOUD_M = 900.0;
const SLICK_SIZE_M = vec2f(260.0, 90.0); const PLUME_SIZE_M = vec4f(140.0, 22.0, 45.0, 7.0); const LINE_SIZE_M = vec2f(170.0, 26.0);
fn flood_over_water(water: vec3f, bed: vec3f, p: Spot) -> vec3f {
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
  // Clouds in the sky it mirrors: soft shapes, brighter than the open sky, over a faint large-scale brightness.
  let cloud = ease(-0.2, 0.7, 0.7 * noise(p.at / CLOUD_M, NOISE_K + 66).x + 0.4 * noise(p.at / (0.31 * CLOUD_M) + 3.1, NOISE_K + 78).x);
  let sky = 0.5 + 0.35 * (0.5 + 0.5 * noise(p.at / 520.0, NOISE_K + 79).x) + 0.9 * cloud;
  // The surface's slope (east, south), calm in a slick: swells tens of metres long, the photographed small waves turned
  // this way and that (their size and way vary), and the style's ripples, octave by octave down to 3 cm; over a shoal
  // (shallow water, where the water runs over what lies under it) standing waves in bands that follow the bed's depth.
  let surf = waves_read(p.e, vec2f(0.0), wave_patch(p.e));
  let turn = 0.9 * noise(p.at / 17.0, NOISE_K + 67).x;
  let spin = mat2x2f(cos(turn), sin(turn), -sin(turn), cos(turn));
  let size = 0.6 + 0.8 * (0.5 + 0.5 * noise(p.at / 11.0, NOISE_K + 68).x);
  let calm = mix(1.2, 0.18, slick);
  let swells = SWELL_SLOPE.x * noise(f / 46.0, NOISE_K + 90).yz + SWELL_SLOPE.y * noise(f / 17.0 + 5.0, NOISE_K + 91).yz;
  let small = (1.0 - ease(WAVELETS_E.x, WAVELETS_E.y, p.e)) * (sqrt(0.5 * SEA_MSS * FLOOD_RIPPLE) * size * (spin * surf.xy) + FLOOD_WAVELET * ripples(p.e));
  let shoal = ease(0.04, 0.2, p.depth) * (1.0 - ease(0.15, 1.4, p.depth)) * (1.0 - ease(0.3, 1.5, p.e));
  let bands = sin(2.0 * PI * (p.depth / SHOAL_WAVE_M + 0.8 * noise(p.at / 6.0, NOISE_K + 96).x));
  let slope = calm * (swells * (1.0 - 0.7 * ease(1.0, 8.0, p.e)) + small) + SHOAL_SLOPE * shoal * bands * FLOOD_DRIFT;
  let hidden = SEA_MSS * FLOOD_RIPPLE * calm * (1.0 - waves_shown(p.e));
  let mirror = FLOOD_GLOSS * mix(1.0, 2.4, slick) * sky * surface_seen(slope, MAP_VIEW, hidden);
  // The light on the waves' faces: the sun lights the slopes that face it and leaves the others in shade.
  let facing = clamp(dot(normalize(vec3f(-FLOOD_SHADE * slope, 1.0)), LIGHT) / LIGHT.z, 0.0, 2.0);
  // Swirls of silt, bent by the eddies (slow noise that swirls the place first), a few metres across and a few
  // decimetres: lighter and darker brown.
  let warp = 9.0 * vec2f(noise(f / 30.0, NOISE_K + 92).x, noise(f / 30.0 + 4.1, NOISE_K + 93).x);
  let swirl = 0.6 * noise((f + warp) / 7.0, NOISE_K + 94).x * shows_at(2.0, p.e) + 0.4 * noise((f + 0.4 * warp) / 1.9, NOISE_K + 95).x * shows_at(0.6, p.e);
  // What the light does in the silt: it reaches the bed and comes back through `turbid` times the silt (murkier in a
  // plume, clearer in a slick), so the bed fades into the water's colour, which is lighter over a shallow bed (the
  // silt scatters the sky's light up from a thin layer only) and darker, browner and bluer in a deep body.
  // Fine streaks of silt along the current, a few metres long and a few decimetres across.
  let streak = noise(vec2f(along / 6.0, side / 0.9), NOISE_K + 83).x * shows_at(0.5, p.e);
  let turbid = clamp(1.0 + 0.45 * plume - 0.3 * slick, 0.45, 1.8);
  let sight = exp(-2.0 * FLOOD_K * turbid * p.depth);
  let body = mix(FLOOD_BODY, FLOOD_BODY_DEEP, ease(FLOOD_DEEP_M.x, FLOOD_DEEP_M.y, p.depth * turbid))
    * mix(vec3f(0.94, 0.98, 1.04), vec3f(1.1, 1.0, 0.84), 0.5 + 0.5 * plume) * (0.75 + 0.35 * sky) * (1.0 - 0.15 * slick)
    * (1.0 + 0.3 * plume + 0.14 * streak + 0.2 * swirl) * (1.0 - FLOOD_FACES + FLOOD_FACES * facing);
  let seen = mix(bed, BEACH_SAND * BED_TONE, 0.12);
  var rgb = seen * sight * (1.0 - FLOOD_FACES + FLOOD_FACES * facing) + body * (1.0 - sight) + mirror * ease(0.0, 0.06, p.depth);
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
  // (Over its last centimetres the water is the lake's film over the ground: `water`.)
  return mix(water, flood_lines(rgb, p.at, p.depth, p.e, 0.1, max(foam, raft), flood_rise(p.slope / earth.look.x, p.e)), ease(0.0, FILM_M, p.depth));
}
