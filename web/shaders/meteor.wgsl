// uses: draw.wgsl water.wgsl flame.wgsl splash.wgsl noise3.wgsl shower.wgsl shock.wgsl ground_window.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl soft_cover.wgsl
// The Meteor shower over the map (web/src/air-meteor.ts, meteor.ts), a layer of the live layer while bodies fall or what
// they left still shows, as a camera in the air sees it: one draw for each landing (under the clouds, hidden behind the
// trees that stand on it) and one for each body falling (over the clouds). All of it is made here from noise, fixed to the world
// (its places in m), so nothing slides as the view moves. Light is worked in linear light and the sun is the map's own
// (`LIGHT`, low in the north-west), so a cloud is lit on its north-west side and shaded on its far side.
// - A body falling: a small white-hot head, blurred along its way by its motion, in a glow; behind it a thin, pale
//   ionised streak, and low down, where the air is thick, a trail of smoke that widens, thins and drifts with the wind
//   as it ages, soft at its edges (a lit tube of gas); its shadow on the ground runs toward where it lands.
// - Where it strikes land: a brief flash; a fireball that swells and rises, its colour the glow of its heat (white,
//   yellow, orange, deep red), soon dark with soot and dust, rolling outward as it rises into a cap over a stem; a skirt
//   of dust running out over the ground; a fast, faint shock front that lightens the ground as it passes. What burns
//   about it, its glowing floor and its smoke are the Fire look's (fire.ts), its crater and blanket the ground's.
// - Where it strikes standing liquid: a crown of spray thrown up and out that falls back, a jet from the middle, a
//   column of steam (lib/splash.wgsl; its rings of waves are the Tsunami's, wave.wgsl).
// The map's angled view draws a point z m above the ground `MAP_VIEW.y` z north of it: a cloud rises up the screen.
// Nothing here covers the whole view: the ground always shows through (`METEOR_COVER_MOST`).

// The ground's fine height (red, green), and the depth of the liquid standing on it (blue), over the window `shower.fine`
// (lib/ground_window.wgsl), where the shock's band reads the land it runs over (`terrain_of`).
@group(0) @binding(7) var fine_tex: texture_2d<f32>;
// Which thing this draw is of: its number, and whether a body falling (1) or a landing (0).
struct Pick { k: vec4f }
@group(0) @binding(3) var<uniform> pick: Pick;

// Of all drawn here, no pixel is covered more than this, and than the second in a view inside a blast: the ground
// shows through.
// What the clouds reflect, linear: the soot of a fireball, dust, a body's fresh smoke, its old smoke, white spray and steam.
const SOOT_RGB = vec3f(0.035, 0.03, 0.027); const DUST_RGB = vec3f(0.2, 0.16, 0.12); const TRAIL_RGB = vec3f(0.26, 0.24, 0.21);
const TRAIL_OLD_RGB = vec3f(0.36, 0.36, 0.37); const SPRAY_RGB = vec3f(0.8, 0.82, 0.84); const STEAM_RGB = vec3f(0.72, 0.74, 0.77);
// The ionised streak and the flash, linear.
const ION_RGB = vec3f(0.55, 0.75, 1.0); const FLASH_RGB = vec3f(1.0, 0.85, 0.65);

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

