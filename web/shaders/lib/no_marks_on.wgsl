// No marks of trails or tools on the ground (marks_on.wgsl), for the plates that hold none: the same functions, each returning what it is given.
// (The dead trees of a patch seen from afar stand where no fire burnt: dead_far.wgsl.)
fn burnt_spot(p: Spot) -> Spot { return dead_far(p, FireAt(), false); }
fn trodden(p: Spot) -> Spot { return p; }
fn blown(p: Spot) -> Spot { return p; }
fn blown_relief(fine: Relief, horizon: f32, e: f32) -> Marked { return Marked(fine, horizon); }
