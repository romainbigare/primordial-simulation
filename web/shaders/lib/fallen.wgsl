// The share of the tall plants a flood's course has broken or dug out so far (web/src/flood-fallen.ts: the core's, of each
// sample of the course's box): the marks of those trees stand no more (mark_living.wgsl `living_decided`), the field far
// away loses their crowns (cover_field.wgsl `cover_field`), and their trunks are logs (logs.wgsl). No course: all stand.

// The box of the course's samples: its north-west corner, m from the map's, the samples' side, m, and whether a course
// takes trees (1); then its width and height, samples.
struct Fallen {
  box: vec4f,
  size: vec4f,
}
@group(0) @binding(37) var<uniform> fallen: Fallen;
// Of each sample of the box the share that fell, 0..1.
@group(0) @binding(38) var fallen_tex: texture_2d<f32>;

// The share at a sample of the box (`q`, its column and row in it): none outside it.
fn fallen_texel(q: vec2i) -> f32 {
  if (any(q < vec2i(0)) || any(q >= vec2i(fallen.size.xy))) { return 0.0; }
  return textureLoad(fallen_tex, q, 0).x;
}

// The share at `at`, m from the map's corner, between the samples' centres (so a stand falls along a smooth line, never
// by squares).
fn fallen_at(at: vec2f) -> f32 {
  if (fallen.box.w <= 0.0) { return 0.0; }
  let p = (at - fallen.box.xy) / fallen.box.z - 0.5;
  let q = vec2i(floor(p));
  let f = p - floor(p);
  return mix(mix(fallen_texel(q), fallen_texel(q + vec2i(1, 0)), f.x), mix(fallen_texel(q + vec2i(0, 1)), fallen_texel(q + vec2i(1, 1)), f.x), f.y);
}