// The body falling `k` at `p`, seen at `e` m a pixel at time `time`.
// The head: its core this many of its radii across and blurred this many behind; its glow this many radii.
const CORE_HEADS = 0.45; const BLUR_HEADS = 3.0; const GLOW_HEADS = 2.5;
// The ionised streak: this share of the head wide (no less than `STREAK_PX` pixels), fading over this many s.
const STREAK = 0.16; const STREAK_PX = 0.9; const STREAK_S = 0.7;
// The fire behind the head lasts e^-(t / this), s.
const WAKE_S = 0.04;
// The smoke: in the lower part of the fall (under this share of its height, fully under the second); this many head
// radii wide at first and this many more over the square root of its age in s; drawn this much thinner at the top of
// the trail (farther from the eye); thinning over this many s; this opaque.
const TRAIL_HIGH = vec2f(0.95, 0.55); const TRAIL_WIDE = vec2f(4.0, 10.0); const FAR_THIN = 0.5; const TRAIL_S = 9.0; const TRAIL_OPAQUE = 3.0;
// Its shadow on the ground: this dark at its densest.
const TRAIL_SHADOW = 0.28;
// A trail this many of its widths across the view or less is about the eye, and covers down to this share (`falling`).
const TRAIL_NEAR = 12.0; const TRAIL_NEAR_COVER = 0.12;
fn falling(p: vec2f, k: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let h = shower.head[k];
  let t = shower.tail[k];
  let sh = shower.shadow[k];
  let rh = h.z;
  let u = h.w;
  let path = t.xy - h.xy;
  let len = max(length(path), 1e-3);
  let dir = path / len;
  let side = vec2f(-dir.y, dir.x);
  let seed = i32(t.w);
  // The shadow first (it lies on the ground, under all): the line from the head's shadow to the trail's top's.
  let spath = sh.zw - sh.xy;
  let slen = max(length(spath), 1e-3);
  let sa = clamp(dot(p - sh.xy, spath) / (slen * slen), 0.0, 1.0);
  let sd = length(p - sh.xy - sa * spath);
  let swide = rh * (TRAIL_WIDE.x + 0.5 * TRAIL_WIDE.y) * (1.0 + 2.0 * sa);
  let sn = noise(vec2f(sa * slen / (6.0 * rh), sd / swide * 2.0), NOISE_K + 70 + seed % 8).x;
  out.cover = vec4f(0.0, 0.0, 0.0, TRAIL_SHADOW * clamp(0.75 + 0.6 * sn, 0.0, 1.3) * exp(-sd * sd / (swide * swide)) * (1.0 - ease(0.2, 0.6, sa)) * ease(0.0, 0.15, u) + 0.35 * exp(-sd * sd / (1.5 * rh * rh)) * (1.0 - ease(0.0, 0.05, sa)) * u);
  let rel = p - h.xy;
  let along = dot(rel, dir);
  let across = dot(rel, side);
  // The head: white-hot, stretched behind along its way, in a glow (the eye's bloom).
  let behind = select(along, along / BLUR_HEADS, along > 0.0);
  let r = length(vec2f(behind, across)) / (CORE_HEADS * rh);
  let glow = length(rel) / (GLOW_HEADS * rh);
  out.light += vec3f(1.0, 0.97, 0.9) * 3.0 * exp(-r * r) + mix(FLASH_RGB, ION_RGB, 0.3) * 0.5 * exp(-glow * glow) * (0.5 + 0.5 * u);
  if (along < -4.0 * rh || along > len + 30.0 * rh || abs(across) > TRAIL_SIDE_HEADS * rh + TRAIL_SIDE_SHARE * along) { return out; }
  // A point of the trail: when the head passed it (s ago) and how high it is (a share of the fall's height).
  let f = clamp(along / len, 0.0, 1.0);
  let age = u * t.z * f;
  let high = 1.0 - u * (1.0 - f);
  // The smoke: a tube of gas about the line the head took, drifting with the wind as it ages and widening.
  let drift = shower.wind.xy * age;
  let q = rel - drift;
  let qa = dot(q, dir);
  let qc = dot(q, side);
  let wide = rh * (TRAIL_WIDE.x + TRAIL_WIDE.y * sqrt(age)) * mix(1.0, FAR_THIN, f);
  let cell = 2.5 * rh;
  let n = fbm(vec2f(qa / (1.6 * cell), qc / cell) + vec2f(0.0, 0.12 * time), NOISE_K + seed % 64, octaves_of(cell, e));
  let x = qc / wide;
  let tube = exp(-x * x) * clamp(0.55 + 0.75 * n.x, 0.0, 1.4);
  let low = ease(TRAIL_HIGH.x, TRAIL_HIGH.y, high);
  let ends = ease(-0.3 * rh, 1.2 * rh, qa) * (1.0 - ease(0.8 * len, len, qa));
  let dens = tube * low * ends * exp(-age / TRAIL_S);
  if (dens > 0.002) {
    // (Lit as a tube across it, bumped by its billows: its sunward side bright, its far side in its own shade.)
    let nrm = normalize(vec3f(side * clamp(x, -1.0, 1.0) * 0.85 - 0.25 * (n.y * dir / 1.6 + n.z * side), sqrt(max(1.0 - 0.72 * x * x, 0.1))));
    let albedo = mix(TRAIL_RGB, TRAIL_OLD_RGB, ease(0.0, 4.0, age) * 0.7 + 0.3 * (1.0 - low));
    // (A trail wider than a fraction of the view passes about the eye: thin, `TRAIL_NEAR_COVER` of its cover at most.)
    let a = (1.0 - exp(-TRAIL_OPAQUE * dens)) * mix(TRAIL_NEAR_COVER, 1.0, clamp(shower.wind.z / (TRAIL_NEAR * wide), 0.0, 1.0));
    let near_fire = exp(-length(rel) / (1.5 * rh)) * exp(-age / 0.15);
    let rgb = lit(albedo, nrm) + flame_rgb(0.7) * near_fire * 1.5;
    out.cover = over(vec4f(rgb * a, a), out.cover);
  }
  // The fire in the wake right behind the head.
  let wake = exp(-age / WAKE_S) * exp(-across * across / (0.5 * rh * rh)) * ends;
  out.light += flame_rgb(1.0 - 0.6 * min(age / WAKE_S, 1.0)) * wake * 1.6;
  // The ionised streak: thin, pale, slightly blurred, fading as it ages.
  let wi = max(STREAK * rh, STREAK_PX * e);
  out.light += ION_RGB * exp(-across * across / (wi * wi)) * exp(-age / STREAK_S) * (0.25 + 0.75 * ease(0.3, 0.8, high)) * ease(0.0, 0.5 * rh, along) * (1.0 - ease(0.9 * len, len, along)) * 1.1 * min(STREAK * rh / wi, 1.0);
  return out;
}

