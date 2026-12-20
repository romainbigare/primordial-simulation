// Larger groups share the landscape anchor, while an outlet uses its actual pass.
// All offsets are metres in the map's east/south frame.
const FAN_REACH_M = 42.0;
const FAN_HEAD_SLOPE = vec2f(0.35, 0.7);
const FAN_DEPTH_M = vec2f(0.4, 3.0);
const FAN_STONE_M = 12.0;
const COVE_REACH_M = 9.0;
const COVE_WOOD_M = 5.5;
const COVE_WOOD_GAIN = 0.8;
const OUTLET_SLAB_GAP_M = 0.22;
const OUTLET_SLAB_SHADOW_M = 0.22;

// The two unequal pieces leave an open fracture; each piece has its own low cast shadow.
fn landscape_slab(out0: vec4f, base: Placed, down: vec2f, tone: vec3f, e: f32, strength: f32) -> vec4f {
  var out = out0;
  let across = vec2f(-down.y, down.x);
  let local = vec2f(dot(base.v, across), dot(base.v, down));
  let light = vec2f(dot(LIGHT.xy, across), dot(LIGHT.xy, down));
  let edge = max(0.5 * e, 1e-4);
  for (var i = 0; i < 2; i++) {
    let centre = select(vec2f(-1.06, -0.1), vec2f(1.12, 0.06), i == 1);
    let half = select(vec2f(0.95, 0.95), vec2f(0.99, 0.75), i == 1);
    let v = local - centre;
    if (any(abs(v) > half * 1.7 + OUTLET_SLAB_SHADOW_M + e)) { continue; }
    let cut = slab_shape(v, half);
    let body = 1.0 - smoothstep(-edge, edge, cut);
    let shifted = slab_shape(v + OUTLET_SLAB_SHADOW_M * light, half);
    let shadow = (1.0 - smoothstep(-edge, edge, shifted)) * (1.0 - body) * STONE_SHADOW * strength;
    let side = select(-1.0, 1.0, i == 1);
    let facet = 1.0 + 0.18 * side + 0.10 * dot(v / half, light);
    let fracture = 1.0 - smoothstep(OUTLET_SLAB_GAP_M, OUTLET_SLAB_GAP_M + 0.2 + edge, abs(local.x));
    let rock = stone_own(tone, base) * facet + fracture * vec3f(0.09, 0.095, 0.10);
    out = mix(out, vec4f(0.0, 0.0, 0.0, 1.0), shadow);
    out = mix(out, vec4f(rock, 1.0), body * strength);
  }
  return out;
}

fn landscape_outlet(p: Spot, tone: vec3f, strength: f32) -> vec4f {
  let anchor = p.at - p.outlet_offset;
  let base = Placed(true, lowbias(vec2i(floor(anchor / GROUP_SIZE_M)), scene_stream(GROUP_OUTLET_STREAM)), 0.0, p.outlet_offset, 1.0);
  let down = p.stone_group.xy / max(length(p.stone_group.xy), 1e-6);
  let across = vec2f(-down.y, down.x);
  let side = select(-1.0, 1.0, (base.x & 1u) != 0u);
  var out = landscape_slab(vec4f(0.0), base, down, tone, p.e, strength);
  if (models_ready()) {
    out = group_member(out, base, down * 1.55 + across * side * 1.45, 0.62, 1u, p.e, strength, tone);
    out = group_member(out, base, down * 2.8 - across * side * 0.8, 0.43, 2u, p.e, strength, tone);
    out = group_member(out, base, down * 4.0 + across * side * 0.45, 0.32, 3u, p.e, strength, tone);
  }
  return out;
}

// A fan begins at a real steep, dry foot. The family varies the offsets, with the largest
// block below the head and smaller members spread sideways and farther downhill.
fn landscape_fan(p: Spot, a: LandscapeAnchor, tone: vec3f, strength: f32) -> vec4f {
  if (a.family != LANDSCAPE_CLIFF || dot(a.offset, a.offset) > FAN_REACH_M * FAN_REACH_M || speck_unseen(FAN_STONE_M)) { return vec4f(0.0); }
  let anchor = p.at - a.offset;
  if (any(anchor < vec2f(0.0)) || any(anchor >= land.map.x * land.map.yz)) { return vec4f(0.0); }
  let source = ground_at(anchor, false);
  let steep = ease(FAN_HEAD_SLOPE.x, FAN_HEAD_SLOPE.y, length(source.slope));
  if (steep <= 0.0 || standing(source) > 0.0) { return vec4f(0.0); }
  let down = -source.slope / max(length(source.slope), 1e-6);
  let across = vec2f(-down.y, down.x);
  let key = lowbias(a.id, scene_stream(GROUP_CLIFF_STREAM));
  let side = select(-1.0, 1.0, (key & 1u) != 0u);
  let size = mix(0.85, 1.15, f32((key >> 1u) & 255u) / 255.0);
  let base = Placed(true, key, 0.0, a.offset, 1.0);
  let held = strength * steep * a.strength * (1.0 - ease(FAN_DEPTH_M.x, FAN_DEPTH_M.y, p.loose)) * (1.0 - p.sand);
  if (held <= 0.0 || !models_ready()) { return vec4f(0.0); }
  var out = vec4f(0.0);
  out = group_member(out, base, down * 6.0 - across * side * 1.2, 1.9 * size, 11u, p.e, held, tone);
  out = group_member(out, base, down * 12.0 + across * side * 4.5, 2.5 * size, 12u, p.e, held, tone);
  out = group_member(out, base, down * 18.0 - across * side * 6.0, 1.4 * size, 13u, p.e, held, tone);
  out = group_member(out, base, down * 23.0 + across * side * 2.0, 3.6 * size, 14u, p.e, held, tone);
  out = group_member(out, base, down * 31.0 - across * side * 9.0, 1.7 * size, 15u, p.e, held, tone);
  return out;
}

