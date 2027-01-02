// Plates keep ground snow and its light in a separate texture. At each sampled level the compose
// combines the far crowns in the ground alpha with the near canopy alpha, then mixes the two levels.
// The current season acts once on that mix (web/src/season.ts and plates.wgsl). The snow channels are
//  - the line: the ground's own place in the order in which the cells' snow covers it, as 0..1: 1 where snow lies at the first flake, 0 where it never lies;
//  - the light: the light snow takes there (`snow_seen`), over `SNOW_LIGHT_RANGE`, from a slope the sky alone lights to the top lit one.

// A square's or a point's snow is its **line**: the log-odds of the share of its ground under snow, within
// `SNOW_LINE_MOST` either way (none or all; `snow_share`). Inside a cell its snow lies first where the ground holds it (land_state.wgsl
// `snow_bares`), where that index lies under the line. The ground's index is held softly within `SNOW_BARES_MOST` either
// way, and a snow line is ragged by `SNOW_PATCHY` of the index either way, in patches from `SNOW_PATCH_M` down
// (land_state.wgsl `snow_line_at`), the snow thinning to none over `SNOW_THIN` of that swing at a patch's edge (a drift
// tapers, the ground showing through the thin snow). What is blended between squares is the line, never the share: a
// blend of shares reaches none only at a bare square's centre, where its log-odds falls off a cliff along a straight
// line. The page's copy of the rule is web/src/season.ts.
const SNOW_PATCH_M = 320.0; const SNOW_THIN = 0.25;

// The share of the ground under snow where its line is `line`, and the line of a share, one the other's inverse: the
// logistic of the line, stretched so that it is none at -`SNOW_LINE_MOST` and all at +`SNOW_LINE_MOST` (`SNOW_NONE`:
// the plain logistic at the least line).
const SNOW_NONE = 1.0 / (1.0 + exp(SNOW_LINE_MOST));
fn snow_share(line: f32) -> f32 { return (1.0 / (1.0 + exp(-line)) - SNOW_NONE) / (1.0 - 2.0 * SNOW_NONE); }
fn snow_line(share: f32) -> f32 {
  let p = SNOW_NONE + (1.0 - 2.0 * SNOW_NONE) * share;
  return log(p / (1.0 - p));
}
// The line the frozen cover draws on ground of `ice_m` m of it on average: as much as that depth covers (tanh of it over
// `COVER_ICE_M`, about 3 cm of snow, the depth at which snow hides the ground's roughness: Yang and others 1997,
// cover = tanh(depth / 2.5 z0), z0 = 1 cm). (tanh of a large number overflows in some shaders: past 10 it is 1 to the
// last bit of a 32-bit float.)
fn cover_line(ice_m: f32) -> f32 { return snow_line(tanh(clamp(ice_m / COVER_ICE_M, 0.0, 10.0))); }
// The most the warmth leaves at `t` K where the frozen cover melts at `melt` K (0: not known, all of it): a logistic melt,
// half the ground at the melting point. It is the one melting rule, of the share covered and of the snow's depth.
fn melt_line(t: f32, melt: f32) -> f32 {
  return select(SNOW_LINE_MOST, clamp((melt - t) * SNOW_MELT_LINE, -SNOW_LINE_MOST, SNOW_LINE_MOST), melt > 0.0);
}

// A ground point's snow line is kept over `SNOW_LINE_HELD` either way (a point's line is the cells' line at their mean height less its own line, its
// index and its patches: past `SNOW_LINE_MOST` and a patch's swing it is never or always under snow).
const SNOW_LINE_HELD = SNOW_LINE_MOST + SNOW_PATCHY;
// The snow's light (`snow_seen`) over this range: from a slope the sky alone lights to the top lit one (colour_ground.wgsl `snow_light_at`).
const SNOW_LIGHT_RANGE = vec2f(0.3, 2.2);

// The plate's snow texel (red: the line, green: the light) for a ground point whose snow comes where the cells' line passes `line`, lit `light`.
fn snow_texel(line: f32, light: f32) -> vec4f {
  return vec4f(clamp(0.5 * (1.0 - line / SNOW_LINE_HELD), 0.0, 1.0), clamp((light - SNOW_LIGHT_RANGE.x) / (SNOW_LIGHT_RANGE.y - SNOW_LIGHT_RANGE.x), 0.0, 1.0), 0.0, 1.0);
}
// What a snow texel `t` says (`snow_texel`): the line, and the light.
fn snow_line_of(t: vec4f) -> f32 { return (1.0 - 2.0 * t.x) * SNOW_LINE_HELD; }
fn snow_light_of(t: vec4f) -> f32 { return mix(SNOW_LIGHT_RANGE.x, SNOW_LIGHT_RANGE.y, t.y); }

// How much of a ground point whose snow comes at `line` the cells' snow covers where their line is `now`, eased over `edge` either way.
fn snow_over(line: f32, now: f32, edge: f32) -> f32 { return smoothstep(-edge, edge, now - line); }

// Fresh snow's reflectance (red, green, blue; about 0.9: Warren 1982, from memory).
const SNOW = vec3f(0.96, 0.915, 0.88);
// Snow reaches display white sooner than soil. Compress the top of its lighting range
// before applying the map contrast, preserving the hue of the original illumination.
// This leaves space for crust highlights across both bright shelves and steep faces.
const SNOW_KNEE = 0.58;
const SNOW_HEADROOM = 0.355;
fn snow_tint(light: f32) -> vec3f {
  let above = max(0.0, light - SNOW_KNEE);
  let soft = light - above + above / (1.0 + above / SNOW_HEADROOM);
  return relief_tint(SNOW, light) * (soft / max(1e-5, light));
}
// The colour of snow lit `light` (the light on flat ground 1) as the map shows it (0..1): fresh snow
// (`SNOW`) cool in the shade and warm in the light (style.wgsl `relief_tint`), in the style (`painted`).
fn snow_seen(light: f32) -> vec3f { return painted(srgb(snow_tint(light))); }

// The stream of the noise the leaves fall by (plates.wgsl `fallen`, fall_noise.wgsl).
const LEAF_FALL_STREAM = 490;

// The season's bindings of the compose (web/src/season.ts `Season.binds`): whether the season is laid (1) or not (0: a tape's map, which lays its own snow; no month is published yet), the map's
// squares across and down, and a square's side, m; the dormant brown a crown shows where its leaves fell and no snow lies, in the plates' colour space (web/src/season-mix.ts `storedColour`); and whether
// the map is a globe (1: it repeats east and west), its north and south latitudes in degrees; and the direction of the bark's colour in that space (`bark`.xyz, a unit vector, web/src/season-mix.ts `BARK_DIR`).
struct SeasonShown { info: vec4f, bare: vec4f, globe: vec4f, bark: vec4f, air: vec4f }

// The snow ramp (snow_ramp.wgsl, read by plates.wgsl): a texture of `SNOW_RAMP` + 1 texels across and one row: the colour of snow (`snow_seen`) at the `SNOW_RAMP` lights from
// `SNOW_LIGHT_RANGE`'s least to its most, then, in the last texel, the colour of snow on flat ground (light 1).
// The ramp's texels are bytes (0..1), and a painted colour reaches a little past 0 and 1 (`painted`: its contrast and lift take a clamped 0..1 to about -0.05..1.05), so a colour is
// kept as `(colour - RAMP_LOW) / RAMP_SPAN`: partly eased snow brighter than white then keeps its brightness as it had it worked out for each pixel.
const RAMP_LOW = -0.06; const RAMP_SPAN = 1.15;
