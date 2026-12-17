// The liquid over the ground (a part of the ground program, land.wgsl `part liquid`: its twin is no_liquid_on.wgsl, which the plates
// with no pond and no flood are drawn with): a flood's sheet over the ground, what it left, and the colour of standing liquid.

// The depth of the sheet a flood stands in over the ground (land_state.wgsl `flood_over`) and what it left (rock_flows.wgsl `flood_at`).
fn sheet_over(at: vec2f, h: f32, slope: f32, e: f32) -> f32 { return flood_over(at, h, slope, e); }
fn sheet_left(at: vec2f) -> vec4f { return flood_at(at); }
