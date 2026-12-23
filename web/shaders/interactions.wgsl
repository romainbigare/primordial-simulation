// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl
// Observed animal foot interactions, drawn over the ground and under the animals. One quad per event.
struct Interaction { place: vec4f, form: vec4f, time: vec4f }
struct Interactions { events: array<Interaction, 128> }
@group(0) @binding(1) var<uniform> interactions: Interactions;
// The current season is the same texture and data used by the plate compose.
@group(0) @binding(14) var<uniform> interaction_season: SeasonShown;
@group(0) @binding(7) var season_tex: texture_2d_array<f32>;
@group(0) @binding(3) var plate_colour_sampler: sampler;
fn interaction_season_at(q: vec2f, layer: i32) -> vec4f {
  let size = interaction_season.info.yz;
  var at = q;
  if (interaction_season.globe.x > 0.0) { at.x -= floor(at.x / size.x) * size.x; }
  return textureSampleLevel(season_tex, plate_colour_sampler, (at + 1.0) / (size + 2.0), layer, 0.0);
}
// Use an inner portion of each actual channel so ragged banks cannot receive water effects.
fn interaction_thread(g: Tiled, at: vec2f) -> f32 {
  if (g.channel.x < 0) { return 0.0; }
  let q = discharge_at(g, at);
  if (q <= 0.0) { return 0.0; }
  let ch = channel_at(g, q);
  let inner = max(ch.water - min(RAG_SHARE * ch.water, RAG_MOST_M), 0.0);
  return select(0.0, 1.0, inner > 0.0 && abs(g.sd - ch.middle) <= inner);
}
// True standing water or either resident channel; unread tiles never invent water.
fn interaction_water(at: vec2f) -> f32 {
  if (page_at(at).x < 0.0) { return 0.0; }
  let g = ground_at(at, false);
  // The same flood surface law is used on the live ground. Keep a small inner margin at its ragged edge.
  pix_origin = floor(at / 1024.0) * 1024.0;
  pix_local = at - pix_origin;
  let sheet = flood_over(at, g.h, length(g.slope), view_mpp());
  var water = max(max(step(0.001, standing(g)), step(0.1, sheet)), interaction_thread(g, at));
  if (g.second.z != 0.0) { water = max(water, interaction_thread(second_ground(g), at)); }
  return water;
}

struct InteractionVertex {
  @builtin(position) pos: vec4f,
  @location(0) local: vec2f,
  @location(1) px: vec2f,
  @location(2) @interpolate(flat) form: vec4f,
  @location(3) @interpolate(flat) time: vec4f,
  @location(4) @interpolate(flat) material: vec4f,
}

@vertex fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) index: u32) -> InteractionVertex {
  let event = interactions.events[index];
  let kind = i32(event.form.w + 0.5);
  let age = max(event.time.x, 0.0);
  let size = clamp(event.form.z, 0.1, 12.0);
  // The quad includes the expanding outer ring, with enough room for antialiasing.
  let water = kind >= 1 && kind <= 3;
  let radius = select(max(0.35, size * 0.55 + age * 0.12), max(0.45, size * 0.35 + age * 0.55), water);
  let corner = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
  let foot = to_screen(event.place.xy, event.place.zw);
  let pixel = foot + corner * radius * live_view.scale.x;
  var out: InteractionVertex;
  out.pos = vec4f(2.0 * pixel.x / draw.size.x - 1.0, (1.0 - 2.0 * pixel.y / draw.size.y) * draw.flip, 0.0, 1.0);
  out.local = corner * radius;
  out.px = pixel;
  out.form = event.form;
  out.time = event.time;
  let world = event.place.xy * live_view.scale.z + event.place.zw;
  let q = world / live_view.scale.z;
  let known = interaction_season.info.x > 0.0 && page_at(world).x >= 0.0;
  var material = vec4f(0.0, 0.0, 0.0, -1.0);
  if (known) {
    let snow = snow_share(interaction_season_at(q, 0).x);
    let dry = interaction_season_at(q, 2).w;
    let litter = interaction_season_at(q, 4).w;
    let loose = samples_at(world, LOOSE_PLANE).x;
    material = vec4f(snow, dry, litter, loose);
  }
  out.material = material;
  return out;
}

// A soft small piece, antialiased in world metres.
fn interaction_piece(p: vec2f, centre: vec2f, radii: vec2f, aa: f32) -> f32 {
  let d = length((p - centre) / max(radii, vec2f(0.01)));
  return 1.0 - smoothstep(0.65, 1.0 + aa / max(min(radii.x, radii.y), 0.01), d);
}

