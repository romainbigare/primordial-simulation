// uses: draw.wgsl water.wgsl flame.wgsl noise3.wgsl shower.wgsl blast.wgsl
// The cloud of one landing of the Meteor shower and its shadow on the ground (web/src/brush-meteor.ts, lib/blast.wgsl), drawn
// at a share of the canvas's pixels into a texture of their own that meteor.wgsl reads between its texels: a cloud is soft,
// so it needs no more, and its march is the dearest work of the shower. One draw for each landing, over the landings drawn
// before it, premultiplied and in linear light; a landing in liquid, and one whose cloud has faded, draw nothing.

// Which landing this draw is of (its first member).
struct Pick { k: vec4f }
@group(0) @binding(3) var<uniform> pick: Pick;

// The cloud's shadow on the ground is this dark at its densest.
const SHADOW_DARK = 0.5;
// The fireball's heat cools by e^-(t / `BALL_COOL_S`), s; soot fills it over `SOOT_S` s; the fire on the ground lights
// the cloud from below for e^-(t / `UNDER_LIT_S`), s.
const CLOUD_JITTER_STREAM = 9175; const BALL_COOL_S = 0.8; const SOOT_S = 1.6; const UNDER_LIT_S = 4.0;

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  pix_origin = shower.frame.xy;
  pix_local = shower.corner.xy + v.px * shower.frame.z;
  let e = shower.frame.z;
  let k = i32(pick.k.x);
  let l = landing_of(k);
  let fade = 1.0 - ease(CLOUD_FADE * CLOUD_S, CLOUD_S, l.clock);
  let share = l.thin * fade;
  if (l.wet || share <= 0.0) { return vec4f(0.0); }
  let rel = pix_local - shower.hit[k].xy;
  let b = blast_for(l.rc, l.clock, e, l.seed);
  let shade = blast_shadow(rel, b) * SHADOW_DARK * share;
  // The cloud: a fireball that cools, blackens with soot, and rises into a column under a billowing cap.
  let jitter = unit(vec2i(floor(pix_local / e)), CLOUD_JITTER_STREAM);
  let hot = exp(-l.clock / BALL_COOL_S);
  let soot = ease(0.15, SOOT_S, l.clock);
  let under = exp(-l.clock / UNDER_LIT_S) * ease(0.5, 1.5, l.clock);
  let cloud = blast_march(rel, b, hot, soot, under, l.exposure, jitter) * share;
  return over(cloud, vec4f(0.0, 0.0, 0.0, shade));
}
