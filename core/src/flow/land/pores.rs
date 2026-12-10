//! The liquid standing in ground nodes and over their pores.

use crate::flow::scratch::Scratch;

/// The share of node `i`'s area that the liquid standing over its pores covers, its own ground under its level
/// (`curve::Curve::wet`), 0..1.
#[inline]
pub(in crate::flow) fn wet_share(s: &Scratch, i: usize) -> f64 {
    s.fill(i).wet(standing(s, i))
}

/// The volume of the liquid that stands on node `i` over what its pores hold, m³.
#[inline]
pub(in crate::flow) fn standing(s: &Scratch, i: usize) -> f64 {
    (s.head[i] - s.pd[i] - s.z[i]).max(0.0) * s.curves[i].area()
}

/// Whether the pores of node `i` (porosity `por`) are full: all its other liquid stands on it. Ground with no pores
/// always is (its head may round a hair under its surface).
#[inline]
pub(in crate::flow) fn filled(s: &Scratch, i: usize, por: f64) -> bool {
    por <= 0.0 || s.head[i] - s.z[i] >= s.pd[i]
}

/// Height of the bottom of the loose ground of node `i` (porosity `por`), m: the depth its pores take as liquid under
/// its soft cover.
#[inline]
pub(in crate::flow) fn bottom(s: &Scratch, i: usize, por: f64) -> f64 {
    s.z[i] - s.cover[i][2] - if por > 0.0 { s.pd[i] / por } else { 0.0 }
}

/// Head of the liquid table of node `i`, m: with pores not full, the bottom of its loose ground plus the depth they
/// fill; else the head that stands.
#[inline]
pub(in crate::flow) fn table(s: &Scratch, i: usize, por: f64) -> f64 {
    if filled(s, i, por) {
        s.head[i] - s.pd[i]
    } else {
        bottom(s, i, por) + (s.head[i] - s.z[i]) / por
    }
}
