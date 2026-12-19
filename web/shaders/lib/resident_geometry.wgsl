// Water geometry is evaluated in the sample grid, in the same world coordinates as the ground.
struct ResidentWater {
  share: f32,
  bank: f32,
  depth: f32,
  flow: vec2f,
  load: f32,
}

var<private> terrain_slope: vec2f;
// The half-width at which the banks occupy a whole pixel is half its footprint.
const BANK_BLEND_M = 12.0;
const BANK_DETAIL_M = 0.8;
const BEND_SCALE_M = 9.0;
const MAX_KNOTS = 8;

// A quadratic spline gives continuous normals across the sample boundaries.
// Read height and its gradient together, including the live edit displacement.
fn resident_surface(sample: vec2f, metres: f32) -> vec2f {
  let bs = b_spline(sample - 0.5);
  var height = 0.0;
  var gradient = vec2f(0.0);
  var plume = 0.0;
  for (var i = 0; i < B_TAPS; i++) {
    let pos = resident_index(b_texel(bs, i));
    let flow = textureLoad(flows, pos, 0);
    var suspended = flow.w;
    if (land.between.y < 1.0) {
      let prior = textureLoad(flows, pos + vec2i(0, i32(land.samples.y)), 0);
      suspended = mix(prior.w, suspended, land.between.y);
    }
    plume += suspended * b_weight(bs, i);
    let h = textureLoad(rock_field, pos, 3, 0).y + textureLoad(rock_field, pos, 8, 0).z + land.sun.z * flow.z;
    height += h * b_weight(bs, i);
    gradient += h * b_weight_slope(bs, i);
  }
  terrain_slope = gradient / metres;
  return vec2f(height, plume);
}

// The closest point on the authoritative channel polyline, stored two knots per plane.
fn resident_curve(p: vec2f, s: vec2i, count: i32) -> vec3f {
  var best = vec3f(1e20, 0.0, 0.0);
  var prev = resident_sample(s, 4).xy;
  for (var k = 1; k < MAX_KNOTS; k++) {
    if (k >= count) { break; }
    // Plane five reserves zw for the pond and knot count.
    let n = select(k, k + 1, k >= 3);
    let pair = resident_sample(s, 4 + n / 2);
    let next = select(pair.xy, pair.zw, n % 2 == 1);
    let d = next - prev;
    let u = clamp(dot(p - prev, d) / max(dot(d, d), 1e-12), 0.0, 1.0);
    let distance = length(p - (prev + u * d));
    if (distance < best.x) { best = vec3f(distance, d); }
    prev = next;
  }
  return best;
}

