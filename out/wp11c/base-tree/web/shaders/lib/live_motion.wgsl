// What drives the water's motion in the live map: the page's real time (between.wgsl) and the world's wind
// (motion.wgsl `wind_in`) at a place, blended between the frames of the world like everything else shown.
fn motion_clock() -> f32 { return between_real_s(); }
fn wind_at(at: vec2f) -> vec2f { return wind_in(at / land.map.x, between_share()); }
