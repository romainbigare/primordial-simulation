// The page's clock between two frames of the world as the shaders read it (web/src/between.ts holds the contract). The
// live map's uniforms (land.wgsl `Land.between`) carry it: how far the picture stands between the frame before (0) and
// the latest (1), the world's time shown, days, the page's real time, s (kept modulo 4096), and the rows one frame of
// the table takes. A timed layer keeps its frame before and its latest one in one texture (the table, the samples'
// flows and floods: the frame before under the latest, `PREVIOUS_*`) and reads both through these helpers.
// Nothing else computes a share.

// How far the picture stands between the frame before (0) and the latest (1).
fn between_share() -> f32 { return land.between.x; }
// The world's time shown, in days since its start: a thing that moves takes its place from its seed and this.
fn between_world_days() -> f32 { return land.between.y; }
// The page's real time, s, modulo 4096: what loops in real time (a gait) runs on it.
fn between_real_s() -> f32 { return land.between.z; }
// The rows one frame of the table takes: the frame before lies this many rows under the latest.
fn between_table_rows() -> i32 { return i32(land.between.w); }

// An amount between the frames: temperature, ice, depth, level, wetness, a cover's amount.
fn between_amount(prev: vec4f, latest: vec4f) -> vec4f { return mix(prev, latest, between_share()); }

// The time of the share, 0..1, at which a place whose seed is `seed` switches from its label of the frame before to its
// label of the latest (a hash of the seed): places switch at different times, so a change spreads over the gap.
fn between_switch_at(seed: vec2i) -> f32 {
  var v = vec3u(vec2u(seed), 0x9e3779b9u) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z;
  return f32(v.x) * (1.0 / 4294967296.0);
}
// A label, an id or a kind (that cannot blend) between the frames: the frame before's until the place's time, then the
// latest's.
fn between_label(prev: f32, latest: f32, seed: vec2i) -> f32 { return select(prev, latest, between_share() >= between_switch_at(seed)); }
