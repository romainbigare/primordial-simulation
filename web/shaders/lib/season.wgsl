// The season on the plates (web/src/season.ts): a plate is drawn at its version's month without its snow, and each of
// its texels holds, in its colour's alpha byte, what the season changes there. The compose (plates.wgsl) lays the month
// shown over it: it tints the leaves of each kind from the version's month's colour to the month's shown, lays the
// snow, and buries the plants under it, as the cells' snow shown says. So the leaves and the snow change a little at
// every frame, and no plate is drawn again for it.
//
// The byte. 255 (`SEASON_NONE`): the season changes nothing there (liquid, which keeps its own frozen cover as its
// version's cells hold it; the sea beyond the world; a layer's view; the tape's ground, which lays its own snow; a
// plant's wood and a dead tree, whose colour the season does not change). A
// ground texel (under 128): the line of the cells' share its snow comes at (`SNOW_LINES` levels, `snow_line` units),
// and in the lowest bit of each of its colour's three bytes the snow's light there (`SNOW_LIGHTS` levels: the ground's
// colour keeps 7 bits a channel). A plant's leaves (128 to 191): which of the four squares about the texel its plant's kind
// stands in (2 bits) and the kind's column in that square's row of the version's kinds (4 bits: at most 16 kinds a
// square). A texel of the far field's crowns (192 to 207): the share of it they cover (`FIELD_LEVELS` levels). The light
// and the share, smooth over the ground, are laid with an ordered dither of the texel (`dither`), so the four texels a
// read blends hold their mean; the line, whose edge the snow follows, is fine enough to be laid as it is.
const SEASON_NONE = 255u; const SEASON_PLANT = 128u; const SEASON_FIELD = 192u;
// What a texel's byte says (`season_byte`).
const SEASON_IS_NONE = 0; const SEASON_IS_GROUND = 1; const SEASON_IS_PLANT = 2; const SEASON_IS_FIELD = 3;

// Inside a cell its snow lies first where the ground holds it (land_state.wgsl `snow_bares`). The cell's share `s` covers
// where that index lies under `SNOW_SPREAD` ln(s / (1 - s)) (`snow_line`). The ground's index is held softly within
// `SNOW_BARES_MOST` either way, and a snow line is ragged by `SNOW_PATCHY` of the index either way, in patches from
// `SNOW_PATCH_M` down (land_state.wgsl `snow_line_at`), the snow thinning to none over `SNOW_THIN` of that swing at a
// patch's edge (a drift tapers, the ground showing through the thin snow); the line the cells' share draws is held
// within `SNOW_LINE_MOST`, past what those reach, so a share near none or all lies as none or all.
const SNOW_SPREAD = 1.0; const SNOW_BARES_MOST = 3.0; const SNOW_PATCHY = 2.5; const SNOW_PATCH_M = 320.0; const SNOW_THIN = 0.25;
const SNOW_LINE_MOST = SNOW_BARES_MOST + 2.0 * SNOW_PATCHY;
fn snow_line(share: f32) -> f32 {
  let s = clamp(share, 1e-6, 1.0 - 1e-6);
  return clamp(SNOW_SPREAD * log(s / (1.0 - s)), -SNOW_LINE_MOST, SNOW_LINE_MOST);
}

// A ground texel's snow line in `SNOW_LINES` levels over `SNOW_LINE_HELD` either way (a point's line is the cells' line
// at their mean height less the line of its own share, its index and its patches: past `SNOW_LINE_MOST` and a patch's
// swing it is never or always under snow).
const SNOW_LINES = 128u; const SNOW_LINE_HELD = SNOW_LINE_MOST + SNOW_PATCHY;
// The snow's light (`snow_seen`) in `SNOW_LIGHTS` levels from `SNOW_LIGHT_RANGE`.x to .y: from a slope the sky alone
// lights to the top lit one (colour_ground.wgsl `snow_light_at`).
const SNOW_LIGHTS = 8u; const SNOW_LIGHT_RANGE = vec2f(0.3, 1.5);
// The share of a texel the far field's crowns cover, in `FIELD_LEVELS` levels.
const FIELD_LEVELS = 16u;
// A texel is a plant's (a mark's, or the far field's crowns') where they cover at least this share of it, and its kind's
// where its leaves are at least this share of what covers it (its wood is the season's none); the rest are ground.
const LEAF_LEAST = 0.5;
// Snow lies on a crown's lit leaves up to this share of their colour, as much as the crown holds it (closed and in
// leaf: a bare one holds little), in the colour of fresh snow (`SNOW`): on none lit under `SNOW_LIT`.x of its kind's
// mean leaf, on all from .y.
const CROWN_SNOW = 0.8; const SNOW_LIT = vec2f(0.5, 1.2);

// An ordered dither of the texel at `px` (a 2 x 2 Bayer matrix), 0..1: the four texels about a point take the four
// quarters of a level's step.
fn dither(px: vec2f) -> f32 {
  let i = vec2u(px) & vec2u(1u);
  return (f32(2u * i.x + 3u * i.y - 4u * (i.x * i.y)) + 0.5) * 0.25;
}

