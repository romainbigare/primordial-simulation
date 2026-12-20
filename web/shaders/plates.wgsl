// uses: draw.wgsl water.wgsl style.wgsl ragged.wgsl season.wgsl plate_cells.wgsl surface.wgsl detail_names.wgsl running.wgsl atmosphere.wgsl
// The slow layer's plates (web/src/plate-compose.ts) on the screen, one instanced draw: each pixel is at a level (lib/plate_cells.wgsl `plate_level`: the
// focus field's, read bilinearly, so it is continuous over every cell's border and in time) and shows the plates at the level's floor and ceiling, each the
// nearest resident plate of its cell's chain, mixed by the level's fraction. Plates are read bilinearly inside their content and gutter, so cells meet on exact
// borders at any magnification. The colour is premultiplied by the draw's alpha (lib/draw.wgsl: a world change's fade draws the new composition over the old by it).
//
// The month shown (web/src/season.ts, lib/season.wgsl). A plate is drawn at its version's month, without its snow; it holds, beside its colour, the share of each
// texel the woody crowns cover (the colour's alpha) and where the snow comes on its ground (the plates' snow array). The compose reads both of the two levels, mixes them (colour,
// crowns' share, snow, and the width the snow's edge is eased over), and lays the month shown over the mix once, in the plates' colour space (the colours as the screen shows them): there is
// no light or style to undo per pixel. The season now of the pixel's place (`season_now`: three filtered reads of a texture of a texel a square, which the page writes as the month moves)
// holds, for the square's crowns, what the page worked out in that colour space (web/src/season-mix.ts): how to read a texel's leaf part, and the colour its leaves have
// now. On the ground, the snow lies where the cells' line passes the texel's own. On the crowns, a texel is leaf and bark mixed: its leaf part `m` is how far its colour lies off the bark line
// (`season.bark`), over how far the square's leaves drawn lie off it (0 for bark, so twigs and trunks keep their colour). The leaves' change since the version was drawn, the snow exposed branches hold,
// and the leaves fallen since (the floor, lit as the leaf was, and over it bare twigs where a plant's own sprays show) act on `m` alone, all as the square's kinds together have them. No loop, and no look-up of a texel's kind. What the pixel would work out the same way for every pixel of a cell or for every light
// is worked out once: the edge the snow is eased over (for the cell's corners, `level_edge`), and the colours of snow by their light (the snow ramp, `snow_ramp.wgsl`, one read). A part the square does
// not change is not worked out (no snow, no crowns, no fall).

@group(0) @binding(2) var plate_colour: texture_2d_array<f32>;
@group(0) @binding(12) var motion_a: texture_2d_array<f32>;
@group(0) @binding(15) var motion_b: texture_2d_array<f32>;
// Real seconds, frame interval in seconds and square size in metres.
@group(0) @binding(16) var<uniform> current_time: vec4f;
@group(0) @binding(3) var plate_colour_sampler: sampler;
// The ground's snow of each plate (lib/season.wgsl `snow_texel`), a layer for each slot.
@group(0) @binding(6) var plate_snow: texture_2d_array<f32>;
// Premultiplied plants and their shadows, in the unlit colour slots.
@group(0) @binding(13) var plate_canopy: texture_2d_array<f32>;
// The season now (web/src/season.ts `Season.binds`): a texel a square of the map and one more all round (the squares past its edge as the map holds them: east and
// west round a globe), in three layers. The first: the share of the ground the cells' snow covers, how much of the crowns it buries, the share of the version's leaves its
// kinds keep, how much snow its crowns hold. The second: what a texel's distance off the bark line is multiplied by to read its leaf part, and the colour its leaves have taken on since the version.
// The third: what a texel's luminance is multiplied by to read its light, and the colour its leaves have now. The colours are those of the plates (web/src/season-mix.ts).
@group(0) @binding(7) var season_tex: texture_2d_array<f32>;
// The season's bindings (lib/season.wgsl `SeasonShown`).
@group(0) @binding(8) var<uniform> season: SeasonShown;
// The snow ramp (snow_ramp.wgsl, lib/season.wgsl): the colour of snow by its light, looked up where it was worked out for each pixel.
@group(0) @binding(9) var snow_ramp: texture_2d<f32>;
// Repeating noise tile for leaf loss, relief, clouds and mist (fall_noise.wgsl).
@group(0) @binding(10) var fall_noise: texture_2d<f32>;
@group(0) @binding(11) var fall_sampler: sampler;