fn resident_water(q: vec2f, e: f32) -> ResidentWater {
  let scale = land.map.yz / land.samples.xy;
  let sample = q / scale;
  let metres = land.map.x * scale.x;
  let origin = vec2i(floor(sample));
  var bank = 1e20;
  var channel_width = 0.0;
  var middle = 0.0;
  var depth = 0.0;
  var direction = vec2f(0.0);
  var load = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let s = origin + vec2i(x, y);
      let curve_info = resident_sample(s, 5);
      let size = vec2i(land.samples.xy);
      if (s.y < 0 || s.y >= size.y || (land.sun.y <= 0.0 && (s.x < 0 || s.x >= size.x))) { continue; }
      let count = i32(curve_info.w + 0.5);
      if (count < 2) { continue; }

      let pos = resident_index(s);
      let now = textureLoad(flows, pos, 0);
      let before = textureLoad(flows, pos + vec2i(0, i32(land.samples.y)), 0);
      let f = mix(before, now, clamp(land.between.y, 0.0, 1.0));
      let discharge = max(f.x, 0.0);
      if (discharge <= 0.0) { continue; }
      let width = 0.5 * land.channel.x * pow(land.reach.y * discharge, land.channel.y) * land.reach.z;
      let curve = resident_curve(sample - vec2f(s), s, count);
      let edge = curve.x * metres - width;
      if (edge < bank) {
        bank = edge;
        channel_width = 2.0 * width;
        middle = land.channel.z * pow(discharge, land.channel.w);
        depth = middle * max(1.0 - pow(curve.x * metres / max(width, 1e-6), 2.0), 0.0);
        direction = normalize(curve.yz + vec2f(1e-9, 0.0));
        load = f.y;
      }
    }
  }
  // Bars and exposed gravel displace both banks continuously in world metres.
  if (abs(bank) < BANK_BLEND_M) {
    let at = pix_origin + pix_local;
    let bend = 1.2 * noise_far(at, BEND_SCALE_M, 68).x * shows_at(BEND_SCALE_M, e);
    let stones = 0.24 * noise_far(at, BANK_DETAIL_M, 69).x * shows_at(BANK_DETAIL_M, e);
    let offset = (bend + stones) * (1.0 - smoothstep(3.0, BANK_BLEND_M, abs(bank)));
    bank += offset;
    depth = max(0.0, depth - offset * 0.25);
  }
  // A subpixel channel cannot cover more than its own width. Ponds and
  // floods have independent coverage, including beyond the sample scale.
  let channel_share = clamp(0.5 - bank / e, 0.0, min(1.0, channel_width / e));
  var share = channel_share;
  let surface = resident_surface(sample, metres);
  let height = surface.x;
  let slope = max(length(terrain_slope), 0.001);
  // Pond identities belong to samples; their weights join smoothly at sample edges.
  let pond_base = vec2i(floor(sample - 0.5));
  let pond_frac = fract(sample - 0.5);
  var pond_weight = 0.0;
  var pond_level = -1e20;
  for (var y = 0; y < 2; y++) {
    for (var x = 0; x < 2; x++) {
      let id = resident_sample(pond_base + vec2i(x, y), 5).z;
      if (id <= 0.0) { continue; }
      let level = resident_pond(i32(id) - 1).x;
      if (level <= -NO_LIQUID_M) { continue; }
      let w = select(1.0 - pond_frac.x, pond_frac.x, x == 1) * select(1.0 - pond_frac.y, pond_frac.y, y == 1);
      pond_weight += w;
      pond_level = max(pond_level, level);
    }
  }
  if (pond_weight > 0.0) {
    let standing = pond_level - height;
    let reach = (0.5 - pond_weight) * metres;
    bank = min(bank, max(-standing / slope, reach));
    let pond = clamp(0.5 + min(standing / slope, -reach) / min(metres, e), 0.0, 1.0);
    if (pond > share || (pond == 1.0 && standing > depth)) {
      direction = vec2f(0.0);
      load = surface.y;
      share = pond;
      depth = max(0.0, standing);
    }
  }
  // A flood stores depth at samples; blend the surface levels of wet samples.
  let base = vec2i(floor(sample - 0.5));
  let frac = fract(sample - 0.5);
  var level_sum = 0.0;
  var wet_weight = 0.0;
  for (var y = 0; y < 2; y++) {
    for (var x = 0; x < 2; x++) {
      let s = base + vec2i(x, y);
      let pos = resident_index(s);
      let flood = mix(textureLoad(flood_tex, pos + vec2i(0, i32(land.samples.y)), 0), textureLoad(flood_tex, pos, 0), clamp(land.between.y, 0.0, 1.0)).x;
      let weight = select(1.0 - frac.x, frac.x, x == 1) * select(1.0 - frac.y, frac.y, y == 1);
      if (flood > land.soil.w) {
        level_sum += weight * (resident_height((vec2f(s) + 0.5) * scale) + flood);
        wet_weight += weight;
      }
    }
  }
  if (wet_weight > 0.1) {
    let flood_depth = level_sum / wet_weight - height;
    let reach = (0.5 - wet_weight) * metres;
    bank = min(bank, max(-flood_depth / slope, reach));
    let flooded = clamp(0.5 + min(flood_depth / slope, -reach) / min(metres, e), 0.0, 1.0);
    if (flooded > 0.0) {
      if (flooded > share) { direction = vec2f(0.0); }
      share = max(share, flooded);
      depth = max(depth, flood_depth);
      load = max(load, land.reach.w);
    }
  }
  // Leave a gap above zero so the RGBA8 current distinguishes the shallowest
  // running edge from a stationary surface. Direction remains normalized on read.
  let relative = clamp(depth / max(middle, 1e-6), 0.0, 1.0);
  return ResidentWater(share, bank, depth, direction * (0.25 + 0.75 * relative), load);
}
