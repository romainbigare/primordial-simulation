// uses: draw.wgsl water.wgsl style.wgsl ragged.wgsl season.wgsl plate_cells.wgsl
// The slow layer's plates (web/src/plate-compose.ts) on the screen, one instanced draw: each pixel is at a level (lib/plate_cells.wgsl `plate_level`: the
// focus field's, read bilinearly, so it is continuous over every cell's border and in time) and shows the plates at the level's floor and ceiling, each the
// nearest resident plate of its cell's chain, mixed by the level's fraction. Plates are read bilinearly inside their content and gutter, so cells meet on exact
// borders at any magnification. The colour is premultiplied by the draw's alpha (lib/draw.wgsl: a world change's fade draws the new composition over the old by it).
//
// The month shown (web/src/season.ts, lib/season.wgsl). A plate is drawn at its version's month, without its snow; it holds, beside its colour, the share of each
// texel the woody crowns cover (the colour's alpha) and where the snow comes on its ground (the plates' snow array). The compose lays the month shown over it with
// one filtered read of each, per level, and the season now of the pixel's place (`season_now`: two filtered reads of a texture of a texel a square, which the page
// writes as the month moves): on the ground, the snow where the cells' line passes the texel's own; on the crowns, the change of their leaves since the version was
// drawn, as the square's kinds, weighted by their crowns, have it. No loop, and no look-up of a texel's kind. What the pixel would work out the same way for every pixel
// of a cell or for every light is worked out once: the edge the snow is eased over (for the cell's corners, `level_edge`), and the colours of snow and of bare crowns by their
// light (the snow ramp, `snow_ramp.wgsl`, one read). A part the square does not change is not worked out (no snow, no crowns, no fall).

@group(0) @binding(2) var plate_colour: texture_2d_array<f32>;
@group(0) @binding(3) var plate_colour_sampler: sampler;
// The ground's snow of each plate (lib/season.wgsl `snow_texel`), a layer for each slot.
@group(0) @binding(6) var plate_snow: texture_2d_array<f32>;
// The season now (web/src/season.ts `Season.binds`): a texel a square of the map and one more all round (the squares past its edge as the map holds them: east and
// west round a globe), in two layers. The first: the share of the ground the cells' snow covers, how much of the crowns it buries, the share of the version's leaves its
// kinds keep, how much snow its crowns hold. The second: the colour its crowns have taken on since the version (linear, over the luminance of the kinds' colour in the
// version), and that luminance.
@group(0) @binding(7) var season_tex: texture_2d_array<f32>;
// The season's bindings (lib/season.wgsl `SeasonShown`).
@group(0) @binding(8) var<uniform> season: SeasonShown;
// The snow ramp (snow_ramp.wgsl, lib/season.wgsl): the colour of snow by its light and of bare crowns by theirs, looked up where they were worked out for each pixel.
@group(0) @binding(9) var snow_ramp: texture_2d<f32>;
// The noise the leaves fall by (fall_noise.wgsl): the noise of stream `LEAF_FALL_STREAM`, 0..1, over its period `NOISE_SIDE` cells, read between its texels and repeated.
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

// Snow lies on a crown's lit leaves up to this share of their colour, as much as the crown holds it (closed and in leaf: a bare one holds little), in the colour of
// fresh snow (`SNOW`): on none lit under `SNOW_LIT`.x of its kind's mean leaf, on all from .y.
const CROWN_SNOW = 0.8; const SNOW_LIT = vec2f(0.5, 1.2);
// The width of a crown's sprays of falling leaves as a plate shows them, m: `SPRAYS` across a crown of this width (models.wgsl `model_plant`).
const CROWN_M = 6.0;
const LEAF_FALL_SPREAD = 0.1;

// The season at the point `q` (squares from the map's corner): what the page's texture holds, blended between the squares' centres, as the map's other fields are,
// and the snow's line the share draws (`snow_line`) and how much of the map's own colour the point keeps at the world's edge (`edge_kept`). It is smooth over the pixel: it is read once for it, not once for each level.
struct SeasonNow { share: f32, line: f32, buried: f32, keep: f32, hold: f32, shift: vec3f, lum: f32, kept: f32 }
fn season_now(q: vec2f) -> SeasonNow {
  let squares = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x = at.x - floor(at.x / squares.x) * squares.x; }
  let uv = (at + 1.0) / (squares + 2.0);
  let a = textureSampleLevel(season_tex, plate_colour_sampler, uv, 0, 0.0);
  let b = textureSampleLevel(season_tex, plate_colour_sampler, uv, 1, 0.0);
  return SeasonNow(a.x, snow_line(a.x), a.y, a.z, a.w, b.xyz, max(b.w, 1e-4), edge_kept(q, squares));
}

// How much of a texel at `at` (m from the map's corner) has lost its leaves where its kinds keep `keep` of those their version drew: the leaves fall in sprays, as a plant's
// own (stream `LEAF_FALL_STREAM`), each place from its own share of the loss, over `LEAF_FALL_SPREAD` more of it, so about as many fall as the kinds lost, in clumps, none
// at once in a frame, none with no loss and all with all lost. Where the sprays are finer than the texel (`e` m) they average out: the share lost is the loss.
fn fallen(keep: f32, at: vec2f, e: f32) -> f32 {
  let share = textureSampleLevel(fall_noise, fall_sampler, at * (SPRAYS / CROWN_M) / f32(NOISE_SIDE), 0.0).r;
  let clumped = clamp(((1.0 - keep) * (1.0 + LEAF_FALL_SPREAD) - share) / LEAF_FALL_SPREAD, 0.0, 1.0);
  return mix(clumped, 1.0 - keep, smoothstep(0.5 * CROWN_M / SPRAYS, 2.0 * CROWN_M / SPRAYS, e));
}