// `x`, 0..1 over its levels, as one of `n` levels at the texel at `px`.
fn level_of(x: f32, n: u32, px: vec2f) -> u32 { return min(u32(max(x * f32(n - 1u) + dither(px), 0.0)), n - 1u); }

// A ground texel at `px` of colour `rgb` (0..1) whose snow comes where the cells' line passes `line` (`snow_line` units)
// and is lit `light` (`snow_seen`): its colour with the light in its lowest bits, and its byte.
fn ground_texel(rgb: vec3f, line: f32, light: f32, px: vec2f) -> vec4f {
  let l = u32(clamp(round((line / SNOW_LINE_HELD + 1.0) * 0.5 * f32(SNOW_LINES - 1u)), 0.0, f32(SNOW_LINES - 1u)));
  let k = level_of((light - SNOW_LIGHT_RANGE.x) / (SNOW_LIGHT_RANGE.y - SNOW_LIGHT_RANGE.x), SNOW_LIGHTS, px);
  return vec4f(with_bits(rgb, (vec3u(k) >> vec3u(0u, 1u, 2u)) & vec3u(1u)), f32(l) / 255.0);
}
// The colour `rgb` (0..1) with `bits` (0 or 1 each) in the lowest bit of its three bytes.
fn with_bits(rgb: vec3f, bits: vec3u) -> vec3f {
  return vec3f((vec3u(round(clamp(rgb, vec3f(0.0), vec3f(1.0)) * 255.0)) & vec3u(254u)) | bits) / 255.0;
}
// The lowest bit of each of the three bytes of the colour `rgb` (0..1).
fn bits_of(rgb: vec3f) -> vec3u { return vec3u(rgb * 255.0 + 0.5) & vec3u(1u); }
// A texel `c` drawn again in the colour `rgb` (the moving water's light, still.wgsl): what the season keeps in it passes
// through, its byte and, on dry ground, the snow's light in its colour's lowest bits.
fn season_kept(rgb: vec3f, c: vec4f) -> vec4f {
  if (season_byte(c).is != SEASON_IS_GROUND) { return vec4f(rgb, c.a); }
  return vec4f(with_bits(rgb, bits_of(c.rgb)), c.a);
}
// The byte of a texel the season changes nothing of.
fn no_season_byte() -> f32 { return 1.0; }
// The byte of a plant texel whose kind stands in the square `corner` (0 or 1 each way) of the four about it, in column
// `column` of its row.
fn plant_byte(corner: vec2i, column: i32) -> f32 {
  return f32(SEASON_PLANT | (u32(clamp(corner.x, 0, 1) + 2 * clamp(corner.y, 0, 1)) << 4u) | u32(column)) / 255.0;
}
// The byte of a texel at `px` the far field's crowns cover `share` of.
fn field_byte(share: f32, px: vec2f) -> f32 { return f32(SEASON_FIELD | level_of(share, FIELD_LEVELS, px)) / 255.0; }

// What a texel `c` (its colour and byte) says: what it is (`SEASON_IS_NONE` ...); a plant's square among the four about
// it and its column; a ground's line its snow comes at (`snow_line` units) and its light; the share the far field's
// crowns cover.
struct SeasonByte { is: i32, corner: vec2i, column: i32, line: f32, light: f32, share: f32 }
fn season_byte(c: vec4f) -> SeasonByte {
  let b = u32(c.a * 255.0 + 0.5);
  var o = SeasonByte(SEASON_IS_NONE, vec2i(0), 0, 0.0, 1.0, 1.0);
  if (b == SEASON_NONE) { return o; }
  if (b < SEASON_PLANT) {
    o.is = SEASON_IS_GROUND;
    o.line = (f32(b) / f32(SNOW_LINES - 1u) * 2.0 - 1.0) * SNOW_LINE_HELD;
    let bits = bits_of(c.rgb);
    o.light = mix(SNOW_LIGHT_RANGE.x, SNOW_LIGHT_RANGE.y, f32(bits.x | (bits.y << 1u) | (bits.z << 2u)) / f32(SNOW_LIGHTS - 1u));
  } else if (b < SEASON_FIELD) {
    o.is = SEASON_IS_PLANT;
    o.corner = vec2i(i32((b >> 4u) & 1u), i32((b >> 5u) & 1u));
    o.column = i32(b & 15u);
  } else {
    o.is = SEASON_IS_FIELD;
    o.share = f32(b - SEASON_FIELD) / f32(FIELD_LEVELS - 1u);
  }
  return o;
}

// How much of a ground texel whose snow comes at `line` (`SeasonByte`) the cells' snow covers where their share's line
// is `now` (`snow_line`), eased over `edge` either way (`snow_edge`).
fn snow_over(line: f32, now: f32, edge: f32) -> f32 { return smoothstep(-edge, edge, now - line); }

// Fresh snow's reflectance (red, green, blue; about 0.9: Warren 1982, from memory).
const SNOW = vec3f(0.90, 0.92, 0.95);
// The colour of snow lit `light` (the light on flat ground 1) as the map shows it (0..1): fresh snow
// (`SNOW`) cool in the shade and warm in the light (style.wgsl `relief_tint`), in the style (`painted`).
fn snow_seen(light: f32) -> vec3f { return painted(srgb(relief_tint(SNOW, light))); }
