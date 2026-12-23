// uses: draw.wgsl water.wgsl flame.wgsl noise3.wgsl shower.wgsl blast.wgsl
// The cloud of one landing of the Meteor shower and its shadow on the ground (web/src/air-meteor.ts, lib/blast.wgsl), drawn
// into the soft picture (soft-target.ts) with the other clouds and the smoke: a cloud is soft, so it needs no finer pixel,
// and its march is the dearest work of the shower. One draw for each landing, over the landings drawn before it,
// premultiplied, in the screen's shares; a landing in liquid, and one whose cloud has faded, draw nothing.

// Which landing this draw is of (its first member).
struct Pick { k: vec4f }
@group(0) @binding(3) var<uniform> pick: Pick;

// Of all drawn here, no pixel is covered more than this, and than the second in a view inside a blast (meteor.wgsl holds
// the same).
const COVER_MOST = 0.93; const NEAR_MOST = 0.45;
// The cloud's shadow on the ground is this dark at its densest.
const SHADOW_DARK = 0.5;
// The fireball's heat cools by e^-(t / `BALL_COOL_S`), s; soot fills it over `SOOT_S` s; the fire on the ground lights
// the cloud from below for e^-(t / `UNDER_LIT_S`), s.
const CLOUD_JITTER_STREAM = 9175; const BALL_COOL_S = 0.8; const SOOT_S = 1.6; const UNDER_LIT_S = 4.0;

struct CloudVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) geometry: vec4f,
  @location(2) @interpolate(flat) extra: vec4f,
  @location(3) @interpolate(flat) light: vec4f,
  @location(4) @interpolate(flat) flatness: f32,
}

// Bound both the view ray and the sun ray with the same reach as their rejection tests.
@vertex fn vs(@builtin(vertex_index) i: u32) -> CloudVertex {
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let b = blast_for(l.rc, l.clock, shower.frame.z, l.seed);
  let wind = length(shower.wind.xy) * b.clock * CLOUD_HIGH_WIND;
  let reach = CLOUD_REACH_CAPS * b.rb + b.flare + wind;
  let slant = LIGHT.xy / LIGHT.z * b.zt;
  let lo = min(vec2f(-reach, -reach - MAP_VIEW.y * b.zt), vec2f(-reach) - max(slant, vec2f(0.0)));
  let hi = max(vec2f(reach), vec2f(reach) - min(slant, vec2f(0.0)));
  let centre = (shower.hit[k].xy - shower.corner.xy) / shower.frame.z;
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let px = centre + mix(lo, hi, corner) / shower.frame.z;
  var v: CloudVertex;
  v.pos = vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0);
  v.px = px;
  v.flatness = b.flat;
  v.geometry = vec4f(b.rc, b.rb, b.zc, b.zt);
  v.extra = vec4f(b.flare, b.clock, f32(b.oct), f32(b.seed));
  v.light = vec4f(l.thin * (1.0 - ease(CLOUD_FADE * CLOUD_S, CLOUD_S, l.clock)), l.exposure, exp(-l.clock / BALL_COOL_S), ease(0.15, SOOT_S, l.clock));
  return v;
}

@fragment fn fs(v: CloudVertex) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let e = shower.frame.z;
  let k = i32(pick.k.x);
  let share = v.light.x;
  if (share <= 0.0) { return vec4f(0.0); }
  let rel = pix_local - shower.hit[k].xy;
  let b = Blast(v.geometry.x, v.geometry.y, v.geometry.z, v.geometry.w, v.extra.x, v.extra.y, i32(v.extra.z), i32(v.extra.w), v.flatness);
  let shade = blast_shadow(rel, b) * SHADOW_DARK * share;
  // The cloud: a fireball that cools, blackens with soot, and rises into a column under a billowing cap.
  let jitter = unit(vec2i(floor(pix_local / e)), CLOUD_JITTER_STREAM);
  let hot = v.light.z;
  let soot = v.light.w;
  let under = exp(-b.clock / UNDER_LIT_S) * ease(0.5, 1.5, b.clock);
  let cloud = blast_march(rel, b, hot, soot, under, v.light.y, jitter) * share;
  let cover = over(cloud, vec4f(0.0, 0.0, 0.0, shade));
  let most = mix(NEAR_MOST, COVER_MOST, clamp(shower.wind.z / (NEAR_RADII * b.rc), 0.0, 1.0));
  let a = min(cover.a, most);
  return vec4f(srgb(cover.rgb / max(cover.a, 1e-4)) * a, a);
}