// The colour of snow lit by the snow texel's light `u` (0..1 over `SNOW_LIGHT_RANGE`), and of snow on flat ground, and of a crown's dormant brown lit `lit` times its kind's mean: looked up in the snow ramp.
fn ramp_at(x: f32, row: f32) -> vec3f { return textureSampleLevel(snow_ramp, plate_colour_sampler, vec2f((x * f32(SNOW_RAMP - 1) + 0.5) / f32(SNOW_RAMP + 1), 0.25 + 0.5 * row), 0.0).rgb * RAMP_SPAN + RAMP_LOW; }
fn ramp_snow(u: f32) -> vec3f { return ramp_at(u, 0.0); }
fn ramp_flat() -> vec3f { return textureLoad(snow_ramp, vec2i(SNOW_RAMP, 0), 0).rgb * RAMP_SPAN + RAMP_LOW; }
fn ramp_bare(lit: f32) -> vec3f { return ramp_at(sqrt(clamp(lit / bare_lit_most(season.bare.rgb), 0.0, 1.0)), 1.0); }

// The colour of the plate of chain entry `i` of the cell at the pixel (no mip levels: a plate is never shown much smaller) under the season now `sn`, at the point `q`, from the
// plate's colour and its crowns' share `a`, and its snow: the ground's part (`1 - a`) by the snow over it as far as the cells' line passes its own (`snow_over`), eased by the
// level's `edge` and by the light the snow takes there; the crowns' part (`a`) by the leaves' change since the version's month, as much as they are lit against their kinds' colour
// (a leaf of the kind's colour becomes the new colour, lit as it was), the snow their crowns hold, the leaves fallen since (the ground under a crown: the snow where it lies, else
// the dormant brown, lit as the leaf was, and over it the crown's bare twigs where a plant's own sprays show) and the snow that buries them as deep as it lies against their
// kinds' height. What a square does not change is not worked out: no snow, no crowns, no fall (a square that kept all its leaves, or lost all of them, draws no sprays).
fn plate_at(v: PlateCell, i: i32, sn: SeasonNow, q: vec2f) -> vec3f {
  let at = stored(chain_point(v, i));
  let c = textureSampleLevel(plate_colour, plate_colour_sampler, at, i32(chain_slot(v, i) + 0.5), 0.0);
  if (season.info.x <= 0.0) { return c.rgb; }
  let z = textureSampleLevel(plate_snow, plate_colour_sampler, at, i32(chain_snow(v, i) + 0.5), 0.0);
  let edge = chain_edge(v, i);
  let a = c.a;
  var out = c.rgb;
  let over = (1.0 - a) * snow_over(snow_line_of(z), sn.line, edge) * sn.kept;
  if (over > 0.0) { out += over * (ramp_snow(z.y) - c.rgb); }
  if (a > 0.0) {
    let texel_m = season.info.w * v.squares / (exp2(-chain_k(v, i)) * f32(PLATE_PX));
    let drawn = unsrgb(unpainted(c.rgb));
    let lit = dot(drawn, LUMA) / sn.lum;
    var crowns = c.rgb;
    if (sn.keep > 0.0) {
      var lin = max(drawn + dot(drawn, LUMA) * sn.shift, vec3f(0.0));
      lin = mix(lin, SNOW * lit, CROWN_SNOW * sn.share * sn.hold * sn.keep * smoothstep(SNOW_LIT.x, SNOW_LIT.y, lit) * sn.kept);
      crowns = painted(srgb(lin));
    }
    if (sn.keep < 1.0) {
      let bare = ramp_bare(lit);
      let floor_ = mix(bare, ramp_flat(), snow_over(0.0, sn.line, edge) * sn.kept);
      let sprays = 1.0 - smoothstep(0.5 * CROWN_M / SPRAYS, 2.0 * CROWN_M / SPRAYS, texel_m);
      let fall = select(fallen(sn.keep, q * season.info.w, texel_m), 1.0, sn.keep <= 0.0);
      crowns = mix(crowns, mix(floor_, bare, TWIN_COVER * sprays), fall);
    }
    out += a * (crowns - c.rgb);
    if (sn.buried > 0.0) { out = mix(out, ramp_flat(), a * sn.buried * sn.kept); }
  }
  return out;
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let below = plate_below(v, plate_level(v));
  let near = min(i32(floor(below)), PLATE_CHAIN - 2);
  let share = below - f32(near);
  let q = (v.place.xy + v.local) * v.squares;
  var sn: SeasonNow;
  if (season.info.x > 0.0) { sn = season_now(q); }
  // One call site for both plates: the shader holds the plate's code once, and the loop's count is not known when it is made.
  var colour = vec3f(0.0);
  for (var k = 0; k <= i32(share > 0.0); k++) {
    colour += plate_at(v, near + k, sn, q) * select(1.0 - share, share, k > 0);
  }
  return vec4f(colour * draw.alpha, draw.alpha);
}
