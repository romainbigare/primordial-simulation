// uses: draw.wgsl water.wgsl flame.wgsl noise3.wgsl shower.wgsl meteor_show.wgsl placed.wgsl
// One body falling of the Meteor shower (web/src/air-meteor.ts, meteor.ts), over the clouds: a small white-hot head,
// blurred along its way by its motion, in a glow; behind it a thin, pale ionised streak, and low down, where the air is
// thick, a trail of smoke that widens, thins and drifts with the wind as it ages, soft at its edges (a lit tube of gas);
// its shadow on the ground runs toward where it lands. Its quads are laid along its own lines: instance 0 its shadow's,
// the rest the `TRAIL_PIECES` pieces of its trail and head, each as wide as what shows there.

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
// The trail's smoke is at most `TUBE_MOST` as dense as its middle's mean and is not drawn under `TUBE_LEAST`: it shows
// `TUBE_SEEN` of its widths to each side.
const TUBE_MOST = 1.4; const TUBE_LEAST = 0.002; const TUBE_SEEN = 2.56;
// The glow of the head shows this many head radii about it (e^-r² of `GLOW_HEADS` radii down to `LIGHT_UNSEEN`); the
// wake this many to each side; the streak this many of its widths.
const GLOW_SEEN = 7.5; const WAKE_SEEN = 2.5; const STREAK_SEEN = 3.0;
// The shadow ends this share of the way to the trail's top's, and shows this many of its widths to each side.
const SHADOW_END = 0.6; const SHADOW_SEEN = 2.2;

// The trail's width `age` s after the head passed, the share `f` of its way up, of a head of `rh` m.
fn trail_wide(rh: f32, age: f32, f: f32) -> f32 { return rh * (TRAIL_WIDE.x + TRAIL_WIDE.y * sqrt(age)) * mix(1.0, FAR_THIN, f); }
// The shadow's width the share `sa` of the way along it.
fn shadow_wide(rh: f32, sa: f32) -> f32 { return rh * (TRAIL_WIDE.x + 0.5 * TRAIL_WIDE.y) * (1.0 + 2.0 * sa); }

// The shadow of body `k`'s head and trail at `p` (it lies on the ground, under all): how dark, along the line from the
// head's shadow to the trail's top's.
fn shadow_of(p: vec2f, k: i32) -> f32 {
  let rh = shower.head[k].z;
  let u = shower.head[k].w;
  let sh = shower.shadow[k];
  let seed = i32(shower.tail[k].w);
  let spath = sh.zw - sh.xy;
  let slen = max(length(spath), 1e-3);
  let sa = clamp(dot(p - sh.xy, spath) / (slen * slen), 0.0, 1.0);
  let sd = length(p - sh.xy - sa * spath);
  let swide = shadow_wide(rh, sa);
  let sn = noise(vec2f(sa * slen / (6.0 * rh), sd / swide * 2.0), NOISE_K + 70 + seed % 8).x;
  return TRAIL_SHADOW * clamp(0.75 + 0.6 * sn, 0.0, 1.3) * exp(-sd * sd / (swide * swide)) * (1.0 - ease(0.2, SHADOW_END, sa)) * ease(0.0, 0.15, u) + 0.35 * exp(-sd * sd / (1.5 * rh * rh)) * (1.0 - ease(0.0, 0.05, sa)) * u;
}

