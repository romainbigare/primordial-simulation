// uses: draw.wgsl water.wgsl style.wgsl ragged.wgsl season.wgsl season_change.wgsl plate_cells.wgsl surface.wgsl detail_names.wgsl running.wgsl cloud_deck.wgsl atmosphere.wgsl air_fall.wgsl lightning.wgsl bird_flight.wgsl visibility.wgsl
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
// Real seconds, frame interval in seconds, square size in metres and whether to omit moving light.
@group(0) @binding(16) var<uniform> current_time: vec4f;
@group(0) @binding(3) var plate_colour_sampler: sampler;
// The ground's snow of each plate (lib/season.wgsl `snow_texel`), a layer for each slot.
@group(0) @binding(6) var plate_snow: texture_2d_array<f32>;
// Premultiplied plants and their shadows, in the unlit colour slots.
@group(0) @binding(13) var plate_canopy: texture_2d_array<f32>;
// The season now (web/src/season.ts `Season.binds`): a texel a square of the map and one more all round (the squares past its edge as the map holds them: east and
// west round a globe), in six layers. The first: the line of the cells' snow (lib/season.wgsl), how much of the crowns it buries, the share of the version's leaves its
// kinds keep, how much snow its crowns hold. The second: what a texel's distance off the bark line is multiplied by to read its leaf part, and the colour its leaves have taken on since the version.
// The third holds the light multiplier, branch snow, crown weight and dryness. The fourth carries wind,
// fog and cloud. The fifth carries measured leaf fall, snow retreat, signed drying and litter coverage.
// The sixth carries the local suitability for rain, snow, blizzard and thunder.
@group(0) @binding(7) var season_tex: texture_2d_array<f32>;
// The season's bindings (lib/season.wgsl `SeasonShown`).
@group(0) @binding(8) var<uniform> season: SeasonShown;
// The snow ramp (snow_ramp.wgsl, lib/season.wgsl): the colour of snow by its light, looked up where it was worked out for each pixel.
@group(0) @binding(9) var snow_ramp: texture_2d<f32>;
// Repeating noise tile for leaf loss, relief, clouds and mist (fall_noise.wgsl).
@group(0) @binding(10) var fall_noise: texture_2d<f32>;
@group(0) @binding(11) var fall_sampler: sampler;
// The view and sun projections of the same cloud volume (cloud_light.wgsl).
@group(0) @binding(17) var cloud_light: texture_2d<f32>;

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
// with the snow's line, and how much of the map's own colour the point keeps at the world's edge (`edge_kept`). It is smooth over the pixel: it is read once for it.
// `off` and `lit` read a crown texel's leaf part and light from its colour, `change` is the leaves' colour change since the version (web/src/season-mix.ts `Leaves`).
struct SeasonNow { stock: f32, line: f32, buried: f32, keep: f32, hold: f32, off: f32, change: vec3f, lit: f32, kept: f32 }
fn season_uv(q: vec2f) -> vec2f {
  let squares = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x = at.x - floor(at.x / squares.x) * squares.x; }
  return (at + 1.0) / (squares + 2.0);
}
fn season_now(q: vec2f, uv: vec2f, a: vec4f, crowns: bool) -> SeasonNow {
  let squares = season.info.yz;
  if (!crowns) {
    return SeasonNow(0.0, a.x, 0.0, 1.0, 0.0, 0.0, vec3f(0.0), 0.0, edge_kept(q, squares));
  }
  let b = textureSampleLevel(season_tex, plate_colour_sampler, uv, 1, 0.0);
  let c = textureSampleLevel(season_tex, plate_colour_sampler, uv, 2, 0.0);
  // Weather comes from every square. Only squares with leaves contribute to leaf colour,
  // brightness and snow retention. A clearing beside a tree cannot darken its branches.
  let weight = 1.0 / max(c.z, 1e-4);
  return SeasonNow(c.y, a.x, a.y * weight, clamp(1.0 - (1.0 - a.z) * weight, 0.0, 1.0),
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

// A resolved deciduous crown sheds small flecks only while its modeled leaf share is falling.
// They travel with the local simulated wind; a cycle fades before its positions wrap.
const FALL_LEAF_CELL_M = 1.2;
const FALL_LEAF_SIZE_M = 0.12;
const FALL_LEAF_CYCLE_S = 6.0;
const FALL_LEAF_COLOUR = vec3f(0.68, 0.42, 0.16);
const FALL_LEAF_ALPHA = 0.8;
const FALL_LEAF_LOSS_FULL = 0.08;
fn falling_foliage(colour: vec3f, canopy: vec4f, at: vec2f, e: f32, wind: vec2f, seconds: f32, loss: f32) -> vec3f {
  if (loss <= 0.0 || canopy.a <= 0.0 || length(wind) <= 0.2 || e >= 1.0) { return colour; }
  let phase = seconds - floor(seconds / FALL_LEAF_CYCLE_S) * FALL_LEAF_CYCLE_S;
  let fade = ease(0.0, 0.7, phase) * (1.0 - ease(4.8, FALL_LEAF_CYCLE_S, phase));
  let position = (at - wind * phase) / FALL_LEAF_CELL_M;
  let cell = vec2i(floor(position));
  let offset = vec2f(unit(cell, 511), unit(cell, 512));
  let v = (fract(position) - offset) * FALL_LEAF_CELL_M;
  let radius = max(FALL_LEAF_SIZE_M, e);
  let shape = 1.0 - smoothstep(0.5 * radius, radius, length(v * vec2f(1.0, 1.6)));
  let resolved = min(1.0, FALL_LEAF_SIZE_M * FALL_LEAF_SIZE_M / max(e * e, 1e-6));
  let show = shape * resolved * fade * FALL_LEAF_ALPHA * ease(0.0, FALL_LEAF_LOSS_FULL, loss) * canopy.a;
  let leaf = mix(FALL_LEAF_COLOUR, canopy.rgb / max(canopy.a, 1e-4), 0.25);
  return mix(colour, leaf, clamp(show, 0.0, 1.0));
}

// Recently exposed ground darkens only where the current soil is moist. The same
// seasonal record lets a real green ground cover dry toward straw when its cell dries.
const THAW_DARK = 0.18;
const THAW_GLOSS = 0.035;
const THAW_EDGE = 1.2;
const DRY_GRASS_COLOUR = vec3f(0.48, 0.39, 0.22);
const DRY_GRASS_GAIN = 0.38;
fn seasonal_floor(ground: vec3f, z: vec4f, sn: SeasonNow, q: vec2f, cover: f32) -> vec3f {
  if (season.info.x <= 0.0 || max(z.x, z.y) <= 0.0 || cover >= 1.0) { return ground; }
  let change = season_change(q);
  // Fresh litter picks out the existing carpet only during observed loss. The standing
  // stock of remains in the cell limits the coverage as it does for the soil colour.
  let deposit = ease(0.0, FALL_LEAF_LOSS_FULL, change.x) * change.w;
  var base = ground;
  if (deposit > 0.0 && surface_info.x > 0.0 && surface_info.x < 0.6 && textureDimensions(detail_tex).x > 1u) {
    let metres = carpet_m(LITTER_CARPET);
    let lod = log2(max(1.0, surface_info.x * f32(textureDimensions(detail_tex).x) / metres));
    let litter_texel = textureSampleLevel(detail_tex, detail_sampler, q * (season.info.w / metres), CARPETS_FROM + LITTER_CARPET, lod).rgb;
    let leaf = FALL_LEAF_COLOUR * dot(ground, LUMA) / dot(FALL_LEAF_COLOUR, LUMA);
    base = mix(base, leaf * clamp(2.0 * dot(litter_texel, LUMA), 0.55, 1.4), 0.30 * deposit * (1.0 - ease(0.12, 0.60, surface_info.x)));
  }
  if (change.y <= 0.0 && change.z <= 0.0) { return base; }
  let size = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x -= floor(at.x / size.x) * size.x; }
  let dry = textureSampleLevel(season_tex, plate_colour_sampler, (at + 1.0) / (size + 2.0), 2, 0.0).w;
  let bare = 1.0 - cover;
  let near_snow = 1.0 - ease(0.0, THAW_EDGE, abs(snow_line_of(z) - sn.line));
  let damp = clamp(1.0 - dry, 0.0, 1.0);
  let thaw = clamp(change.y, 0.0, 1.0) * damp * bare * near_snow;
  var out = base * (1.0 - THAW_DARK * thaw);
  out += THAW_GLOSS * thaw * ease(0.45, 0.95, z.y) * vec3f(0.85, 0.91, 1.0);
  let green = ease(0.01, 0.10, ground.g - max(ground.r, ground.b));
  let drying = clamp(change.z, 0.0, 1.0) * clamp(dry, 0.0, 1.0) * bare * green;
  return mix(out, DRY_GRASS_COLOUR * max(dot(out, LUMA), 0.1) / dot(DRY_GRASS_COLOUR, LUMA), DRY_GRASS_GAIN * drying);
}

// The ground and the nearby crowns are separate samples. Read the leaves' hue and light before
// the ground shows through the crown; a sparse tree's lit tips catch snow too. For the distant
// field the ground sample itself carries the leaves. Snow follows the light and the linear reach
// of the leafy part of a crown (the square root of its area). Leaf loss acts once, after snow.
fn season_laid(c: vec4f, canopy: vec4f, ground: vec3f, z: vec4f, edge: f32, q: vec2f, texel_m: f32, sn: SeasonNow) -> vec3f {
  let cover = snow_over(snow_line_of(z), sn.line, edge) * sn.kept;
  var floor_ = seasonal_floor(ground, z, sn, q, cover);
  if (cover > 0.0) {
    // A crust on exposed surfaces, finer granulation over deep drifts. Let a thin
    // mantle follow the texture beneath it, fading both frequencies before aliasing.
    var snow = ramp_snow(z.y);
    let e = max(surface_info.x, texel_m);
    if (e < 1.0) {
      let metres = q * season.info.w;
      let broad = textureSampleLevel(fall_noise, fall_sampler, metres / (1.8 * f32(NOISE_SIDE)), 0.0).r - 0.5;
      let fine = textureSampleLevel(fall_noise, fall_sampler, metres.yx / (0.23 * f32(NOISE_SIDE)), 0.0).r - 0.5;
      let crust = 0.10 * broad + 0.07 * fine * (1.0 - ease(0.035, 0.12, e));
      let thin = 1.0 - ease(0.0, SNOW_PATCHY, sn.line - snow_line_of(z));
      let grain = dot(ground, LUMA) - 0.48;
      snow *= 1.0 + (crust + 0.24 * thin * grain) * (1.0 - ease(0.2, 1.0, e));
    }
    floor_ = mix(floor_, snow, cover);
  }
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

// A gust crosses nearby ground in the local wind direction; the response vanishes in still air.
const GUST_SPEED_M_S = vec2f(0.2, 8.0); const GUST_RAMP_S = 8.0;
const GUST_WAVE_M = vec2f(39.27, 114.24);
const GUST_SECOND = 0.35; const GUST_TURN = 0.017;
const GUST_WINDOW_S = 16.0;
// Two oblique wave fronts advected together. Short overlapping intervals keep a changing
// breeze from twisting gusts around the map origin or shearing them over a long watch.
fn breeze_front(at: vec2f) -> f32 {
  let first = sin(6.2831853 * dot(at, vec2f(0.8, 0.6)) / GUST_WAVE_M.x + season.air.x * GUST_TURN);
  let second = sin(6.2831853 * dot(at, vec2f(-0.6, 0.8)) / GUST_WAVE_M.y + season.air.x * 2.0 * GUST_TURN);
  return (first + GUST_SECOND * second) / (1.0 + GUST_SECOND);
}
const COVER_GLINT = 0.035; const CROWN_GLINT = 0.045;
const SNOW_DRIFT_MIN_M_S = 4.0; const SNOW_DRIFT_GAIN = 0.06;
@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let below = plate_below(v, plate_level(v));
  let near = min(i32(floor(below)), PLATE_CHAIN - 2);
  let share = below - f32(near);
  let laid = season.info.x > 0.0;
  let q = (v.place.xy + v.local) * v.squares;
  let world_at = q * season.info.w;
  // Use one footprint for the whole screen. Differencing large world coordinates
  // would make neighbouring flakes change size in a close view.
  let screen_m = select(season.info.w * max(length(dpdx(q)), length(dpdy(q))), surface_info.x, surface_info.x > 0.0);
  // The climate and the atmosphere are never read for a data layer or a view with no live season.
  let air_on = laid && season.air.w > 0.0 && screen_m < 120.0 && (season.air.z >= 0.0 || screen_m < 3.0);
  // Surface, crown motion and wind share the same snow line even at a shoreline.
  var uv_season = vec2f(0.0);
  var weather = vec4f(0.0);
  if (laid) {
    uv_season = season_uv(q);
    weather = textureSampleLevel(season_tex, plate_colour_sampler, uv_season, 0, 0.0);
  }
  let seconds = season.air.y;
  var climate = vec4f(0.0);
  var air = AIR_CLEAR;
  var gust = 0.0;
  var wind = vec2f(0.0);
  var wind_direction = vec2f(0.0);
  var wind_strength = 0.0;
  if (air_on) {
    climate = air_climate(q);
    air = air_look(world_at, uv_season, climate, seconds, screen_m);
    if (screen_m < 3.0) {
      wind = climate.xy;
      let speed = length(wind);
      wind_direction = wind / max(speed, 1e-4);
      wind_strength = ease(GUST_SPEED_M_S.x, GUST_SPEED_M_S.y, speed);
      let cycles = fract(vec2f(seconds / GUST_WINDOW_S) + vec2f(0.0, 0.5)) - 0.5;
      let drifts = cycles * GUST_WINDOW_S;
      let front = mix(breeze_front(world_at - drifts.x * wind), breeze_front(world_at - drifts.y * wind), ease(0.0, 0.5, abs(cycles.x)));
      gust = wind_strength * front * ease(0.0, GUST_RAMP_S, max(seconds, 0.0));
    }
  }
  // The levels' mix: their colour, snow, snow edge and size of a texel. One call site for both plates: the shader holds the plate's code once, and the loop's count is not known when it is made.
  var c = vec4f(0.0);
  var canopy = vec4f(0.0);
  var missing_water = 0.0;
  var flow = vec4f(0.0);
  var rough = vec2f(0.0);
  var ground = vec3f(0.0);
  var z = vec4f(0.0);
  var edge = 0.0;
  var k = 0.0;
  var first_c = vec4f(0.0);
  var first_z = vec4f(0.0);
  var first_canopy = vec4f(0.0);
  var first_flow = vec4f(0.0);
  var first_rough = vec2f(0.0);
  let moving_water = current_time.w == 0.0 && surface_info.x > 0.0 && textureDimensions(detail_tex).x > 1u;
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
    if (layer < 0.0) { missing_water += w; }
    if (layer >= 0.0 && surface_info.x > 0.0 && w > 0.0) {
      let same_water = same_point && share < 1.0 && layer == chain_water(v, near);
      var a = first_flow;
      var b = first_rough;
      if (!same_water) {
        a = textureSampleLevel(motion_a, plate_colour_sampler, at, i32(layer + 0.5), 0.0);
        if (moving_water && a.x > 0.0) {
          b = textureSampleLevel(motion_b, plate_colour_sampler, at, i32(layer + 0.5), 0.0).xy;
        }
      }
      if (j == 0) { first_flow = a; first_rough = b; }
      if (a.x > 0.0) {
        flow += w * a;
        rough += w * b;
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
      let snowed = snow_over(snow_line_of(sample_z), weather.x, chain_edge(v, i));
      let leaves = ease(0.05, 0.25, dot(sample_canopy.rgb, LUMA));
      let colour = moved.rgb * sample_canopy.a / max(moved.a, 1e-4);
      let glint = 1.0 + CROWN_GLINT * sample_canopy.a * leaves * (1.0 - snowed) * strength * gust;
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
  // The smaller current array can lose a layer while its colour is still
  // cached. In deep, unfrozen sea the current is just the local wind, with
  // full roughness and no breakers. Recover only the missing level's share.
  if (missing_water > 0.0 && moving_water && laid && season.air.w > 0.0 &&
      screen_m < SEA_LAST_E && max(z.x, z.y) == 0.0 && weather.x < 0.0) {
    let depth = surface_info.y - surface_sample(q, 3).y;
    let open = missing_water * ease(1.0, 4.0, depth) * (1.0 - snow_share(weather.x));
    flow += open * vec4f(1.0, 0.5, 0.5, 1.0);
    rough.x += open;
  }
  let water_changes = moving_water && flow.x > 1.0 / 255.0 && canopy.a < 1.0;
  let falling_air = max(air.fall.x, air.fall.y) > 0.0;
  // Ripples and precipitation use a local origin for sub-metre precision.
  if (water_changes || falling_air) {
    let side = v.squares * current_time.z;
    let corner = v.place.xy * side;
    pix_origin = floor(corner / 1024.0) * 1024.0;
    pix_local = (corner - pix_origin) + v.local * side;
  }
  // The water runs at the display resolution and time, even across a pair of differently aged plates.
  if (water_changes) {
    let open = saturate(flow.w / flow.x);
    let recorded = (flow.yz / flow.x - 0.5) * (2.0 * CURRENT_RANGE);
    // Rivers keep their current; open-water ripples follow the same local wind as the vegetation.
    var velocity = recorded;
    if (open > 0.0 && laid && season.air.w > 0.0) {
      if (!air_on) { climate = air_climate(q); }
      velocity = mix(recorded, wind_drift(climate.xy), open);
      velocity *= 1.0 + 0.10 * gust * open;
    }
    let r = saturate(rough / flow.x);
    let change = flow.x * current_light(surface_info.x, velocity, r.x, r.y, open, 1.0 - air.shadow, current_time.x, current_time.y);
    ground += change;
    c = vec4f(c.rgb + (1.0 - canopy.a) * change, c.a);
  }
  var colour = c.rgb;
  var sn: SeasonNow;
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
    sn = season_now(q, uv_season, weather, c.a > 0.0);
    colour = season_laid(c, canopy, ground, z, edge, q, texel_m, sn);
    if (air_on && screen_m < 1.0 && canopy.a > 0.0 && length(climate.xy) > 0.2) {
      colour = falling_foliage(colour, canopy, world_at, screen_m, climate.xy, seconds, season_change(q).x);
    }
  }
  if (air_on && screen_m < 3.0) {
    // A subtle highlight passes over green low cover, with no geometric shift of the ground or water.
    let green = ease(0.01, 0.10, colour.g - max(colour.r, colour.b));
    let dry_grass = ease(0.02, 0.12, colour.g - colour.b) * ease(-0.12, -0.02, colour.g - colour.r);
    let snowed = snow_over(snow_line_of(z), sn.line, edge);
    // Bright, saturated flower colours catch the same passing light as the grass.
    let flower = ease(0.04, 0.16, colour.b - min(colour.r, colour.g)) * ease(0.03, 0.14, abs(colour.r - colour.g));
    let grass = max(max(green, 0.5 * dry_grass), 0.5 * flower) * (1.0 - c.a) * (1.0 - snowed) * (1.0 - ease(1.0, 3.0, screen_m));
    colour *= 1.0 + COVER_GLINT * grass * gust;
  }
  // The sample's retained wind deposit is thickest on its crest. Wind lifts only exposed,
  // dry ground: a faint, short-lived streamer stays anchored to that real source.
  if (air_on && season.air.w > 1.0 && screen_m < 3.0 && surface_info.x > 0.0 && length(climate.xy) > 3.0 && c.a < 0.5) {
    var sand_q = q;
    if (season.globe.x > 0.0) { sand_q.x -= floor(sand_q.x / season.info.y) * season.info.y; }
    let dry = textureSampleLevel(season_tex, plate_colour_sampler, uv_season, 2, 0.0).w;
    if (dry > 0.5) {
      let deposit = surface_sample(sand_q, 1).w;
      let crest = mix(0.2 * ease(0.04, 0.4, deposit), 1.0, ease(5.0, 85.0, deposit));
      if (crest > 0.0) {
        let ground_height = surface_sample(sand_q, 3).y;
        let exposed = ease(surface_info.y, surface_info.y + 1.0, ground_height) * ease(0.0, 0.1, max(z.x, z.y));
        let snowed = snow_over(snow_line_of(z), sn.line, edge);
        let green = ease(0.01, 0.08, ground.g - max(ground.r, ground.b));
        let way = wind_direction;
        let cycle = seconds - floor(seconds / 24.0) * 24.0;
        let pulse = ease(0.0, 3.0, cycle) * (1.0 - ease(18.0, 24.0, cycle));
        let flow = world_at - way * min(length(climate.xy), 12.0) * cycle;
        let plume = smoothstep(0.60, 0.82, air_pattern(flow, vec2f(45.0, 4.0), way).r);
        let shown = 0.07 * crest * dry * exposed * (1.0 - snowed) * (1.0 - green) * (1.0 - c.a) * pulse * plume * (1.0 - ease(1.0, 3.0, screen_m));
        colour = mix(colour, vec3f(0.82, 0.72, 0.57), shown);
      }
    }
  }
  // Snow blows only over exposed snow on land, with the same travelling wind as the cover.
  if (air_on && screen_m < 3.0 && length(wind) > SNOW_DRIFT_MIN_M_S && surface_info.x > 0.0 && canopy.a < 0.5) {
    let snowed = snow_over(snow_line_of(z), sn.line, edge);
    let land = 1.0 - ease(0.02, 0.2, flow.x);
    let pulse = ease(0.35, 0.85, gust);
    let exposed = snowed * land * (1.0 - canopy.a) * (1.0 - ease(1.0, 3.0, screen_m));
    if (exposed > 0.0 && pulse > 0.0) {
      let age = fract(seconds / GUST_WINDOW_S);
      let stream = world_at - wind_direction * min(length(wind), 12.0) * (age - 0.5) * GUST_WINDOW_S;
      let streak = ease(0.0, 0.1, min(age, 1.0 - age)) * smoothstep(0.70, 0.88, air_pattern(stream, vec2f(45.0, 4.0), wind_direction).r);
      colour = mix(colour, ramp_flat(), SNOW_DRIFT_GAIN * exposed * pulse * streak);
    }
  }
  if (air_on) {
    // The flock and its shadow lie below the same passing cloud and rain curtain.
    let flight_share = 1.0 - ease(0.1, 0.5, max(air.fall.x, air.fall.y));
    if (flight_share > 0.0 && air_scale(screen_m) < BIRD_MPX.y && surface_info.x > 0.0) {
      let flight = flock_flight(world_at, screen_m, i32(season.air.x), seconds);
      colour *= 1.0 - flight_share * flight.shadow * (1.0 - air.shadow);
      colour = mix(colour, flight.bird.rgb, flight_share * flight.bird.a);
    }
    let air_cover = air_covering(air, canopy.a);
    colour = air_paint(colour, air, air_cover);
    if (falling_air) {
      colour = air_fall_paint(colour, air.fall, climate.xy, screen_m, air_cover);
    }
  }
  return vec4f(colour * draw.alpha, draw.alpha);
}
