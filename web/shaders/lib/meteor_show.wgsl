// What the Meteor shower's programs at the screen's pixels share (meteor_fall, meteor_shock, meteor_glow, meteor_splash.wgsl;
// web/src/air-meteor.ts): which thing a draw is of, the light and colours of what they draw, where a vertex stage's point
// lies on the target, and how light and cover become a colour. Light is worked in linear light and the sun is the map's
// own (`LIGHT`, low in the north-west), so a cloud is lit on its north-west side and shaded on its far side.
// The map's angled view draws a point z m above the ground `MAP_VIEW.y` z north of it: a cloud rises up the screen.
// Nothing here covers the whole view: the ground always shows through (`METEOR_COVER_MOST`).

// Which thing this draw is of: the landing's or the body's number.
struct Pick { k: vec4f }
@group(0) @binding(3) var<uniform> pick: Pick;

// What the clouds reflect, linear: dust, a body's fresh smoke, its old smoke, white spray and steam.
const DUST_RGB = vec3f(0.2, 0.16, 0.12); const TRAIL_RGB = vec3f(0.26, 0.24, 0.21);
const TRAIL_OLD_RGB = vec3f(0.36, 0.36, 0.37); const SPRAY_RGB = vec3f(0.8, 0.82, 0.84); const STEAM_RGB = vec3f(0.72, 0.74, 0.77);
// The ionised streak and the flash, linear.
const ION_RGB = vec3f(0.55, 0.75, 1.0); const FLASH_RGB = vec3f(1.0, 0.85, 0.65);
// Light under this, linear, shows as under half a step of the screen's 8 bits (`srgb`'s toe): a quad need not reach it.
const LIGHT_UNSEEN = 1.0 / (510.0 * 12.92 * EXPOSURE);

// The light a cloud of reflectance `albedo` sends back where its surface's normal is `n` (a unit vector, east, south,
// up), linear: the sun's (Lambert, 1 on flat ground) and the sky's.
fn lit(albedo: vec3f, n: vec3f) -> vec3f {
  let sun = clamp(dot(n, LIGHT) / LIGHT.z, 0.0, 2.6);
  return albedo * (SUN_RGB * sun * (1.0 - SKY_SHARE) + SKY_RGB * SKY_SHARE * (0.75 + 0.25 * n.z));
}

// A cloud's normal where it is a dome of radius 1 at `d` (east, south, from its middle) whose surface is bumped by its
// billows' slope `slope` (per radius) by `bumps`.
fn dome_normal(d: vec2f, slope: vec2f, bumps: f32) -> vec3f {
  let dd = d / max(1.0, length(d));
  return normalize(vec3f(dd - bumps * slope, sqrt(max(1.0 - dot(dd, dd), 0.04))));
}

// What one thing drawn gives a pixel: light it gives off (linear, added) and what it covers (premultiplied, linear).
struct Seen { light: vec3f, cover: vec4f }

// A vertex stage's point `m` (m from the draw's origin): its pixel of the target, and where that lies in the clip.
struct Spot { pos: vec4f, px: vec2f }
fn spot(m: vec2f) -> Spot {
  let px = (m - shower.corner.xy) / shower.frame.z;
  return Spot(vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0), px);
}

// The most anything of the shower may cover a pixel: `METEOR_COVER_MOST`, light included, so the ground always shows
// through; `METEOR_NEAR_MOST` where the view stands inside a blast (a view no taller than `NEAR_RADII` of a crater's
// radius).
fn cover_most() -> f32 {
  var inside = 1.0;
  for (var j = 0; j < rolled(i32(shower.corner.w)); j++) { inside = min(inside, shower.wind.z / (NEAR_RADII * shower.hit[j].z)); }
  return mix(METEOR_NEAR_MOST, METEOR_COVER_MOST, clamp(inside, 0.0, 1.0));
}

// The pixel of `seen` held under `most`: what covers (its colour over its cover), then its light added on it, and `hot`,
// light of the ground's own, which no cover takes away. Premultiplied, in the screen's shares.
fn shown(seen: Seen, hot: vec3f, most: f32) -> vec4f {
  let a = min(seen.cover.a, most);
  let base = srgb(seen.cover.rgb / max(seen.cover.a, 1e-4)) * a;
  let glow = min(srgb(seen.light), vec3f(most));
  let shine = min(max(glow.r, max(glow.g, glow.b)), 1.0);
  let alpha = min(a + (1.0 - a) * shine * 0.9, most);
  let rgb = min(base * (1.0 - shine) + glow + srgb(hot), vec3f(1.0));
  if (alpha <= 0.0 && dot(rgb, rgb) <= 0.0) { return vec4f(0.0); }
  return vec4f(rgb, alpha);
}

// Where a vertex stage of the landing's programs puts its quad's corner.
struct Landed { @builtin(position) pos: vec4f, @location(0) px: vec2f }
