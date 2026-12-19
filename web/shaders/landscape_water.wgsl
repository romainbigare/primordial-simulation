// uses: draw.wgsl land.wgsl between.wgsl land_fields.wgsl season.wgsl resident.wgsl resident_water.wgsl style.wgsl water.wgsl motion.wgsl running.wgsl sprites.wgsl snag_sprites.wgsl heights.wgsl tex.wgsl detail_names.wgsl

// The cached bed supplies the transmitted colour. This pass only evaluates
// optics and motion when the surface changes.
@group(0) @binding(3) var river_bed: texture_2d<f32>;

// The roughness of the riffles follows the bed over patches this many metres across.
const RIFFLE_PATCH_M = 2.5;
const RIFFLE_STREAM = 298;
const RIVER_EDGE_M = 0.5;

fn resident_river(at: vec2f, e: f32, w: ResidentWater, bed: vec3f, t: f32, organic: f32, calm: f32) -> vec3f {
  // The current's length encodes the local depth relative to the middle of the channel.
  let rel = clamp((length(w.flow) - 0.25) / 0.75, 0.0, 1.0);
  let rough = clamp(0.5 + 0.5 * noise_far(at, RIFFLE_PATCH_M, RIFFLE_STREAM).x * shows_at(RIFFLE_PATCH_M, e), 0.0, 1.0);
  let edge = 1.0 - smoothstep(0.0, max(e, RIVER_EDGE_M), abs(w.bank));
  let white = rough * rough * (1.0 - rel) * calm;
  let surf = running_surface(e, normalize(w.flow), vec3f(rough, white, rel), white, resident_time());
  let o = channel_optics(t, organic, w.load, rel, rough);
  let gravel = BED_SHOWN * wet_gravel(bed) * mix(1.0, surf.caustic, calm * (1.0 - rel));
  let light = painted_through(gravel, river_seen(w.depth, rel, e), surf.g * calm, surf.hidden * calm, o);
  let colour = light + running_glint(surf.g * calm) * (1.0 - surf.foam);
  return mix(colour, FOAM_RGB * surf.tone, max(surf.foam, edge * white * FOAM));
}

fn resident_pool(q: vec2f, e: f32, w: ResidentWater, bed: vec3f, t: f32, organic: f32, calm: f32) -> vec3f {
  let sea = resident_cell(q, SURFACE).w;
  let rim = smoothstep(0.0, max(e, RIVER_EDGE_M), -w.bank);
  let seen = standing_seen(w.depth * mix(1.0, 1.0 / LAKE_SCALE, sea), rim);
  let hidden = standing_mss(sea, 0.0) * calm * (1.0 - waves_shown(e));
  let surface = Standing(calm, calm, sea * rim, hidden, w.depth);
  let wave = standing_waves(surface, wind_in(q, between_share()), q * land.map.x, e, resident_time());
  let optics = inland_optics(t, organic, w.load);
  let light = standing_painted(BED_SHOWN * bed, seen, wave.g, wave.hidden, sea, optics, w.load);
  return light + wave.sheen * SKY;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let q = resident_at(v);
  let e = least_e();
  let w = resident_water(q, e);
  if (w.share <= 0.0) { return vec4f(0.0); }
  let bed = unsrgb(unpainted(textureLoad(river_bed, screen_pixel, 0).rgb));
  let t = resident_cell(q, GROUND).y;
  let organic = resident_cell(q, VIEW).y;
  let ice = resident_ice(q, false);
  var water = vec3f(0.0);
  if (length(w.flow) > 0.1) {
    water = resident_river(q * land.map.x, e, w, bed, t, organic, 1.0 - ice);
  } else {
    water = resident_pool(q, e, w, bed, t, organic, 1.0 - ice);
  }
  return vec4f(painted(srgb(mix(water, SNOW, ice))) * w.share, w.share);
}
