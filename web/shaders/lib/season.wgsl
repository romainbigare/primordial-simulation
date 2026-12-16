// The season on the plates (web/src/season.ts): a plate is drawn at its version's month without its snow. It holds, beside its colour, two things the
// compose (plates.wgsl) lays the month shown by: in the colour's alpha, the share of the texel the woody plants' crowns cover (the far field's, then the marks laid over it
// by blending, so the union a + d (1 - a)), and in a second texture of its own (the plates' snow array), where the snow comes on its ground and how it is lit there. Both are
// read with filtering, so the compose reads one filtered texel of each for a plate and no loop. The snow's two numbers:
//  - the line: the ground's own place in the order in which the cells' snow covers it (`snow_line`), as 0..1: 1 where snow lies at the first flake, 0 where it never lies;
//  - the light: the light snow takes there (`snow_seen`), over `SNOW_LIGHT_RANGE`, from a slope the sky alone lights to the top lit one.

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

// A ground point's snow line is kept over `SNOW_LINE_HELD` either way (a point's line is the cells' line at their mean height less the line of its own share, its
// index and its patches: past `SNOW_LINE_MOST` and a patch's swing it is never or always under snow).
const SNOW_LINE_HELD = SNOW_LINE_MOST + SNOW_PATCHY;
// The snow's light (`snow_seen`) over this range: from a slope the sky alone lights to the top lit one (colour_ground.wgsl `snow_light_at`).
const SNOW_LIGHT_RANGE = vec2f(0.3, 1.5);

// The plate's snow texel (red: the line, green: the light) for a ground point whose snow comes where the cells' line passes `line` (`snow_line` units), lit `light`.
fn snow_texel(line: f32, light: f32) -> vec4f {
  return vec4f(clamp(0.5 * (1.0 - line / SNOW_LINE_HELD), 0.0, 1.0), clamp((light - SNOW_LIGHT_RANGE.x) / (SNOW_LIGHT_RANGE.y - SNOW_LIGHT_RANGE.x), 0.0, 1.0), 0.0, 1.0);
}
// What a snow texel `t` says (`snow_texel`): the line, and the light.
fn snow_line_of(t: vec4f) -> f32 { return (1.0 - 2.0 * t.x) * SNOW_LINE_HELD; }
fn snow_light_of(t: vec4f) -> f32 { return mix(SNOW_LIGHT_RANGE.x, SNOW_LIGHT_RANGE.y, t.y); }

// How much of a ground point whose snow comes at `line` the cells' snow covers where their share's line is `now` (`snow_line`), eased over `edge` either way.
fn snow_over(line: f32, now: f32, edge: f32) -> f32 { return smoothstep(-edge, edge, now - line); }

// Fresh snow's reflectance (red, green, blue; about 0.9: Warren 1982, from memory).
const SNOW = vec3f(0.90, 0.92, 0.95);
// The colour of snow lit `light` (the light on flat ground 1) as the map shows it (0..1): fresh snow
// (`SNOW`) cool in the shade and warm in the light (style.wgsl `relief_tint`), in the style (`painted`).
fn snow_seen(light: f32) -> vec3f { return painted(srgb(relief_tint(SNOW, light))); }

// The stream of the noise the leaves fall by (plates.wgsl `fallen`, fall_noise.wgsl).
const LEAF_FALL_STREAM = 490;

// The season's bindings of the compose and of the ramp (web/src/season.ts `Season.binds`): whether the season is laid (1) or not (0: a tape's map, which lays its own snow;
// no month is published yet), the map's squares across and down, and a square's side, m; the dormant brown a crown shows where its leaves fell and no snow lies (linear,
// web/src/style.ts `BARE_RGB`); and whether the map is a globe (1: it repeats east and west).
struct SeasonShown { info: vec4f, bare: vec4f, globe: vec4f }

// The snow ramp (snow_ramp.wgsl, read by plates.wgsl): a texture of `SNOW_RAMP` + 1 texels across and two rows. The first row: the colour of snow (`snow_seen`) at the `SNOW_RAMP`
// lights from `SNOW_LIGHT_RANGE`'s least to its most, then, in the last texel, the colour of snow on flat ground (light 1). The second row: the dormant brown of a crown (`bare`)
// lit `lit` times its kind's mean, `lit` from 0 to `bare_lit_most` in steps of a square root (the colour changes fastest in the dark).
// Past `bare_lit_most` every channel of the brown is at white (`srgb` holds it there), so the colour no longer changes.
fn bare_lit_most(bare: vec3f) -> f32 { return 1.0 / (EXPOSURE * max(min(bare.r, min(bare.g, bare.b)), 1e-9)); }
// The ramp's texels are bytes (0..1), and a painted colour reaches a little past 0 and 1 (`painted`: its contrast and lift take a clamped 0..1 to about -0.05..1.05), so a colour is
// kept as `(colour - RAMP_LOW) / RAMP_SPAN`: partly eased snow brighter than white then keeps its brightness as it had it worked out for each pixel.
const RAMP_LOW = -0.06; const RAMP_SPAN = 1.15;
