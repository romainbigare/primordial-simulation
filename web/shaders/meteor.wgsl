// uses: draw.wgsl water.wgsl flame.wgsl splash.wgsl
// The Meteor shower over the map (web/src/brush-meteor.ts, meteor.ts), drawn on a canvas of its own while bodies fall
// or what they left still shows, as a camera in the air sees it. All of it is made here from noise, fixed to the world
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
// Nothing here covers the whole view: the ground always shows through (`COVER_MOST`).

struct Shower {
  // The origin of the draw, m from the map's corner (a whole multiple of 1024), the metres a pixel takes, the time, s.
  frame: vec4f,
  // The world's point under the first pixel, m from the origin; how many bodies fall and how many landed.
  corner: vec4f,
  // The wind, m/s east and south; the height of the view, m.
  wind: vec4f,
  // Of each body falling: where its head is drawn, m from the origin, its radius, m, and the share of its fall done;
  // where the top of its trail is drawn, m from the origin, its whole fall, s, and its own number; where the shadows of
  // its head and of the top of its trail fall on the ground, m from the origin.
  head: array<vec4f, 8>,
  tail: array<vec4f, 8>,
  shadow: array<vec4f, 8>,
  // Of each landing: where, m from the origin, its crater's radius, m, and its age, s; whether in liquid (1) or not
  // (0), how strong what it left still is (0..1), and its own number.
  hit: array<vec4f, 8>,
  state: array<vec4f, 8>,
}
@group(0) @binding(2) var<uniform> shower: Shower;

const NOISE_K = 1301;
// Of all drawn here, no pixel is covered more than this, and than the second in a view inside a blast: the ground
// shows through.
const COVER_MOST = 0.75; const NEAR_MOST = 0.45;
// The light of the sun and of the sky on a cloud lit flat (`LIGHT`, as the map lights flat ground), linear.
const SUN_RGB = vec3f(1.0, 0.96, 0.9); const SKY_RGB = vec3f(0.55, 0.62, 0.75); const SKY_SHARE = 0.35;
// What the clouds reflect, linear: the soot of a fireball, dust, a body's fresh smoke, its old smoke, white spray and steam.
const SOOT_RGB = vec3f(0.035, 0.03, 0.027); const DUST_RGB = vec3f(0.2, 0.16, 0.12); const TRAIL_RGB = vec3f(0.26, 0.24, 0.21);
const TRAIL_OLD_RGB = vec3f(0.36, 0.36, 0.37); const SPRAY_RGB = vec3f(0.8, 0.82, 0.84); const STEAM_RGB = vec3f(0.72, 0.74, 0.77);
// The ionised streak and the flash, linear.
const ION_RGB = vec3f(0.55, 0.75, 1.0); const FLASH_RGB = vec3f(1.0, 0.85, 0.65);

// Octaves of gradient noise at `q` (cells), each twice finer and half as strong, turned from the last, `oct` of them:
// its value (-1..1 about) and its slope (per cell of `q`). No warp and no threshold: billows soft at every size.
const TURN = mat2x2f(1.6, -1.2, 1.2, 1.6);
fn fbm(q: vec2f, k: i32, oct: i32) -> vec3f {
  var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
  var s = vec3f(0.0);
  var a = 0.55;
  for (var i = 0; i < rolled(oct); i++) {
    let n = noise(m * q + vec2f(3.1, 1.7) * f32(i), k + i);
    s += vec3f(a * n.x, a * (transpose(m) * n.yz));
    m = TURN * m;
    a *= 0.5;
  }
  return s;
}

// The octaves that show of noise whose cells are `size` m, seen at `e` m a pixel (the finest no less than 3 pixels), at
// most `OCTAVES_MOST`.
const OCTAVES_MOST = 6;
fn octaves_of(size: f32, e: f32) -> i32 { return clamp(i32(log2(max(size / (3.0 * e), 1.0))) + 1, 1, OCTAVES_MOST); }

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