// The body falling `k` at `p` but for its shadow: its head in its glow, its trail of smoke, the fire in its wake and its
// ionised streak.
fn falling(p: vec2f, k: i32, e: f32, time: f32) -> Seen {
  var out = Seen(vec3f(0.0), vec4f(0.0));
  let h = shower.head[k];
  let t = shower.tail[k];
  let rh = h.z;
  let u = h.w;
  let path = t.xy - h.xy;
  let len = max(length(path), 1e-3);
  let dir = path / len;
  let side = vec2f(-dir.y, dir.x);
  let seed = i32(t.w);
  let rel = p - h.xy;
  let along = dot(rel, dir);
  let across = dot(rel, side);
  // The head: white-hot, stretched behind along its way, in a glow (the eye's bloom).
  let behind = select(along, along / BLUR_HEADS, along > 0.0);
  let r = length(vec2f(behind, across)) / (CORE_HEADS * rh);
  let glow = length(rel) / (GLOW_HEADS * rh);
  out.light += vec3f(1.0, 0.97, 0.9) * 3.0 * exp(-r * r) + mix(FLASH_RGB, ION_RGB, 0.3) * 0.5 * exp(-glow * glow) * (0.5 + 0.5 * u);
  // A point of the trail: when the head passed it (s ago) and how high it is (a share of the fall's height).
  let f = clamp(along / len, 0.0, 1.0);
  let age = u * t.z * f;
  let high = 1.0 - u * (1.0 - f);
  // The smoke: a tube of gas about the line the head took, drifting with the wind as it ages and widening.
  let drift = shower.wind.xy * age;
  let q = rel - drift;
  let qa = dot(q, dir);
  let qc = dot(q, side);
  let wide = trail_wide(rh, age, f);
  let cell = 2.5 * rh;
  let n = fbm(vec2f(qa / (1.6 * cell), qc / cell) + vec2f(0.0, 0.12 * time), NOISE_K + seed % 64, octaves_of(cell, e));
  let x = qc / wide;
  let tube = exp(-x * x) * clamp(0.55 + 0.75 * n.x, 0.0, TUBE_MOST);
  let low = ease(TRAIL_HIGH.x, TRAIL_HIGH.y, high);
  let ends = ease(-0.3 * rh, 1.2 * rh, qa) * (1.0 - ease(0.8 * len, len, qa));
  let dens = tube * low * ends * exp(-age / TRAIL_S);
  if (dens > TUBE_LEAST) {
    // (Lit as a tube across it, bumped by its billows: its sunward side bright, its far side in its own shade.)
    let nrm = normalize(vec3f(side * clamp(x, -1.0, 1.0) * 0.85 - 0.25 * (n.y * dir / 1.6 + n.z * side), sqrt(max(1.0 - 0.72 * x * x, 0.1))));
    let albedo = mix(TRAIL_RGB, TRAIL_OLD_RGB, ease(0.0, 4.0, age) * 0.7 + 0.3 * (1.0 - low));
    // (A trail wider than a fraction of the view passes about the eye: thin, `TRAIL_NEAR_COVER` of its cover at most.)
    let a = (1.0 - exp(-TRAIL_OPAQUE * dens)) * mix(TRAIL_NEAR_COVER, 1.0, clamp(shower.wind.z / (TRAIL_NEAR * wide), 0.0, 1.0));
    let near_fire = exp(-length(rel) / (1.5 * rh)) * exp(-age / 0.15);
    let rgb = air_light(albedo, nrm) + flame_rgb(0.7) * near_fire * 1.5;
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

struct FallVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // 1: the shadow's quad.
  @location(1) @interpolate(flat) shadow: f32,
}

// The corner of the shadow's quad: about the line from the head's shadow, as far as it shows.
fn shadow_corner(k: i32, i: u32) -> vec2f {
  let rh = shower.head[k].z;
  let sh = shower.shadow[k];
  let spath = sh.zw - sh.xy;
  let slen = max(length(spath), 1e-3);
  let dir = spath / slen;
  let near = SHADOW_SEEN * shadow_wide(rh, 0.0);
  let far = i >= 2u;
  let along = select(-near, SHADOW_END * slen, far);
  let half = select(near, SHADOW_SEEN * shadow_wide(rh, SHADOW_END), far);
  return sh.xy + dir * along + vec2f(-dir.y, dir.x) * select(-half, half, (i & 1u) == 1u);
}

// The corner of piece `piece` of the trail's strip. Its knots lie along the line from the head to the trail's top: one
// behind the glow, one before it, then closer together near the head, where the smoke widens fastest, to the top, and
// one as far past it as the wind carries the smoke. At each knot the strip spans the head's glow or the streak, on the
// straight line, and the smoke, drifted to the side by the wind.
fn trail_corner(k: i32, piece: u32, i: u32, e: f32) -> vec2f {
  let h = shower.head[k];
  let t = shower.tail[k];
  let rh = h.z;
  let u = h.w;
  let path = t.xy - h.xy;
  let len = max(length(path), 1e-3);
  let dir = path / len;
  let side = vec2f(-dir.y, dir.x);
  let drift = shower.wind.xy * u * t.z;
  let glow = GLOW_SEEN * rh;
  let knot = piece + (i >> 1u);
  var along = -glow;
  if (knot == u32(TRAIL_PIECES)) {
    along = max(len + max(dot(drift, dir), 0.0), glow);
  } else if (knot > 0u) {
    let start = sqrt(min(glow / len, 1.0));
    let s = mix(start, 1.0, f32(knot - 1u) / f32(TRAIL_PIECES - 2));
    along = len * s * s;
  }
  let f = clamp(along / len, 0.0, 1.0);
  // (Behind the head the strip is as wide as where the glow ends before it: the smoke widens fastest there.)
  let wf = clamp(max(along, glow) / len, 0.0, 1.0);
  let smoke = TUBE_SEEN * trail_wide(rh, u * t.z * wf, wf);
  let straight = select(max(WAKE_SEEN * rh, STREAK_SEEN * max(STREAK * rh, STREAK_PX * e)), glow, along <= glow * 1.001);
  let mid = dot(drift, side) * f;
  let across = select(min(mid - smoke, -straight), max(mid + smoke, straight), (i & 1u) == 1u);
  return h.xy + dir * along + side * across;
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> FallVertex {
  let k = i32(pick.k.x);
  var m: vec2f;
  if (n == 0u) { m = shadow_corner(k, i); } else { m = trail_corner(k, n - 1u, i, shower.frame.z); }
  let at = spot(m);
  return FallVertex(at.pos, at.px, select(0.0, 1.0, n == 0u));
}

@fragment fn fs(v: FallVertex) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let k = i32(pick.k.x);
  if (v.shadow > 0.5) { return shown(Seen(vec3f(0.0), vec4f(0.0, 0.0, 0.0, shadow_of(pix_local, k))), vec3f(0.0), cover_most()); }
  return shown(falling(pix_local, k, shower.frame.z, shower.frame.w), vec3f(0.0), cover_most());
}
