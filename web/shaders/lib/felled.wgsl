// The trees a flood's course breaks as its front passes (web/src/flood-felling.ts): of each sample of the course's box the
// force its water has pressed the stems there with so far (the core's records, its frame's `push` and `rush`), the way it
// ran when it pressed most, and the share of the trees' crowns over the sample that still stand. A stem breaks where
// min(push, H² rush) passes the most it bears (the core's `edit::reach` and `edit::bound`, which the kinds' table holds
// of each group: mark_kinds.wgsl `bound_plane`), as the core breaks it when the course is laid (`World::press`). The marks lay
// a tree that breaks along the way the water ran (mark_living.wgsl `living_decided`); the field far away loses the crowns that
// broke (cover_field.wgsl `cover_field`). A felled tree tips over, lies a moment, then, where the water stands deeper
// than its trunk is thick, floats off with the current and is lost among the debris (`carried`): nothing of it lies
// there when the course is laid, where the core lays its felled trunks. No course: every tree stands.

// The box of the course's samples (its north-west corner, m from the map's, the samples' side, m, and whether a course
// breaks trees: 1), its width and height, samples, and the course time of the frame, s.
struct Felling {
  box: vec4f,
  size: vec4f,
}
@group(0) @binding(37) var<uniform> felling: Felling;
// Of each sample of the box: push, m⁴/s², rush, m²/s², the way the water ran when it pressed most (radians from east
// towards south) and the share of the trees' crowns over it that stand; below them, of each sample, the course time a
// tree there first broke (s; below 0: none yet) and the water's depth, m, and velocity east and south, m/s, now.
@group(0) @binding(38) var felling_tex: texture_2d<f32>;

// The force at a sample of the box (`q`, its column and row in it): none outside it, where every tree stands.
fn felling_texel(q: vec2i) -> vec4f {
  let n = vec2i(felling.size.xy);
  if (any(q < vec2i(0)) || any(q >= n)) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  return textureLoad(felling_tex, q, 0);
}

// The course time a tree at sample `q` first broke and the water's depth and velocity there now (none outside the box).
fn flow_texel(q: vec2i) -> vec4f {
  let n = vec2i(felling.size.xy);
  if (any(q < vec2i(0)) || any(q >= n)) { return vec4f(-1.0, 0.0, 0.0, 0.0); }
  return textureLoad(felling_tex, q + vec2i(0, n.y), 0);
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

// A felled tree tips over in `FALL_S`, lies `LIE_S`, then floats off with the current, lost among the debris over
// `CARRIED_S` (course s): a few minutes of a wave's run-in, so what it felled is gone before its backwash ends.
const FALL_S = 20.0; const LIE_S = 30.0; const CARRIED_S = 180.0;
// A felled tree whose foot is at `at` (m from the map's corner), its trunk `girth` m thick, now: how far the current has
// carried it, m (at the water's speed, at most `most` m), how much of it is still seen (0..1), and how far it has tipped
// over (0 standing, 1 lying). It floats only where the water stands deeper than its trunk is thick.
struct Carried { far: f32, seen: f32, fall: f32 }
fn carried(at: vec2f, girth: f32, most: f32) -> Carried {
  if (felling.box.w <= 0.0) { return Carried(0.0, 1.0, 1.0); }
  let t = flow_texel(vec2i(round((at - felling.box.xy) / felling.box.z - 0.5)));
  let age = select(felling.size.z - t.x, FALL_S + LIE_S, t.x < 0.0);
  let afloat = max(age - FALL_S - LIE_S, 0.0) * f32(t.y > girth);
  return Carried(min(length(t.zw) * afloat, most), 1.0 - clamp(afloat / CARRIED_S, 0.0, 1.0), sin(0.5 * PI * clamp(age / FALL_S, 0.0, 1.0)));
}