// The width the snow's edge is eased over on the plate of chain entry `i` of the cell: over the patches its texels do not show (ragged.wgsl `meet_spread`, `SNOW_THIN`). It is the
// same for every pixel of the cell, so it is worked out for the cell's corners and not for each pixel.
fn level_edge(v: PlateCell, i: i32) -> f32 {
  let texel_m = season.info.w * v.squares / (exp2(-chain_k(v, i)) * f32(PLATE_PX));
  return SNOW_PATCHY * max(meet_spread(texel_m, SNOW_PATCH_M), SNOW_THIN);
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell {
  var v = plate_corner(i, n);
  v.edges = vec4f(level_edge(v, 0), level_edge(v, 1), level_edge(v, 2), level_edge(v, 3));
  v.edges_deep = vec2f(level_edge(v, 4), level_edge(v, 5));
  return v;
}

// The upper sides of branches are bright in the sprite. At full load, snow reaches into the
// lighter parts of the shade. At low load only the sunlit tips carry it. A soft edge in the
// branch light keeps the snow moving gradually. Twigs and trunks shed snow.
const BRANCH_LIGHT = vec2f(0.72, 1.38);
// Uncovered needles and gaps remain in the silhouette, even after a heavy fall.
const BRANCH_CAP = 0.84;
const BRANCH_EDGE = 0.28;
const BRANCH_LEAVES = vec2f(0.12, 0.65);
// How much the local snow line counts alongside the depth over the square. Crowns catch
// some snow before the floor is covered, and hold most where the ground still keeps it.
const BRANCH_LOCAL = 0.6;
// The width of a crown's sprays of falling leaves as a plate shows them, m: `SPRAYS` across a crown of this width (models.wgsl `model_plant`).
const CROWN_M = 6.0;
const LEAF_FALL_SPREAD = 0.25;

// The season at the point `q` (squares from the map's corner): what the page's texture holds, blended between the squares' centres, as the map's other fields are,
// and the snow's line the share draws (`snow_line`) and how much of the map's own colour the point keeps at the world's edge (`edge_kept`). It is smooth over the pixel: it is read once for it.
// `off` and `lit` read a crown texel's leaf part and light from its colour, `change` is the leaves' colour change since the version (web/src/season-mix.ts `Leaves`).
struct SeasonNow { stock: f32, line: f32, buried: f32, keep: f32, hold: f32, off: f32, change: vec3f, lit: f32, kept: f32 }
fn season_now(q: vec2f, crowns: bool) -> SeasonNow {
  let squares = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x = at.x - floor(at.x / squares.x) * squares.x; }
  let uv = (at + 1.0) / (squares + 2.0);
  let a = textureSampleLevel(season_tex, plate_colour_sampler, uv, 0, 0.0);
  if (!crowns) {
    return SeasonNow(0.0, snow_line(a.x), 0.0, 1.0, 0.0, 0.0, vec3f(0.0), 0.0, edge_kept(q, squares));
  }
  let b = textureSampleLevel(season_tex, plate_colour_sampler, uv, 1, 0.0);
  let c = textureSampleLevel(season_tex, plate_colour_sampler, uv, 2, 0.0);
  // Weather comes from every square. Only squares with leaves contribute to leaf colour,
  // brightness and snow retention. A clearing beside a tree cannot darken its branches.
  let weight = 1.0 / max(c.z, 1e-4);
  return SeasonNow(c.y, snow_line(a.x), a.y * weight, clamp(1.0 - (1.0 - a.z) * weight, 0.0, 1.0),
                   a.w * weight, b.x * weight, b.yzw * weight, c.x * weight, edge_kept(q, squares));
}