// Search along the local fall line for the sea's high-wash elevation. The probes are
// fixed relative to the shared anchor, so a log cannot move with the pixel or the camera.
const COVE_SEARCH_STEP_M = 24.0;
fn cove_foot(anchor: vec2f, a: LandscapeAnchor) -> vec3f {
  let extent = land.map.x * land.map.yz;
  if (any(anchor < vec2f(0.0)) || any(anchor >= extent)) { return vec3f(0.0); }
  let start = ground_at(anchor, false);
  let fall = -start.slope / max(length(start.slope), 1e-6);
  if (dot(fall, fall) < 0.5) { return vec3f(0.0); }
  let reach = run_up(waves_of(1.0, start.water.z), length(start.slope));
  let wash_line = earth.view.z + SHELL_WRACK_UP.x * reach;
  var previous = vec2f(0.0);
  var previous_h = 0.0;
  var have_previous = false;
  for (var i = -2; i <= 2; i++) {
    let at = anchor + fall * (f32(i) * COVE_SEARCH_STEP_M);
    if (any(at < vec2f(0.0)) || any(at >= extent)) { have_previous = false; continue; }
    let h = ground_at(at, false).h;
    if (have_previous && (previous_h - wash_line) * (h - wash_line) <= 0.0 && abs(h - previous_h) > 1e-4) {
      let foot = mix(previous, at, clamp((wash_line - previous_h) / (h - previous_h), 0.0, 1.0));
      if (distance(foot, anchor) <= a.radius) { return vec3f(foot, 1.0); }
    }
    previous = at;
    previous_h = h;
    have_previous = true;
  }
  return vec3f(0.0);
}

// A rare piece of stranded wood follows a real high-wash line on a sheltered sandy shore.
fn landscape_cove(g: vec3f, p: Spot, a: LandscapeAnchor, bare: f32, wrack: f32) -> vec3f {
  if (a.family != LANDSCAPE_COVE || a.strength <= 0.0 || wrack <= 0.0 || !models_ready()) { return g; }
  let key = lowbias(a.id, scene_stream(440));
  if ((key & 1u) != 0u) { return g; }
  let shelter = 1.0 - ease(0.25, 0.75, p.coast_exposure);
  let held = a.strength * wrack * bare * shelter * p.landscape_clear * (1.0 - p.rock) * (1.0 - p.swash.x);
  if (held <= 0.0) { return g; }
  let anchor = p.at - a.offset;
  let found = cove_foot(anchor, a);
  if (found.z <= 0.0) { return g; }
  let relative = p.at - found.xy;
  if (dot(relative, relative) > COVE_REACH_M * COVE_REACH_M) { return g; }
  let site = ground_at(found.xy, false);
  if (standing(site) > 0.0 || site.h < earth.view.z) { return g; }
  let tangent = vec2f(-site.slope.y, site.slope.x) / max(length(site.slope), 1e-6);
  if (dot(tangent, tangent) < 0.5) { return g; }
  let normal = vec2f(-tangent.y, tangent.x);
  let uv = vec2f(dot(relative, tangent), dot(relative, normal));
  let sprite = sort_sprite(SHELL_WOOD_SORT, key >> 8u);
  return lay(g, p, SHELL_WOOD_SORT, sprite, uv / COVE_REACH_M, COVE_WOOD_M / COVE_REACH_M, COVE_REACH_M, 0.0, COVE_WOOD_GAIN * held);
}

// Called once after ordinary ground things. Channel and standing-water masks apply to
// both each silhouette and its shadow; live plants are laid over the groups afterward.
fn landscape_group(g: vec3f, p: Spot, a: LandscapeAnchor, bare: f32, wrack: f32) -> vec4f {
  if (p.depth > 0.0 || p.trail > 0.0 || p.landscape_clear <= 0.0) { return vec4f(g, 0.0); }
  let strength = p.landscape_clear * bare;
  let bed = select(p.ground, p.bed, dot(p.bed, p.bed) > 1e-6);
  let tone = sooted(min(bed * SCREE_LIFT, vec3f(1.0)), p);
  var stones = vec4f(0.0);
  if (p.stone_group.w > 0.0) {
    stones = landscape_outlet(p, tone, strength * p.stone_group.w);
  } else if (a.family == LANDSCAPE_CLIFF) {
    stones = landscape_fan(p, a, tone, strength);
  }
  let with_stones = mix(g, stones.rgb / max(stones.a, 1e-4), stones.a);
  return vec4f(landscape_cove(with_stones, p, a, bare, wrack), stones.a);
}
