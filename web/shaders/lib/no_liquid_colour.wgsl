// No liquid over the ground (liquid_colour.wgsl), for the plates with no pond and no flood: dry ground's colour.
fn under_standing(p: Spot, g: Ground, lit: f32) -> Shaded { return Shaded(g.rgb * lit, lit, BARE); }
