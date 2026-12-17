// No liquid over the ground (liquid_on.wgsl), for the plates with no pond and no flood: the same functions, each returning what dry ground has.
fn sheet_over(at: vec2f, h: f32, slope: f32, e: f32) -> f32 { return -NO_LIQUID_M; }
fn sheet_left(at: vec2f) -> vec4f { return vec4f(0.0); }
