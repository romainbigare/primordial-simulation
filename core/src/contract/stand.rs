//! What stands on a cell (`Stand`, `stand`): what life there weighs and catches of the light; Flow reads it.

use crate::cover::{self, Parts};
use crate::World;

/// What stands on a cell: the cover's part, written at the month's start (`stands`); Flow reads it (`stand`).
#[derive(Clone, Copy, Debug, Default)]
pub struct Stand {
    /// Its mass, kg
    pub mass: f64,
    /// Its capture area, m²
    pub leaf: f64,
    /// Shares of incident light intercepted and absorbed, over the cover's ground.
    pub caught: f64,
    pub absorbed: f64,
    /// The share of absorbed light set aside for the reaction.
    pub keep: f32,
}

impl Stand {
    /// Its capture area per m² of a cell of `area` m², by which the light its leaves catch (`Stand::caught`) is shared out per
    /// m² of capture area: in the precision of the intercepted share, which is no more than it, so the light per m² of capture area is
    /// no more than the light reaching the ground.
    pub fn canopy(&self, area: f64) -> f64 {
        self.leaf / area
    }
    /// Add a crown's intercepted and absorbed shares of incident light.
    pub(crate) fn intercept(&mut self, intercepted: f64, absorptance: f64) {
        self.caught += intercepted;
        self.absorbed += intercepted * absorptance;
    }

    /// The fraction of intercepted light that the cover absorbs.
    pub fn absorb(&self) -> f64 {
        if self.caught > 0.0 {
            self.absorbed / self.caught
        } else {
            0.0
        }
    }
}

/// What stands on cell `i` as the month's start found it.
pub fn stand(w: &World, i: usize) -> Stand {
    w.life.stands.get(i).copied().unwrap_or_default()
}

/// What stands on each cell (`Cover::stand`), on the pool.
pub fn stands(w: &mut World) {
    let n = w.mesh.cells().n();
    w.life.stands = match Parts::of(&w.chem) {
        Some(p) => {
            crate::par::map_n(n, crate::par::UNCOUNTED, |i| w.life.cells[i].cover.stand(&w.chem, &w.cfg.phys, &p, cover::ground(w, i)))
        }
        None => vec![Stand::default(); n],
    };
}