// The landing `k` on land or in liquid at `p`, seen at `e` m a pixel at time `time`, but for its cloud and the cloud's shadow
// (cloud.wgsl, drawn at fewer pixels).
// The flash: its light at the strike for e^-(t / `FLASH_S`), a glow `FLASH_RADII` crater radii wide (the bloom over the
// whole view is the Jolt's, jolt.ts).
const FLASH_S = 0.06; const FLASH_RADII = 1.2;
// The struck ground is hot from its landing: it glows out to `CRATER_GLOW_RADII` crater radii, brightest along cracks
// `GLOW_CRACK_RADII` wide, from white-yellow cooling in e^-(t / `GLOW_COOL_S`) s to a dull red it keeps till the stroke
// settles (the fire and burnt ground of the map then stand there), and fades with what the landing left.
const GLOW_COOL_S = 4.0; const GLOW_LEAST = 0.35; const GLOW_GAIN = 0.9; const GLOW_CRACK_RADII = 0.12;
fn ground_glow(p: vec2f, k: i32) -> vec3f {
  let l = landing_of(k);
  let rel = p - shower.hit[k].xy;
  if (l.wet || length(rel) >= CRATER_GLOW_RADII * l.rc) { return vec3f(0.0); }
  let crack = 1.0 - abs(noise3(vec3f(rel / (GLOW_CRACK_RADII * l.rc), 0.0), l.seed));
  let edge = 1.0 - ease(0.6 * CRATER_GLOW_RADII, CRATER_GLOW_RADII, length(rel) / l.rc);
  let heat = (GLOW_LEAST + (1.0 - GLOW_LEAST) * exp(-l.age / GLOW_COOL_S)) * edge;
  return flame_rgb(0.2 + 0.5 * heat) * GLOW_GAIN * heat * (0.3 + 0.7 * crack * crack * crack) * shower.state[k].y * l.exposure;
}

