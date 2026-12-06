// The trees a flood's course breaks as its front passes (web/src/flood-felling.ts): of each sample of the course's box the
// force its water has pressed the stems there with so far (the core's records, its frame's `push` and `rush`), the way it
// ran when it pressed most, and the share of the trees' crowns over the sample that still stand. A stem breaks where
// min(push, H² rush) passes the most it bears (the core's `edit::reach` and `edit::bound`, which the kinds' table holds
// of each group: mark.wgsl `bound_plane`), as the core breaks it when the course is laid (`World::press`). The marks lay
// a tree that breaks along the way the water ran (mark.wgsl `living_decided`); the field far away loses the crowns that
// broke (cover_field.wgsl `cover_field`). No course: every tree stands.

// The box of the course's samples (its north-west corner, m from the map's, the samples' side, m, and whether a course
// breaks trees: 1), and its width and height, samples.
struct Felling {
  box: vec4f,
  size: vec4f,
}
@group(0) @binding(37) var<uniform> felling: Felling;
// Of each sample of the box: push, m⁴/s², rush, m²/s², the way the water ran when it pressed most (radians from east
// towards south) and the share of the trees' crowns over it that stand.
@group(0) @binding(38) var felling_tex: texture_2d<f32>;

// The force at a sample of the box (`q`, its column and row in it): none outside it, where every tree stands.
fn felling_texel(q: vec2i) -> vec4f {
  let n = vec2i(felling.size.xy);
  if (any(q < vec2i(0)) || any(q >= n)) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  return textureLoad(felling_tex, q, 0);
}

// The force at `at`, m from the map's corner, between the samples' centres (so a stand breaks along a smooth line, never
// by squares), and the way the water ran there, that of the nearest sample.
struct Force { push: f32, rush: f32, way: vec2f, standing: f32 }
fn force_at(at: vec2f) -> Force {
  if (felling.box.w <= 0.0) { return Force(0.0, 0.0, vec2f(0.0), 1.0); }
  let p = (at - felling.box.xy) / felling.box.z - 0.5;
  let q = vec2i(floor(p));
  let f = p - floor(p);
  let v = mix(mix(felling_texel(q), felling_texel(q + vec2i(1, 0)), f.x), mix(felling_texel(q + vec2i(0, 1)), felling_texel(q + vec2i(1, 1)), f.x), f.y);
  let a = felling_texel(vec2i(round(p))).z;
  return Force(v.x, v.y, vec2f(cos(a), sin(a)), v.w);
}

// Whether the force `f` breaks a stem `height` m tall that bears `bound` m⁴/s² (the core's `edit::reach` over
// `edit::bound`).
fn stem_breaks(f: Force, height: f32, bound: f32) -> bool { return min(f.push, height * height * f.rush) > bound; }
