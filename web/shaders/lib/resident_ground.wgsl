// Select ground materials in world space. The same hexagonal photo footprints,
// mip selection and exposure as the painted map keep detail fixed during a pinch.
const BANK_SAND_M = 8.0;
const DAMP_BANK_M = 3.0;
const FRESH_DEPOSIT_M = 0.2;
const BED_COVER_M = 0.1;
const ROCK_COVER_STREAM = 294;
const SOIL_PATCH_STREAM = 295;
const FLOOR_RELIEF_STREAM = 296;

fn floor_image(sand: f32, clay: f32, wet: f32, organic: f32, deposit: f32, bank: f32, n: f32) -> i32 {
  if (bank < 0.0) { return select(ROUND_PEBBLE_TEX, WET_GRAVEL_TEX, n > 0.0); }
  if (bank < BANK_SAND_M * (0.7 + n * 0.3)) {
    if (sand < 0.3 + 0.15 * n) { return select(MUD_TEX, GRAVEL_TEX, wet < 0.6); }
    return select(DRY_SAND_TEX, WET_SAND_TEX, bank < DAMP_BANK_M);
  }
  if (deposit > 0.5 + 0.5 * n) { return select(RIPPLE_SILT_TEX, RIPPLE_FLAT_TEX, sand > 0.5); }
  if (wet > 0.7 + 0.15 * n) { return select(MUD_TEX, DARK_MUD_TEX, organic > 0.5); }
  if (clay > 0.5 + 0.25 * n) { return CLAY_TEX; }
  return select(LOAM_TEX, HUMUS_TEX, organic > 0.6 + 0.3 * n);
}

fn resident_ground(q: vec2f, e: f32) -> vec3f {
  let loose = resident_rock(q, 0);
  let bed = resident_rock(q, 1).rgb;
  let grain = resident_rock(q, 2);
  let laid = resident_rock(q, 3);
  let soil = resident_cell(q, SOIL);
  let liquid = resident_cell(q, LIQUID);
  let surface = resident_cell(q, SURFACE);
  let shift = resident_cell(q, GRAIN_SHIFT).xy;
  let organic = resident_cell(q, VIEW).y;
  let water = resident_water(q, e);
  let metres = pix_origin + pix_local;
  let broad = noise_far(metres, 40.0, ROCK_COVER_STREAM).x * shows_at(40.0, e);
  let n = noise_far(metres, 3.0, SOIL_PATCH_STREAM).x * shows_at(3.0, e);
  let wetness = resident_rock(q, 8).w;
  let water_in_soil = soil_held(liquid.w, soil.x, soil.y, wetness);
  let wet = clamp(water_in_soil / max(soil.x, 0.0001), 0.0, 1.0);
  let shore = 1.0 - smoothstep(0.0, BANK_SAND_M, max(water.bank, 0.0));
  let rock = 1.0 - smoothstep(0.0, BED_COVER_M, loose.x * (1.0 + 0.6 * broad));
  let deposit = smoothstep(0.0, FRESH_DEPOSIT_M, laid.z * (1.0 + broad));
  let grains = clamp(grain.xy + shift, vec2f(0.0), vec2f(1.0));
  let soil_tex = floor_image(grains.x, grains.y, wet, humus(organic), deposit, water.bank, n);
  let tint = bare_tint(1.0, 1.0, vec4f(grains, organic, 0.0));
  let own = surface.rgb * tint;
  let sand = mix(BEACH_SAND, bed, 1.0 - grains.x);
  var colour = mix(own, sand, shore * (1.0 - grains.y));
  colour *= 1.0 - 0.25 * max(wet, shore);
  if (rock < 1.0) { colour *= detail(soil_tex, e); }
  if (rock > 0.0) { colour = mix(colour, bed * detail(ROCK_TEX, e), rock); }
  // The submerged bed receives less direct light at grazing incidence.
  colour *= 1.0 - 0.32 * water.share;
  let slope = resident_slope();
  let fine = noise_far(metres, 1.3, FLOOR_RELIEF_STREAM) * shows_at(1.3, e);
  let normal = slope + fine.yz * (0.012 + 0.04 * rock);
  let unlit = cast_unlit(laid.x, vec2f(0.0, e));
  let light = relief_light(sun_on(normal, 1.0, unlit));
  // Hollow and rill heights are normalized positions, while gradient noise is signed.
  let shade = dry_shade(length(slope), laid.x, vec2f(0.0, e), tone_of(broad), 0.5 + 0.15 * n, 0.5 + 0.25 * fine.x);
  let snow = resident_snow(q, e);
  let lit = painted(srgb(relief_tint(colour, light))) * shade;
  return mix(lit, snow_seen(light * shade), snow);
}