fn landing(p: vec2f, k: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let l = landing_of(k);
  let rel = p - shower.hit[k].xy;
  let d = length(rel) / l.rc;
  // The flash.
  let size = min(sqrt(l.rc / 300.0), 1.5);
  out.light += FLASH_RGB * 2.5 * l.exposure * exp(-l.age / FLASH_S) * exp(-d / FLASH_RADII) * size * select(1.0, 0.5, l.wet);
  if (l.wet) {
    let w = splash(rel, l.rc, l.age, l.seed, e, time);
    out.light += w.light;
    out.cover = w.cover;
    return out;
  }
  // On the ground, under the cloud: the shock's band of dust (while it is seen).
  if (l.clock < SHOCK_SEEN_S) {
    let front = shock(rel, l.rc, l.clock, l.seed, e);
    out.light += front.light * l.exposure;
    out.cover = front.cover * l.thin;
  }
  return out;
}

// The land under the shock's band at `rel` (m from the strike) of a crater `rc` m wide, seen at `e` m a pixel, from the ground
// window (lib/shock.wgsl `Terrain`): how steeply the ground there rises away from the strike (`.ridge`, -1..1: the slope
// over `RIDGE_SLOPE`, read over `RIDGE_STEP_M` m or a few pixels toward the strike, the front's side of a ridge faces it), and
// how much of it lies under standing liquid (`.wet`, 0..1: deeper than `WET_DEPTH_M.x` to `.y` m). With no window, flat dry ground.
const RIDGE_STEP_M = 20.0; const RIDGE_SLOPE = 0.35; const WET_DEPTH_M = vec2f(0.3, 2.0);
fn terrain_of(rel: vec2f, rc: f32, e: f32) -> Terrain {
  let at = shower.frame.xy + pix_local;
  let here = fine_at(at, shower.fine);
  if (here.share <= 0.0) { return Terrain(0.0, 0.0); }
  let step = max(RIDGE_STEP_M, 4.0 * e) * normalize(rel + vec2f(1e-4, 0.0));
  let toward = fine_at(at - step, shower.fine);
  let g = fine_ground(here);
  let rise = (g.x - fine_ground(toward).x) / max(length(step), 1e-3);
  return Terrain(here.share * clamp(rise / RIDGE_SLOPE, -1.0, 1.0), here.share * ease(WET_DEPTH_M.x, WET_DEPTH_M.y, g.y));
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let e = shower.frame.z;
  let time = shower.frame.w;
  let k = i32(pick.k.x);
  // In the screen's shares: what covers (its colour over its cover), then the light added on it; held under
  // `METEOR_COVER_MOST`, light included, so the ground always shows through; under `METEOR_NEAR_MOST` where the view stands inside
  // a blast (a view no taller than `NEAR_RADII` of a crater's radius).
  var inside = 1.0;
  for (var j = 0; j < rolled(i32(shower.corner.w)); j++) { inside = min(inside, shower.wind.z / (NEAR_RADII * shower.hit[j].z)); }
  var most = mix(METEOR_NEAR_MOST, METEOR_COVER_MOST, clamp(inside, 0.0, 1.0));
  var seen: Seen;
  // The struck ground's own light: under the clouds, and no cover, so no cap takes it away.
  var hot = vec3f(0.0);
  if (pick.k.y > 0.5) {
    seen = falling(pix_local, k, e, time);
  } else {
    seen = landing(pix_local, k, e, time);
    let open = 1.0 - trees_hide(trees_at(v.px), 0.0);
    seen = Seen(seen.light * open, seen.cover * open);
    hot = ground_glow(pix_local, k) * open;
    most = room_under(v.px, most);
  }
  let a = min(seen.cover.a, most);
  let base = srgb(seen.cover.rgb / max(seen.cover.a, 1e-4)) * a;
  let glow = min(srgb(seen.light), vec3f(most));
  let shine = min(max(glow.r, max(glow.g, glow.b)), 1.0);
  let alpha = min(a + (1.0 - a) * shine * 0.9, most);
  let rgb = min(base * (1.0 - shine) + glow + srgb(hot), vec3f(1.0));
  if (alpha <= 0.0 && dot(rgb, rgb) <= 0.0) { return vec4f(0.0); }
  return vec4f(rgb, alpha);
}