// How much of a texel at `at` (m from the map's corner) has lost its leaves where its kinds keep `keep` of those their version drew: the leaves fall in sprays, as a plant's
// own (stream `LEAF_FALL_STREAM`), each place from its own share of the loss, over `LEAF_FALL_SPREAD` more of it, so about as many fall as the kinds lost, in clumps, none
// at once in a frame, none with no loss and all with all lost. Where the sprays are unresolved they average out: the share lost is the loss.
fn fallen(keep: f32, at: vec2f, resolved: f32) -> f32 {
  let share = textureSampleLevel(fall_noise, fall_sampler, at * (SPRAYS / CROWN_M) / f32(NOISE_SIDE), 0.0).r;
  let clumped = clamp(((1.0 - keep) * (1.0 + LEAF_FALL_SPREAD) - share) / LEAF_FALL_SPREAD, 0.0, 1.0);
  return mix(1.0 - keep, clumped, resolved);
}

// The colour of snow lit by the snow texel's light `u` (0..1 over `SNOW_LIGHT_RANGE`), and of snow on flat ground: looked up in the snow ramp.
fn ramp_snow(u: f32) -> vec3f { return textureSampleLevel(snow_ramp, plate_colour_sampler, vec2f((u * f32(SNOW_RAMP - 1) + 0.5) / f32(SNOW_RAMP + 1), 0.5), 0.0).rgb * RAMP_SPAN + RAMP_LOW; }
fn ramp_flat() -> vec3f { return textureLoad(snow_ramp, vec2i(SNOW_RAMP, 0), 0).rgb * RAMP_SPAN + RAMP_LOW; }

// A drift catches on the most exposed sprays first. The load uses the same line as the
// ground but over the spread of a drift, so its margin passes through a tree gradually.
// Below the scale of a spray, take its mean. The light of the branch shades the snow itself.
fn snow_on_branches(crown: vec3f, sn: SeasonNow, line: f32, lit: f32, leafy: f32, resolved: f32) -> vec3f {
  let local = snow_over(line, sn.line, SNOW_PATCHY);
  let load = mix(sn.stock, local, BRANCH_LOCAL) * sqrt(sn.hold);
  let exposure = smoothstep(BRANCH_LIGHT.x, BRANCH_LIGHT.y, lit);
  // Snow advances down the light gradient, leaving the undersides dark.
  let edge = mix(1.0, 0.25, load);
  let caps = smoothstep(edge - BRANCH_EDGE, edge + BRANCH_EDGE, exposure);
  let covered = BRANCH_CAP * mix(0.5 * load, caps * smoothstep(0.0, BRANCH_EDGE, load), resolved);
  let leaf = smoothstep(BRANCH_LEAVES.x, BRANCH_LEAVES.y, leafy);
  let light = clamp((min(lit * 0.76, 1.0) - SNOW_LIGHT_RANGE.x) / (SNOW_LIGHT_RANGE.y - SNOW_LIGHT_RANGE.x), 0.0, 1.0);
  return mix(crown, ramp_snow(light), covered * leaf * sn.kept);
}