// Over `under`, premultiplied: `over` (premultiplied) on top.
fn over(top: vec4f, under: vec4f) -> vec4f { return top + (1.0 - top.a) * under; }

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
  out.cover = vec4f(0.0, 0.0, 0.0, TRAIL_SHADOW * exp(-sd * sd / (swide * swide)) * (1.0 - ease(0.2, 0.6, sa)) * ease(0.0, 0.15, u) + 0.35 * exp(-sd * sd / (1.5 * rh * rh)) * (1.0 - ease(0.0, 0.05, sa)) * u);
  let rel = p - h.xy;
  let along = dot(rel, dir);
  let across = dot(rel, side);
  // The head: white-hot, stretched behind along its way, in a glow (the eye's bloom).
  let behind = select(along, along / BLUR_HEADS, along > 0.0);
  let r = length(vec2f(behind, across)) / (CORE_HEADS * rh);
  let glow = length(rel) / (GLOW_HEADS * rh);
  out.light += vec3f(1.0, 0.97, 0.9) * 3.0 * exp(-r * r) + mix(FLASH_RGB, ION_RGB, 0.3) * 0.5 * exp(-glow * glow) * (0.5 + 0.5 * u);
  if (along < -4.0 * rh || along > len + 30.0 * rh || abs(across) > 30.0 * rh + 0.5 * along) { return out; }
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