@fragment fn fs(v: InteractionVertex) -> @location(0) vec4f {
  var kind = i32(v.form.w + 0.5);
  // Ground effects come only from actual current season and the resident loose surface.
  if (kind == 4 || kind == 8) {
    let bare = kind == 8;
    if (v.material.w < 0.0) { return vec4f(0.0); }
    if (v.material.x >= 0.8) { kind = 7; }
    else if (v.material.z >= 0.35) { kind = 6; }
    else if (v.material.y >= 0.7 && v.material.w > 0.1) { kind = 5; }
    else if (bare) { return vec4f(0.0); }
  }
  let age = max(v.time.x, 0.0);
  let strength = clamp(v.time.y, 0.0, 1.0);
  let size = clamp(v.form.z, 0.1, 12.0);
  let aa = max(view_mpp(), 0.01);
  let direction = select(vec2f(1.0, 0.0), v.form.xy / max(length(v.form.xy), 1e-5), length(v.form.xy) > 1e-5);
  let side = vec2f(-direction.y, direction.x);
  let p = vec2f(dot(v.local, direction), dot(v.local, side));
  let variation = fract(v.time.z * 0.61803399);
  var shape = 0.0;
  var colour = vec3f(0.8);
  var alpha = 0.0;
  if (kind >= 1 && kind <= 3) {
    // A widening, low-contrast elliptical ring. A moving foot adds a short wake behind it.
    let r = length(vec2f(p.x, p.y * 1.35));
    let ring = max(0.12, size * 0.16) + age * 0.45;
    shape = 1.0 - smoothstep(0.04 + aa, 0.10 + 2.0 * aa, abs(r - ring));
    if (kind == 2) {
      // The crossing foot throws three individually travelling droplets and a broken rim.
      let angle = atan2(p.y, p.x);
      let broken = smoothstep(-0.25, 0.5, sin(5.0 * angle + 6.2831853 * variation));
      shape *= mix(0.45, 1.0, broken);
      let flight = min(age, 1.2);
      let spread = max(0.08, size * 0.12);
      var drops = 0.0;
      for (var i = 0; i < 3; i++) {
        let a = 6.2831853 * (variation + f32(i) / 3.0);
        let centre = vec2f(cos(a), sin(a)) * (spread + flight * (0.25 + 0.10 * f32(i)));
        drops = max(drops, interaction_piece(p, centre, vec2f(0.05 + 0.02 * f32(i)), aa));
      }
      shape = max(shape, drops * (1.0 - smoothstep(0.3, 1.3, age)));
    }
    if (kind != 1) {
      let wake = length(vec2f((p.x + size * 0.24) / max(size * 0.48, 0.25), p.y / max(size * 0.16, 0.1)));
      shape = max(shape, 0.45 * (1.0 - smoothstep(0.5, 1.0, wake)) * (1.0 - smoothstep(0.2, 1.4, age)));
    }
    colour = vec3f(0.76, 0.87, 0.91);
    alpha = 0.28 * shape * (1.0 - smoothstep(0.3, 3.5, age));
  } else if (kind == 4) {
    let reach = max(size * 0.45, 0.2);
    let sweep = length(vec2f((p.x + age * 0.08) / reach, p.y / max(0.16 * reach, aa)));
    shape = (1.0 - smoothstep(0.35, 1.0, sweep)) * (0.7 + 0.3 * cos(7.0 * p.x / reach + variation));
    colour = vec3f(0.47, 0.58, 0.27);
    alpha = 0.22 * shape * (1.0 - smoothstep(0.2, 2.0, age));
  } else if (kind == 6) {
    // Individual leaves turn edge-on as they lift and settle around the actual foot.
    for (var i = 0; i < 3; i++) {
      let a = 6.2831853 * (variation + f32(i) / 3.0);
      let flight = min(age, 1.5);
      let centre = vec2f(cos(a), sin(a)) * (0.05 + flight * (0.12 + 0.06 * f32(i)));
      let flip = 0.25 + 0.75 * abs(cos(age * 7.0 + a));
      let r = vec2f(max(0.035, size * 0.025), max(0.02, size * 0.014) * flip);
      shape = max(shape, interaction_piece(p, centre, r, aa));
    }
    colour = vec3f(0.54, 0.45, 0.23);
    alpha = 0.30 * shape * (1.0 - smoothstep(0.4, 2.5, age));
  } else if (kind == 5) {
    let centre = vec2f(-age * 0.15, -age * 0.08);
    let r = length((p - centre) / max(0.2 + age * 0.28 + size * 0.08, 0.1));
    shape = 1.0 - smoothstep(0.3, 1.0, r);
    colour = vec3f(0.62, 0.53, 0.40);
    alpha = 0.18 * shape * (1.0 - smoothstep(0.5, 3.0, age));
  } else if (kind == 7) {
    let r = length(vec2f(p.x / max(size * 0.16, 0.08), p.y / max(size * 0.10, 0.06)));
    shape = 1.0 - smoothstep(0.7, 1.0 + aa / max(size * 0.1, 0.06), r);
    colour = vec3f(0.54, 0.64, 0.69);
    alpha = 0.25 * shape * (1.0 - smoothstep(3.0, 5.0, age));
  }
  let world = view_world() + v.px * view_mpp();
  let water = interaction_water(world);
  alpha *= select(1.0 - water, water, kind >= 1 && kind <= 3);
  // The slow picture's trees stand in front of a ground-level effect where they cover its foot.
  let hidden = trees_hide(trees_at(v.px), -v.local.y);
  alpha *= strength * (1.0 - hidden);
  return vec4f(colour * alpha, alpha);
}
