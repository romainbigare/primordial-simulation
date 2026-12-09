//! What lies at one place inside a cell (`at`): its ground and its cover. The one reading of a place for the core and
//! the page; a place is a sample of the cell, numbered row by row from its north-west corner (`World::sample_in`,
//! `PatchGround::of`).

use super::places::{patch_ground, sides};
use crate::World;

/// What lies at a sample of a cell (`at`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct At {
    /// The terrain's sample there (`Samples` index).
    pub sample: usize,
    /// The height of its ground, m (`Samples::h`).
    pub ground_m: f64,
    /// The depth of the liquid standing over its ground, m (`flow::surface_at`; none on land).
    pub liquid_m: f64,
    /// The patch of the cell's cover that lies on it (`PatchGround::of`; the cover itself is `World::life`'s).
    pub patch: u8,
}

/// What lies at sample `p` of cell `i` of `w`, row by row from the cell's north-west corner: of the terrain's samples
/// as last built, the ground and the liquid standing over it (the ponds as Flow holds them), and the patch of the
/// cover there. It finds the cell's patches again (`patch_ground`; with one patch that is quick): a reader of the
/// whole cell takes `patch_ground` once.
pub fn at(w: &World, i: usize, p: usize) -> At {
    let (s, ponds) = (w.terrain_samples(), w.pond_levels());
    let (side, depth) = sides(w, i);
    assert!(p < side * side, "sample {p} lies in the cell's {side} x {side}");
    let sample = s.index(&w.map.leaves()[i].split(depth).nth(p).expect("a sample of the cell"));
    let ground_m = s.h[sample];
    At { sample, ground_m, liquid_m: crate::flow::surface_at(&s, &ponds, sample) - ground_m, patch: patch_ground(w, i).of[p] }
}
