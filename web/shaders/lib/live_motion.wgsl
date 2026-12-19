// Wind for the water at the point in metres from the map corner.
fn wind_at(at: vec2f) -> vec2f { return wind_in(at / land.map.x, between_share()); }