// The landing `k` on land or in liquid at `p`, seen at `e` m a pixel at time `time`.
// The flash: its light at the strike for e^-(t / `FLASH_S`), a glow `FLASH_RADII` crater radii wide (the bloom over the
// whole view is the Jolt's, jolt.ts).
const FLASH_S = 0.06; const FLASH_RADII = 1.2;
// The shock front: running out this many crater radii a second, seen for this long, s, this wide, radii; the dust it
// kicks up reaches `KICK_RADII` radii and settles over e^-(t / `KICK_S`), s.
const SHOCK_RADII_S = 8.0; const SHOCK_S = 1.2; const SHOCK_WIDE = 0.12; const KICK_RADII = 9.0; const KICK_S = 4.0;
// The fireball: at first this many crater radii, swelling to this many more over e^-(t / `BALL_SWELL_S`); its middle
// rising this many radii over e^-(t / `BALL_RISE_S`); its heat cooling by e^-(t / `BALL_COOL_S`); soot fills it over
// `SOOT_S` s; its billows roll out from its middle by this share of its radius a second; its underside is lit by the fire
// below for e^-(t / `UNDER_LIT_S`), s.
const BALL_R = vec2f(0.8, 2.6); const BALL_SWELL_S = 0.3; const BALL_RISE = 3.0; const BALL_RISE_S = 2.5; const BALL_COOL_S = 0.8;
const SOOT_S = 1.6; const ROLL = 0.12; const UNDER_LIT_S = 5.0;
// The cloud lasts this long, s, thinning out; a view no taller than `NEAR_RADII` crater radii sees it thin faster (the
// camera is in it), down to `NEAR_COVER` of its cover.
const CLOUD_S = 22.0; const NEAR_RADII = 10.0; const NEAR_COVER = 0.3; const NEAR_LIGHT = 0.12;
fn landing(p: vec2f, k: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let c = shower.hit[k];
  let s = shower.state[k];
  let rc = c.z;
  let age = c.w;
  let wet = s.x > 0.5;
  let strong = s.y;
  let seed = i32(s.z);
  let rel = p - c.xy;
  let d = length(rel) / rc;
  // How near the eye stands: a view only a few crater radii tall is in the cloud, which thins faster about it, and
  // whose light is held to `NEAR_LIGHT` of what it is from afar (the eye's exposure).
  let near = clamp(shower.wind.z / (NEAR_RADII * rc), 0.0, 1.0);
  let exposure = mix(NEAR_LIGHT, 1.0, near * near);
  // The flash.
  let size = min(sqrt(rc / 300.0), 1.5);
  out.light += FLASH_RGB * 2.5 * exposure * exp(-age / FLASH_S) * exp(-d / FLASH_RADII) * size * select(1.0, 0.5, wet);
  let thin = mix(NEAR_COVER, 1.0, near) * strong;
  let clock = age * mix(2.5, 1.0, near);
  if (wet) {
    let w = splash(rel, rc, age, seed, e, time);
    out.light += w.light;
    out.cover = w.cover;
    return out;
  }
  // On the ground, under the clouds: the shock front, a thin bright ring of compressed air racing out, a faint dark
  // band behind it, and the dust it kicks up off the ground in a ragged band that lingers and drifts.
  var ground = vec4f(0.0);
  var cloud = vec4f(0.0);
  let front = 1.0 + SHOCK_RADII_S * age;
  let passing = 1.0 - ease(0.0, SHOCK_S, age);
  let ragged = fbm(rel / (0.6 * rc) - shower.wind.xy * clock / (0.6 * rc), NOISE_K + 80 + seed % 16, octaves_of(0.6 * rc, e));
  if (passing > 0.0) {
    let x = (d - front) / SHOCK_WIDE;
    out.light += vec3f(0.85, 0.85, 0.82) * 0.12 * exp(-x * x) * passing;
    ground = vec4f(0.0, 0.0, 0.0, 0.1 * exp(-(x + 1.5) * (x + 1.5)) * passing);
  }
  // (The dust: risen where the front has passed, thickest just behind it, out to `KICK_RADII`, settling over `KICK_S`.)
  let behind = front - d;
  let kick = ease(0.0, 0.6, behind) * exp(-max(behind - 0.6, 0.0) / 1.8) * (1.0 - ease(0.6 * KICK_RADII, KICK_RADII, d))
    * clamp(0.55 + 0.75 * ragged.x, 0.0, 1.3) * exp(-clock / KICK_S) * ease(1.0, 1.6, d);
  if (kick > 0.002) {
    let a = (1.0 - exp(-1.2 * kick)) * thin;
    cloud = vec4f(lit(DUST_RGB, dome_normal(vec2f(0.0), ragged.yz / 0.6, 0.15)) * a, a);
  }
  // The fireball: a blinding white ball that swells fast to many crater radii, rolling and boiling (its billows warped
  // by slower noise, lit from within where they open and in their own shadow in their folds), rising and filling with
  // soot into a towering dark cloud of dust and smoke, its underside lit orange by the fire below for a while, flattening
  // into a cap over a stem as it rises, drifting with the wind.
  let rb = rc * (BALL_R.x + BALL_R.y * (1.0 - exp(-clock / BALL_SWELL_S)) + 0.08 * clock);
  let rise = rc * BALL_RISE * (1.0 - exp(-clock / BALL_RISE_S));
  let mid = vec2f(0.0, -MAP_VIEW.y * rise) + shower.wind.xy * clock;
  let flat = mix(1.0, 0.65, ease(0.8, 4.0, clock));
  let qb = (rel - mid) / vec2f(rb * mix(1.0, 1.25, ease(0.8, 4.0, clock)), rb * flat);
  let rr = length(qb);
  if (rr < 1.9) {
    let cellb = 0.3 * rb;
    let oct = octaves_of(cellb, e);
    // (Rolling: the billows on its top run out from its middle as it rises, and boil.)
    let roll = qb * (1.0 - ROLL * min(clock, 3.0)) * (rb / cellb);
    let warp = fbm(0.5 * roll + vec2f(0.4 * clock, -0.3 * clock), NOISE_K + 31 + seed % 16, max(oct - 2, 1));
    let nb = fbm(roll + 0.5 * vec2f(warp.x, fbm(0.5 * roll + vec2f(5.2, 1.3), NOISE_K + 32 + seed % 16, max(oct - 2, 1)).x) + vec2f(0.0, 0.3 * clock), NOISE_K + 30 + seed % 16, oct);
    let body = 1.0 - rr + 0.4 * nb.x;
    let dens = ease(0.0, 0.6, body);
    if (dens > 0.0) {
      let hot = exp(-clock / BALL_COOL_S);
      // (Inside: hottest in its middle and where its billows open, cooler and sooty in their folds.)
      let heat = hot * (1.7 - 1.2 * rr * rr) + 0.6 * nb.x * exp(-clock / 2.0);
      let soot = ease(0.15, SOOT_S, clock) * (0.55 + 0.45 * ease(-0.3, 0.6, rr - 0.6 * nb.x));
      let fire = clamp(heat, 0.0, 1.3) * (1.0 - 0.9 * soot);
      let nrm = dome_normal(qb, nb.yz * (rb / cellb), 0.25);
      let albedo = mix(SOOT_RGB, DUST_RGB, ease(1.5, 8.0, clock));
      // (Its underside, toward the ground, lit by the fire below while it burns.)
      let under = ease(-0.2, 0.9, qb.y) * exp(-clock / UNDER_LIT_S) * ease(0.5, 1.5, clock);
      let a = clamp(dens * mix(0.85, 1.0, soot), 0.0, 1.0) * thin;
      let rgb = lit(albedo, nrm) + flame_rgb(fire) * fire * 3.0 * exposure + flame_rgb(0.55) * under * 0.5 * (0.6 + 0.4 * nb.x) * exposure;
      cloud = over(vec4f(rgb * a, a), cloud);
    }
  }
  // The stem: from the crater up to the cap, narrower, turbulent, of dust and smoke.
  let zt = -(rel.y - shower.wind.y * clock * 0.5) / (MAP_VIEW.y * rc);
  if (clock > 0.4 && zt > -0.3 && zt < rise / rc) {
    let half = 0.3 * rb / rc + 0.1 * zt;
    let xs = (rel.x - shower.wind.x * clock * clamp(zt * rc / max(rise, 1.0), 0.0, 1.0)) / rc;
    let nst = fbm(vec2f(xs, zt + 0.6 * clock) * 2.5, NOISE_K + 50 + seed % 16, octaves_of(0.4 * rc, e));
    let col = exp(-(xs * xs) / (half * half)) * clamp(0.6 + 0.7 * nst.x, 0.0, 1.3) * ease(0.4, 1.4, clock) * ease(-0.3, 0.2, zt);
    let a = (1.0 - exp(-1.6 * col)) * thin;
    let nrm = normalize(vec3f(clamp(xs / half, -1.0, 1.0) * 0.8 - 0.3 * nst.y, -0.2, 0.6));
    let rgb = lit(mix(SOOT_RGB, DUST_RGB, 0.6), nrm) + flame_rgb(0.6) * exp(-zt / 0.5) * exp(-clock / UNDER_LIT_S) * 0.7 * exposure;
    cloud = over(cloud, vec4f(rgb * a, a));
  }
  // The cloud thins out at the end of its life.
  let fade = 1.0 - ease(0.4 * CLOUD_S, CLOUD_S, clock);
  out.cover = over(cloud * fade, ground);
  return out;
}

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let e = shower.frame.z;
  let time = shower.frame.w;
  var light = vec3f(0.0);
  var cover = vec4f(0.0);
  for (var k = 0; k < rolled(i32(shower.corner.w)); k++) {
    let s = landing(pix_local, k, e, time);
    light = light * (1.0 - s.cover.a) + s.light;
    cover = over(s.cover, cover);
  }
  for (var k = 0; k < rolled(i32(shower.corner.z)); k++) {
    let s = falling(pix_local, k, e, time);
    light = light * (1.0 - s.cover.a) + s.light;
    cover = over(s.cover, cover);
  }
  // In the screen's shares: what covers (its colour over its cover), then the light added on it; held under
  // `COVER_MOST`, light included, so the ground always shows through; under `NEAR_MOST` where the view stands inside
  // a blast (a view no taller than `NEAR_RADII` of a crater's radius).
  var inside = 1.0;
  for (var k = 0; k < rolled(i32(shower.corner.w)); k++) { inside = min(inside, shower.wind.z / (NEAR_RADII * shower.hit[k].z)); }
  let most = mix(NEAR_MOST, COVER_MOST, clamp(inside, 0.0, 1.0));
  let a = min(cover.a, most);
  let base = srgb(cover.rgb / max(cover.a, 1e-4)) * a;
  let glow = min(srgb(light), vec3f(most));
  let shine = min(max(glow.r, max(glow.g, glow.b)), 1.0);
  let alpha = min(a + (1.0 - a) * shine * 0.9, most);
  let rgb = min(base * (1.0 - shine) + glow, vec3f(1.0));
  if (alpha <= 0.0 && dot(rgb, rgb) <= 0.0) { return vec4f(0.0); }
  return vec4f(rgb, alpha);
}
