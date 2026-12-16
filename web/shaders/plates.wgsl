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
// drawn, as the square's kinds, weighted by their crowns, have it. No loop, and no look-up of a texel's kind.

@group(0) @binding(2) var plate_colour: texture_2d_array<f32>;
@group(0) @binding(3) var plate_colour_sampler: sampler;
// The ground's snow of each plate (lib/season.wgsl `snow_texel`), a layer for each slot.
@group(0) @binding(6) var plate_snow: texture_2d_array<f32>;
// The season now (web/src/season.ts `Season.binds`): a texel a square of the map and one more all round (the squares past its edge as the map holds them: east and
// west round a globe), in two layers. The first: the share of the ground the cells' snow covers, how much of the crowns it buries, the share of the version's leaves its
// kinds keep, how much snow its crowns hold. The second: the colour its crowns have taken on since the version (linear, over the luminance of the kinds' colour in the
// version), and that luminance.
@group(0) @binding(7) var season_tex: texture_2d_array<f32>;
// Whether the season is laid (1) or not (0: a tape's map, which lays its own snow; no month is published yet), the map's squares across and down, and a square's side, m;
// the dormant brown a crown shows where its leaves fell and no snow lies (linear, web/src/style.ts `BARE_RGB`); and whether the map is a globe (1: it repeats east and west).
struct SeasonShown { info: vec4f, bare: vec4f, globe: vec4f }
@group(0) @binding(8) var<uniform> season: SeasonShown;

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> PlateCell { return plate_corner(i, n); }

// Snow lies on a crown's lit leaves up to this share of their colour, as much as the crown holds it (closed and in leaf: a bare one holds little), in the colour of
// fresh snow (`SNOW`): on none lit under `SNOW_LIT`.x of its kind's mean leaf, on all from .y.
const CROWN_SNOW = 0.8; const SNOW_LIT = vec2f(0.5, 1.2);
// The width of a crown's sprays of falling leaves as a plate shows them, m: `SPRAYS` across a crown of this width (models.wgsl `model_plant`).
const CROWN_M = 6.0;
const LEAF_FALL_STREAM = 490; const LEAF_FALL_SPREAD = 0.1;

// The season at the point `q` (squares from the map's corner): what the page's texture holds, blended between the squares' centres, as the map's other fields are,
// and the snow's line the share draws (`snow_line`), how much of the map's own colour the point keeps at the world's edge (`edge_kept`), and the colour of snow lying on flat
// ground there (`snow_seen`). It is smooth over the pixel: it is read once for it, not once for each level.
struct SeasonNow { share: f32, line: f32, buried: f32, keep: f32, hold: f32, shift: vec3f, lum: f32, kept: f32, lying: vec3f }
fn season_now(q: vec2f) -> SeasonNow {
  let squares = season.info.yz;
  var at = q;
  if (season.globe.x > 0.0) { at.x = at.x - floor(at.x / squares.x) * squares.x; }
  let uv = (at + 1.0) / (squares + 2.0);
  let a = textureSampleLevel(season_tex, plate_colour_sampler, uv, 0, 0.0);
  let b = textureSampleLevel(season_tex, plate_colour_sampler, uv, 1, 0.0);
  return SeasonNow(a.x, snow_line(a.x), a.y, a.z, a.w, b.xyz, max(b.w, 1e-4), edge_kept(q, squares), snow_seen(1.0));
}

// How much of a texel at `at` (m from the map's corner) has lost its leaves where its kinds keep `keep` of those their version drew: the leaves fall in sprays, as a plant's
// own (stream `LEAF_FALL_STREAM`), each place from its own share of the loss, over `LEAF_FALL_SPREAD` more of it, so about as many fall as the kinds lost, in clumps, none
// at once in a frame, none with no loss and all with all lost. Where the sprays are finer than the texel (`e` m) they average out: the share lost is the loss.
fn fallen(keep: f32, at: vec2f, e: f32) -> f32 {
  let share = 0.5 + 0.5 * noise(at * (SPRAYS / CROWN_M), LEAF_FALL_STREAM).x;
  let clumped = clamp(((1.0 - keep) * (1.0 + LEAF_FALL_SPREAD) - share) / LEAF_FALL_SPREAD, 0.0, 1.0);
  return mix(clumped, 1.0 - keep, smoothstep(0.5 * CROWN_M / SPRAYS, 2.0 * CROWN_M / SPRAYS, e));
}

