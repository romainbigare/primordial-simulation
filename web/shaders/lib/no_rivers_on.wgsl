// No channels on the ground (rivers_on.wgsl), for the plates whose tiles hold none: the same functions, each returning what a point with no channel has.
fn land_channel(at: vec2f, e: f32, lg: LandGround) -> LandChannel { return LandChannel(0.0, 0.0, false, Next(lg.reach, 0.0), vec2f(0.0)); }
fn land_bed(g: Tiled, lc: LandChannel, mouth: f32, e: f32) -> Channel { return Channel(0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0); }
fn rivers_on(out: Spots, lg: LandGround, lc: LandChannel, w: LandWater, shore_over: f32, stones: Stones, at: vec2f, e: f32) -> Spots { return out; }
fn river_colour(p: Spot, g: Ground, flow: vec3f, w: vec2f, down: vec2f, shaped: f32) -> Shaded { return Shaded(g.rgb, 1.0, BARE); }
