// The trees at the pixel drawn (lib/trees_read.wgsl). A thing is hidden by the trees that stand in front of it, the less
// the higher it is over `OVER_CROWNS_M.x` m and not from `.y` m: it is over their crowns.
var<private> trees_here: Trees;
const OVER_CROWNS_M = vec2f(2.0, 12.0);
fn behind_trees(foot_m: f32, z: f32) -> f32 { return 1.0 - trees_hide(trees_here, foot_m) * (1.0 - ease(OVER_CROWNS_M.x, OVER_CROWNS_M.y, z)); }