// The colour of the plate of chain entry `i` of the cell at the pixel (no mip levels: a plate is never shown much smaller) under the season now `sn`, at the point `q`, from the
// plate's colour and its crowns' share `a`, and its snow: the ground's part by the snow over it as far as the cells' line passes its own (`snow_over`), eased over the
// patches the texel does not show (ragged.wgsl `meet_spread`, `SNOW_THIN`) and by the light the snow takes there; the crowns' part by the leaves' change since the version's
// month, as much as they are lit against their kinds' colour (a leaf of the kind's colour becomes the new colour, lit as it was), the snow their crowns hold, the leaves fallen since
// (the ground under a crown: the snow where it lies, else the dormant brown, lit as the leaf was, and over it the crown's bare twigs where a plant's own sprays show) and the
// snow that buries them as deep as it lies against their kinds' height.
fn plate_at(v: PlateCell, i: i32, sn: SeasonNow, q: vec2f) -> vec3f {
  let at = stored(chain_point(v, i));
  let c = textureSampleLevel(plate_colour, plate_colour_sampler, at, i32(chain_slot(v, i) + 0.5), 0.0);
  if (season.info.x <= 0.0) { return c.rgb; }
  let z = textureSampleLevel(plate_snow, plate_colour_sampler, at, i32(chain_snow(v, i) + 0.5), 0.0);
  let texel_m = season.info.w * v.squares / (exp2(-chain_k(v, i)) * f32(PLATE_PX));
  let edge = SNOW_PATCHY * max(meet_spread(texel_m, SNOW_PATCH_M), SNOW_THIN);
  let a = c.a;
  let ground = mix(c.rgb, snow_seen(snow_light_of(z)), snow_over(snow_line_of(z), sn.line, edge) * sn.kept);
  var crowns = c.rgb;
  if (a > 0.0) {
    let drawn = unsrgb(unpainted(c.rgb));
    let lit = dot(drawn, LUMA) / sn.lum;
    var lin = max(drawn + dot(drawn, LUMA) * sn.shift, vec3f(0.0));
    lin = mix(lin, SNOW * lit, CROWN_SNOW * sn.share * sn.hold * sn.keep * smoothstep(SNOW_LIT.x, SNOW_LIT.y, lit) * sn.kept);
    crowns = painted(srgb(lin));
    if (sn.keep < 1.0) {
      let bare = painted(srgb(season.bare.rgb * lit));
      let floor_ = mix(bare, sn.lying, snow_over(0.0, sn.line, edge) * sn.kept);
      let sprays = 1.0 - smoothstep(0.5 * CROWN_M / SPRAYS, 2.0 * CROWN_M / SPRAYS, texel_m);
      crowns = mix(crowns, mix(floor_, bare, TWIN_COVER * sprays), fallen(sn.keep, q * season.info.w, texel_m));
    }
  }
  let out = c.rgb + a * (crowns - c.rgb) + (1.0 - a) * (ground - c.rgb);
  return mix(out, sn.lying, a * sn.buried * sn.kept);
}

@fragment fn fs(v: PlateCell) -> @location(0) vec4f {
  let below = plate_below(v, plate_level(v));
  let near = min(i32(floor(below)), PLATE_CHAIN - 2);
  let share = below - f32(near);
  let q = (v.place.xy + v.local) * v.squares;
  var sn: SeasonNow;
  if (season.info.x > 0.0) { sn = season_now(q); }
  var colour = plate_at(v, near, sn, q);
  if (share > 0.0) { colour = mix(colour, plate_at(v, near + 1, sn, q), share); }
  return vec4f(colour * draw.alpha, draw.alpha);
}