// The ground and the nearby crowns are separate samples. Read the leaves' hue and light before
// the ground shows through the crown; a sparse tree's lit tips catch snow too. For the distant
// field the ground sample itself carries the leaves. Snow follows the light and the linear reach
// of the leafy part of a crown (the square root of its area). Leaf loss acts once, after snow.
fn season_laid(c: vec4f, canopy: vec4f, ground: vec3f, z: vec4f, edge: f32, q: vec2f, texel_m: f32) -> vec3f {
  let sn = season_now(q, c.a > 0.0);
  let cover = snow_over(snow_line_of(z), sn.line, edge) * sn.kept;
  var floor_ = ground;
  if (cover > 0.0) { floor_ = mix(ground, ramp_snow(z.y), cover); }
  var out = c.rgb + (1.0 - c.a) * (floor_ - ground);
  if (c.a == 0.0) { return out; }
  let crown = (canopy.rgb + ground * (c.a - canopy.a)) / c.a;
  let lit = dot(crown, LUMA) * sn.lit;
  let m = clamp(length(crown - season.bark.xyz * dot(crown, season.bark.xyz)) * sn.off, 0.0, lit);
  if (m > 0.0) {
    let leafy = m / max(lit, 1e-4);
    let sprays = 1.0 - smoothstep(0.5 * CROWN_M / SPRAYS, 2.0 * CROWN_M / SPRAYS, texel_m);
    var change = m * sn.change;
    if (sn.stock > 0.0) {
      change = snow_on_branches(crown + change, sn, snow_line_of(z), lit, leafy, sprays) - crown;
    }
    if (sn.keep < 1.0) {
      // A gap opens to the actual surface under a sprite. Only the distant field has no separate floor.
      let distant = mix(season.bare.rgb, ramp_flat(), snow_over(0.0, sn.line, edge) * sn.kept);
      let below = mix(distant, floor_, canopy.a / c.a);
      var fall = 1.0;
      if (sn.keep > 0.0) { fall = fallen(sn.keep, q * season.info.w, sprays); }
      let opened = mix(below, season.bare.rgb, TWIN_COVER * sprays);
      change = mix(change, opened - crown, fall * leafy);
    }
    out += c.a * change;
  }
  if (sn.buried > 0.0) { out = mix(out, ramp_flat(), c.a * sn.buried * sn.kept); }
  return out;
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let below = plate_below(v, plate_level(v));
  let near = min(i32(floor(below)), PLATE_CHAIN - 2);
  let share = below - f32(near);
  let laid = season.info.x > 0.0;
  let q = (v.place.xy + v.local) * v.squares;
  let world_at = q * season.info.w;
  let screen_m = season.info.w * max(length(dpdx(q)), length(dpdy(q)));
  // The climate and the atmosphere are never read for a data layer or a view with no live season.
  let air_on = laid && season.air.w > 0.0 && screen_m < 120.0 && (season.air.z >= 0.0 || screen_m < 3.0);
  var sn: SeasonNow;
  if (air_on && screen_m < 3.0) { sn = season_now(q, false); }
  let seconds = season.air.y;
  var climate = vec4f(0.0);
  var air = AirLook(0.0, 0.0, 0.0);
  var gust = 0.0;
  var wind = vec2f(0.0);
  var wind_direction = vec2f(0.0);
  if (air_on) {
    climate = air_climate(q);
    air = air_look(world_at, climate, seconds, screen_m);
    if (screen_m < 3.0) {
      wind = air_breeze(climate.xy);
      wind_direction = wind / max(length(wind), 1e-4);
      let along = dot(world_at, air_direction());
      let first = sin(0.16 * along - seconds * 1.25 + season.air.x * 0.017);
      let second = sin(0.055 * along - seconds * 0.73 + season.air.x * 0.031);
      // A breeze rises naturally from still air, keeping the initial held picture unchanged.
      gust = (first + 0.35 * second) / 1.35 * ease(0.0, 8.0, max(seconds, 0.0));
    }
  }
  // The levels' mix: their colour, snow, snow edge and size of a texel. One call site for both plates: the shader holds the plate's code once, and the loop's count is not known when it is made.
  var c = vec4f(0.0);
  var canopy = vec4f(0.0);
  var flow = vec4f(0.0);
  var rough = vec2f(0.0);
  var ground = vec3f(0.0);
  var z = vec4f(0.0);
  var edge = 0.0;
  var k = 0.0;
  var first_c = vec4f(0.0);
  var first_z = vec4f(0.0);
  var first_canopy = vec4f(0.0);
  for (var j = 0; j <= i32(share > 0.0); j++) {
    let i = near + j;
    let w = select(1.0 - share, share, j > 0);
    let at = stored(chain_point(v, i));
    let same_point = j > 0 && chain_k(v, i) == chain_k(v, near);
    var sample_c = first_c;
    if (!same_point || chain_slot(v, i) != chain_slot(v, near)) {
      let slot = chain_slot(v, i);
      sample_c = textureSampleLevel(plate_colour, plate_colour_sampler, at, i32(slot + 0.5), 0.0);
    }
    let layer = chain_water(v, i);
    if (layer >= 0.0 && surface_info.x > 0.0 && w > 0.0) {
      let a = textureSampleLevel(motion_a, plate_colour_sampler, at, i32(layer + 0.5), 0.0);
      if (a.x > 0.0) {
        flow += w * a;
        rough += w * textureSampleLevel(motion_b, plate_colour_sampler, at, i32(layer + 0.5), 0.0).xy;
      }
    }
    var sample_canopy = first_canopy;
    if (!same_point || chain_slot(v, i) != chain_slot(v, near)) {
      sample_canopy = textureSampleLevel(plate_canopy, plate_colour_sampler, at, i32(chain_slot(v, i) + 0.5), 0.0);
    }
    if (j == 0) { first_c = sample_c; first_canopy = sample_canopy; }
    var sample_z = first_z;
    if (laid) {
      if (!same_point || chain_slot(v, i) != chain_slot(v, near)) {
        sample_z = textureSampleLevel(plate_snow, plate_colour_sampler, at, i32(chain_slot(v, i) + 0.5), 0.0);
      }
      if (j == 0) { first_z = sample_z; }
      z += w * sample_z;
    }
    // Shift only an already covered crown. Ground, alpha, depth and water remain at their own positions.
    let texel_m = season.info.w * v.squares / (exp2(-chain_k(v, i)) * f32(PLATE_PX));
    let strength = 1.0 - ease(1.0, 3.0, max(screen_m, texel_m));
    if (air_on && screen_m < 3.0 && strength > 0.0 && sample_canopy.a > 0.0 && abs(gust) > 0.0) {
      let shift = AIR_CROWN_SHIFT_PX * min(1.0, AIR_CROWN_SHIFT_M / max(texel_m, 1e-4)) * strength * gust;
      let moved = textureSampleLevel(plate_canopy, plate_colour_sampler, at + wind_direction * shift / f32(PLATE_SIDE), i32(chain_slot(v, i) + 0.5), 0.0);
      let snowed = snow_over(snow_line_of(sample_z), sn.line, chain_edge(v, i));
      let leaves = ease(0.05, 0.25, dot(sample_canopy.rgb, LUMA));
      let colour = moved.rgb * sample_canopy.a / max(moved.a, 1e-4);
      let glint = 1.0 + 0.045 * sample_canopy.a * leaves * (1.0 - snowed) * strength * gust;
      sample_canopy = vec4f(glint * mix(sample_canopy.rgb, colour, 0.85 * min(sample_canopy.a, moved.a) * leaves * (1.0 - snowed)), sample_canopy.a);
    }
    canopy += w * sample_canopy;
    ground += w * sample_c.rgb;
    sample_c = vec4f(sample_canopy.rgb + sample_c.rgb * (1.0 - sample_canopy.a),
                     sample_canopy.a + sample_c.a * (1.0 - sample_canopy.a));
    c += w * sample_c;
    edge += w * chain_edge(v, i);
    k += w * chain_k(v, i);
  }
  // The water runs at the display resolution and time, even across a pair of
  // differently aged plates. Use a local origin to retain sub-metre precision.
  if (flow.x > 1.0 / 255.0 && canopy.a < 1.0) {
    let side = v.squares * current_time.z;
    let corner = v.place.xy * side;
    pix_origin = floor(corner / 1024.0) * 1024.0;
    pix_local = (corner - pix_origin) + v.local * side;
    let velocity = (flow.yz / flow.x - 0.5) * (2.0 * CURRENT_RANGE);
    let r = saturate(rough / flow.x);
    let change = flow.x * current_light(surface_info.x, velocity, r.x, r.y, saturate(flow.w / flow.x), current_time.x, current_time.y);
    ground += change;
    c = vec4f(c.rgb + (1.0 - canopy.a) * change, c.a);
  }
  var colour = c.rgb;
  if (laid) {
    // k is the blended source's distance below the finest grid. The focus lattice can
    // itself be coarse, so compare with the camera's requested level, not the lattice.
    let gap = v.levels.y + k;
    let texel_m = season.info.w * v.squares / (exp2(-k) * f32(PLATE_PX));
    // Ignore rounding in the interpolation of a fully resolved level.
    const LEVEL_EPSILON = 0.001;
    if (surface_info.x > 0.0 && gap > LEVEL_EPSILON && max(z.x, z.y) > 0.0 && c.a < 1.0) {
      c = vec4f(surface_ground(v, c, z, gap, texel_m), c.a);
    }
    colour = season_laid(c, canopy, ground, z, edge, q, texel_m);
  }
  if (air_on && screen_m < 3.0) {
    // A subtle highlight passes over green low cover, with no geometric shift of the ground or water.
    let green = ease(0.01, 0.10, colour.g - max(colour.r, colour.b));
    let dry_grass = ease(0.02, 0.12, colour.g - colour.b) * ease(-0.12, -0.02, colour.g - colour.r);
    let snowed = snow_over(snow_line_of(z), sn.line, edge);
    let grass = max(green, 0.5 * dry_grass) * (1.0 - c.a) * (1.0 - snowed) * (1.0 - ease(1.0, 3.0, screen_m));
    colour *= 1.0 + 0.035 * grass * gust;
  }
  // The sample's retained wind deposit is thickest on its crest. Wind lifts only exposed,
  // dry ground: a faint, short-lived streamer stays anchored to that real source.
  if (air_on && season.air.w > 1.0 && screen_m < 3.0 && surface_info.x > 0.0 && length(climate.xy) > 3.0 && c.a < 0.5) {
    var sand_q = q;
    if (season.globe.x > 0.0) { sand_q.x -= floor(sand_q.x / season.info.y) * season.info.y; }
    let uv = (sand_q + 1.0) / (season.info.yz + 2.0);
    let dry = textureSampleLevel(season_tex, plate_colour_sampler, uv, 2, 0.0).w;
    if (dry > 0.5) {
      let deposit = surface_sample(sand_q, 1).w;
      let crest = mix(0.2 * ease(0.04, 0.4, deposit), 1.0, ease(5.0, 85.0, deposit));
      if (crest > 0.0) {
        let ground_height = surface_sample(sand_q, 3).y;
        let exposed = ease(surface_info.y, surface_info.y + 1.0, ground_height) * ease(0.0, 0.1, max(z.x, z.y));
        let snowed = snow_over(snow_line_of(z), sn.line, edge);
        let green = ease(0.01, 0.08, ground.g - max(ground.r, ground.b));
        let way = climate.xy / length(climate.xy);
        let cycle = seconds - floor(seconds / 24.0) * 24.0;
        let pulse = ease(0.0, 3.0, cycle) * (1.0 - ease(18.0, 24.0, cycle));
        let flow = world_at - way * min(length(climate.xy), 12.0) * cycle;
        let plume = smoothstep(0.60, 0.82, air_pattern(flow, vec2f(45.0, 4.0), way).r);
        let shown = 0.07 * crest * dry * exposed * (1.0 - snowed) * (1.0 - green) * (1.0 - c.a) * pulse * plume * (1.0 - ease(1.0, 3.0, screen_m));
        colour = mix(colour, vec3f(0.82, 0.72, 0.57), shown);
      }
    }
  }
  if (air_on) {
    let mist = air.mist * (1.0 - AIR_CROWN_CLEAR * canopy.a);
    colour = mix(colour * (1.0 - air.cloud), AIR_MIST_COLOUR + AIR_MIST_LIGHT * air.light, mist);
  }
  return vec4f(colour * draw.alpha, draw.alpha);
}
