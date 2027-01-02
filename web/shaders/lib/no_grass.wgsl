// The sward without its images (detail.wgsl), for the plants' passes, which draw no sward (cover.wgsl, marks.wgsl).
fn grass_detail(e: f32, straw: f32, reeds: f32, s: f32) -> vec3f { return vec3f(1.0); }
fn flower_heads(local: vec2f, step: f32, bits: u32, petal: vec3f) -> vec4f { return vec4f(0.0); }
fn sward_tufts(c: vec3f, veil: vec3f, e: f32, s: f32, t: Tufts, depth: f32) -> vec4f { return vec4f(veil, s); }
fn blades(e: f32) -> vec2f { return vec2f(1.0, 0.0); }
fn tufts_seen(t: Tufts, e: f32) -> f32 { return 0.0; }
