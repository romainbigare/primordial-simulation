// Resident ground samples and the same photographs used by the ground renderer.
@group(0) @binding(18) var rock_field: texture_2d<f32>;
@group(0) @binding(14) var<uniform> surface_info: vec4f;
@group(0) @binding(20) var detail_tex: texture_2d_array<f32>;
@group(0) @binding(21) var detail_sampler: sampler;

// Resident samples are filtered within each of the stacked planes.
fn surface_sample(q: vec2f, plane: f32) -> vec4f {
  let dims = vec2f(textureDimensions(rock_field));
  let plane_size = vec2f(dims.x, dims.y * 0.25);
  let p = clamp(q / surface_info.zw * plane_size, vec2f(0.5), plane_size - 0.5);
  return textureSampleLevel(rock_field, plate_colour_sampler, (p + vec2f(0.0, plane * plane_size.y)) / dims, 0.0);
}

// A camera-centred view can span several plate levels. Recover only the frequencies
// between the source texel and display pixel, sampling the same material in world space.
// Limit contrast at the darkest texels of the coarser mip.
const SURFACE_CONTRAST = vec2f(0.55, 1.65);
fn surface_photo(v: PlateCell, layer: i32, size: f32, coarse: f32) -> vec3f {
  if (surface_info.x >= size) { return vec3f(1.0); }
  let repeats = v.squares * season.info.w / size;
  let uv = fract(v.place.xy * repeats) + v.local * repeats;
  let density = f32(textureDimensions(detail_tex).x) / size;
  let lod = log2(max(vec2f(surface_info.x, coarse) * density, vec2f(1.0)));
  let photo = textureSampleLevel(detail_tex, detail_sampler, uv, layer, lod.x).rgb;
  let base = textureSampleLevel(detail_tex, detail_sampler, uv, layer, lod.y).rgb;
  return clamp(photo / max(base, vec3f(0.01)), vec3f(SURFACE_CONTRAST.x), vec3f(SURFACE_CONTRAST.y));
}

// Metres of loose material concealing bedrock, and the grain and colour ranges over
// which sand and the low sward replace loam. The plateau of each skips other reads.
const SURFACE_BED_DEPTH = 0.1;
const SURFACE_SAND_RANGE = vec2f(0.4, 0.8);
const SURFACE_GRASS_RANGE = vec2f(0.0, 0.12);
// A broad variation of light over one terrain sample, damped by the ground's horizon.
// Use the existing filtered noise period without restarting it at a plate edge.
const SURFACE_RELIEF_GAIN = 0.16;
fn surface_ground(v: PlateCell, c: vec4f, z: vec4f, missing: f32, coarse: f32) -> vec3f {
  let q = (v.place.xy + v.local) * v.squares;
  let sample_m = season.info.w * surface_info.z / f32(textureDimensions(rock_field).x);
  let ground = surface_sample(q, 3.0);
  // season_at writes two zero bytes where the ground is under liquid. The alpha
  // of the colour holds the share hidden by crowns. Snow is laid after this pass.
  let land = smoothstep(surface_info.y, surface_info.y + 1.0, ground.y) * smoothstep(0.0, 0.1, max(z.x, z.y)) * (1.0 - c.a);
  if (land <= 0.0) { return c.rgb; }
  let loose = surface_sample(q, 0.0).x;
  let grain = surface_sample(q, 2.0).x;
  let bed = 1.0 - smoothstep(0.0, SURFACE_BED_DEPTH, loose);
  let sand = smoothstep(SURFACE_SAND_RANGE.x, SURFACE_SAND_RANGE.y, grain);
  let grass = smoothstep(SURFACE_GRASS_RANGE.x, SURFACE_GRASS_RANGE.y, c.g - max(c.r, c.b)) * (1.0 - bed);
  let soil = (1.0 - grass) * (1.0 - bed);
  var change = vec3f(0.0);
  if (soil > 0.0 && sand < 1.0) { change += soil * (1.0 - sand) * surface_photo(v, LOAM_TEX, DETAIL_M[LOAM_TEX], coarse); }
  if (soil > 0.0 && sand > 0.0) { change += soil * sand * surface_photo(v, DRY_SAND_TEX, DETAIL_M[DRY_SAND_TEX], coarse); }
  if (bed > 0.0) { change += (1.0 - grass) * bed * surface_photo(v, ROCK_TEX, DETAIL_M[ROCK_TEX], coarse); }
  if (grass > 0.0) { change += grass * surface_photo(v, CARPETS_FROM + GRASS_CARPET, CARPET_M[GRASS_CARPET], coarse); }
  let noise_uv = q * (season.info.w / (sample_m * f32(NOISE_SIDE)));
  let relief = textureSampleLevel(fall_noise, fall_sampler, noise_uv, 0.0).r - 0.5;
  let shown = 1.0 - smoothstep(0.125, 0.5, surface_info.x / sample_m);
  let light = 1.0 + SURFACE_RELIEF_GAIN * (relief - clamp(ground.x, 0.0, 1.0)) * shown;
  return mix(c.rgb, c.rgb * change * light, smoothstep(0.0, 1.0, missing) * land);
}
