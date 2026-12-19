// Stand width and colour variation scales, in metres.
const GRASS_STAND_M = 30.0;
const GRASS_PATCH_M = 12.0;
const GRASS_KIND_M = 6.0;
const GRASS_DETAIL_M = 1.5;
const GRASS_LIMIT_M = 0.3;
const GRASS_STREAM = 299;

// The first kind and the other kinds form stands of their own colours.
fn resident_species(q: vec2f, e: f32, region: ResidentPatch, whole: vec4f, first: i32, rest: i32) -> vec3f {
  let mean = whole.rgb / max(whole.a, 1e-5);
  if (e >= GRASS_STAND_M) { return mean; }
  let one = resident_cover_at(q, region, first);
  let others = resident_cover_at(q, region, rest);
  let share = clamp(one.a / max(one.a + others.a, 1e-5), 0.0, 1.0);
  let stand = 0.5 + 0.5 * noise_far(q * land.map.x, GRASS_STAND_M, GRASS_STREAM).x;
  let pick = 1.0 - smoothstep(share - 0.12, share + 0.12, stand);
  let colour = mix(others.rgb / max(others.a, 1e-5), one.rgb / max(one.a, 1e-5), pick);
  return mix(mean, colour, smoothstep(0.01, 0.04, others.a) * (1.0 - smoothstep(8.0, 30.0, e)));
}

fn resident_grass_detail(q: vec2f, e: f32) -> vec3f {
  if (e >= GRASS_LIMIT_M) { return vec3f(1.0); }
  let metres = q * land.map.x;
  let kind = i32(clamp(floor((1.0 + noise_far(metres, GRASS_KIND_M, GRASS_STREAM + 1).x) * 1.5), 0.0, 2.0));
  let layers = array<i32, 3>(CARPETS_FROM + TURF_CARPET, CARPETS_FROM + GRASS_CARPET, CARPETS_FROM + TUSSOCK_CARPET);
  let uv = lat_turned(GRASS_DETAIL_M, vec2f(0.0)).f;
  let footprint = e / GRASS_DETAIL_M;
  let fine = textureSampleGrad(detail_tex, detail_sampler, uv, layers[kind], vec2f(footprint, 0.0), vec2f(0.0, footprint)).rgb;
  let blur = textureSampleLevel(detail_tex, detail_sampler, uv, layers[kind], 7.0).rgb;
  return mix(vec3f(1.0), clamp(fine / max(blur, vec3f(0.03)), vec3f(0.35), vec3f(1.8)), 1.0 - smoothstep(0.05, GRASS_LIMIT_M, e));
}

fn resident_vegetation(q: vec2f, e: f32) -> vec4f {
  let water = resident_water(q, e);
  if (water.share >= 1.0) { return vec4f(0.0); }
  let cover_patch = resident_patch(q, e);
  let sward = resident_cover_at(q, cover_patch, SWARD_LAYER);
  let wide = resident_cover_at(q, cover_patch, WIDE_LAYER);
  let leaves = resident_cover_at(q, cover_patch, LEAVES_LAYER);
  let snow = resident_snow(q, e);
  let grass_patch = 0.5 + 0.5 * noise_far(q * land.map.x, GRASS_PATCH_M, GRASS_STREAM + 2).x * shows_at(GRASS_PATCH_M, e);
  let bare = smoothstep(0.0, 0.22, sward.a + 0.25 * (grass_patch - 0.5));
  let dry = 1.0 - water.share;
  let grass_a = clamp(sward.a * bare * dry * (1.0 - snow), 0.0, 1.0);
  let grass = resident_species(q, e, cover_patch, sward, SWARD_FIRST, SWARD_REST) * resident_grass_detail(q, e);
  var alpha = grass_a;
  var rgb = grass * alpha;
  for (var l = 0; l <= STANDS; l++) {
    if (cover_look.sides[l] <= 0.0) { continue; }
    let distant = field_share(wide[l], l, e);
    if (distant <= 0.0) { continue; }
    let plants = resident_cover_at(q, cover_patch, l);
    if (plants.a <= 0.0) { continue; }
    let opacity = clamp(min(plants.a, leaves[l]) * dry * distant, 0.0, 1.0);
    var colour = plants.rgb / plants.a;
    if (l == STANDS) { colour = resident_species(q, e, cover_patch, plants, STANDS_FIRST, STANDS_REST); }
    rgb = colour * (0.8 + 0.4 * grass_patch) * opacity + rgb * (1.0 - opacity);
    alpha = opacity + alpha * (1.0 - opacity);
  }
  return vec4f(srgb(rgb / max(alpha, 1e-5)) * alpha, alpha);
}
