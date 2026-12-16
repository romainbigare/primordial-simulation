//! The genes of a slot as its month reads them, decoded once (`Dna::of`): each is a log10 or a power of 2, and a slot's
//! month reads them in the light reaction, the upkeep, the building and the seeds.

use super::{FIX, FROST, MOIST, NG, REPAIR, STORE, WALLS};
use crate::math::dec;

/// What a slot's genes mean in its month: its capture area per kg of living cover, m²/kg (`cover::leaf_area`); its liquid need and
/// its light capacity per kg of living cover in full leaf, mol/s at `t_cat` (`cover::capacity`; `MOIST`); its store of fuel per kg built, kg/kg (`STORE`); its walls per kg of body
/// matter (`WALLS`); its fixing capacity (`FIX`); its repair and its factor on upkeep (`REPAIR`, `Physics::repair`); its
/// frost gene, K (`FROST`).
#[derive(Clone, Copy, Default)]
pub(super) struct Dna {
    pub(super) leaf: f64,
    pub(super) moist: f64,
    pub(super) light: f64,
    pub(super) store: f64,
    pub(super) walls: f64,
    pub(super) fix: f64,
    pub(super) repair: f64,
    pub(super) mend: f64,
    pub(super) frost: f64,
}

impl Dna {
    /// The genes `g` decoded.
    pub(super) fn of(ph: &crate::Physics, g: &[f32; NG]) -> Dna {
        Dna {
            leaf: super::leaf_area(g),
            moist: dec(g[MOIST]),
            light: super::capacity(ph, g),
            store: dec(g[STORE]),
            walls: dec(g[WALLS]),
            fix: dec(g[FIX]),
            repair: dec(g[REPAIR]),
            mend: ph.repair(g[REPAIR] as f64),
            frost: g[FROST] as f64,
        }
    }
}
