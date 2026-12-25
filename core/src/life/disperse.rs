//! Where what disperses lands: it starts at a point drawn evenly over its source cell, moves by a drawn offset and
//! lands in the cell that holds the point it comes to (`moved_to`), so in expectation what lands in a cell is the
//! kernel of the offsets integrated over it from the source's area, at any size of source and target, and the cost
//! does not depend on the cells. The seeds' kernel (`lot`, `cover`) has two scales, a near one and a far one: most
//! lands within tens of metres, a long tail reaches km (Clark et al. 1999), each scale an isotropic Gaussian. The young
//! takers that leave their range have their own offsets (`fauna::leave_jump`).

use crate::rng::Rng;
use crate::World;

/// The cell that one lot of seeds from cell `i` lands in (maybe `i` itself); none where its point is off the map, so it
/// stays in `i`. The draws are from `r`, whose key the caller fixes by stable data.
pub fn lot(w: &World, i: usize, r: &mut Rng) -> Option<usize> {
    let (near, far, mix) = (w.cfg.phys.kernel_near, w.cfg.phys.kernel_far, w.cfg.phys.kernel_far_share);
    let scale = if r.f64() < mix { far } else { near };
    let from = [r.f64(), r.f64()];
    moved_to(w, i, from, [scale * r.normal(), scale * r.normal()])
}

/// The cell that holds the point `by` m east and south of the point of cell `i` at the shares `from` of its sides; none
/// off the map (a globe's rows close on themselves).
pub(crate) fn moved_to(w: &World, i: usize, from: [f64; 2], by: [f64; 2]) -> Option<usize> {
    let leaf = w.map.leaves()[i];
    // The cell's side in leaves of the most depth, and its length east and south, m (on a globe its rows narrow).
    let (side, south) = (leaf.side() as f64, w.map.length(leaf.depth));
    let size = [w.mesh.cells().area()[i] / south, south];
    let corner = leaf.corner();
    let at: [f64; 2] = std::array::from_fn(|a| corner[a] as f64 + side * (from[a] + by[a] / size[a]));
    w.mesh.tree().holding(at[0], at[1])
}
