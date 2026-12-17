// The colour of the ground under standing liquid (a part of the ground program, land.wgsl `part liquid`: its twin is no_liquid_colour.wgsl):
// the spot `p`'s (colour.wgsl `under_liquid`).
fn under_standing(p: Spot, g: Ground, lit: f32) -> Shaded { return under_liquid(p, g, lit); }
