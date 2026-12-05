// The stand-in for programs that draw a still picture of the water (the earth and class views): no time passes and the
// wind is the steady reference wind along `WIND_WAY` (water.wgsl).
fn motion_clock() -> f32 { return 0.0; }
fn wind_at(at: vec2f) -> vec2f { return WIND_M_S * WIND_WAY; }
