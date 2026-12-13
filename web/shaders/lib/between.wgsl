// The page's clock between two frames of the world as the shaders read it (web/src/between.ts holds the contract). The
// live map's uniforms (land.wgsl `Land.between`) carry it: how far the picture stands between the frame before (0) and
// the latest (1), the share in the flows' frames, the page's real time, s (kept modulo 4096), and the rows one frame of
// the table takes. A timed layer keeps its frame before and its latest one in one texture (the table, the samples'
// flows and floods: the frame before under the latest, `PREVIOUS_*`) and reads both through these helpers.
// Nothing else computes a share.

// How far the picture stands between the frame before (0) and the latest (1), in the frames a generation of the version drawn
// holds (the land's table, the cover's table and field, the wind).
fn between_share() -> f32 { return land.between.x; }
// The same, in the frames the flows and the floods hold (turned live when a frame arrives).
fn between_flow_share() -> f32 { return land.between.y; }
// The page's real time, s, modulo 4096: what loops in real time (a gait) runs on it.
fn between_real_s() -> f32 { return land.between.z; }
// The rows one frame of the table takes: the frame before lies this many rows under the latest.
fn between_table_rows() -> i32 { return i32(land.between.w); }

// An amount between the frames: temperature, ice, depth, level, wetness, a cover's amount.
fn between_amount(prev: vec4f, latest: vec4f) -> vec4f { return mix(prev, latest, between_share()); }

// The time of the share, 0..1, at which a place whose seed is `seed` switches from its label of the frame before to its
// label of the latest (a hash of the seed): places switch at different times, so a change spreads over the gap.
const BETWEEN_SWITCH_STREAM = 9173;
fn between_switch_at(seed: vec2i) -> f32 { return unit(seed, BETWEEN_SWITCH_STREAM); }
// A label, an id or a kind (that cannot blend) between the frames: the frame before's until the place's time, then the
// latest's.
fn between_label(prev: f32, latest: f32, seed: vec2i) -> f32 { return select(prev, latest, between_share() >= between_switch_at(seed)); }
