//! What stands on a cell (`Stand`, `stand`): what life there weighs and catches of the light; Flow reads it.

use crate::cover::{Parts, SLOTS};
use crate::math::one_minus_exp;
use crate::World;

/// What stands on a cell: the cover's part, written at the month's start (`stands`); Flow reads it (`stand`).
#[derive(Clone, Copy, Debug, Default)]
pub struct Stand {
    /// Its mass, kg
    pub mass: f64,
    /// Its capture area, m²
    pub leaf: f64,
    /// Its capture area times the share of the light it absorbs, m², and that times the share set aside for its light
    /// reaction, m²
    pub absorbed: f64,
    pub kept: f64,
    /// The rings of the ground its slots stand on in each patch (`cover::canopy::catch_rings`): each its share of the
    /// cell's ground and the capture area of the slots that stand on it over their shares of it, m²; and how many
    pub rings: [[f64; 2]; SLOTS],
    pub n_rings: usize,
}

impl Stand {
    /// The share of the light reaching the ground of `area` m² it stands on that its leaves catch: of each ring its share times 1 - e^-(that capture area per m² of it), the
    /// light passing down through all the crowns that stand on it (Beer's law, as the cover's own law shares it among
    /// them, `cover::canopy::shade`). None where it holds no capture area.
    pub fn catch(&self, area: f64) -> f64 {
        self.rings[..self.n_rings].iter().map(|&[ring, leaf]| ring * one_minus_exp(leaf / area)).sum()
    }
    /// Its capture area per m² of a cell of `area` m², by which the light its leaves catch (`catch`) is shared out per
    /// m² of capture area: in the precision of `catch`, which is no more than it, so the light per m² of capture area is
    /// no more than the light reaching the ground.
    pub fn canopy(&self, area: f64) -> f64 {
        self.leaf / area
    }
    /// The share of the light reaching its capture area that it absorbs (a share, in single precision).
    pub fn absorb(&self) -> f64 {
        if self.leaf > 0.0 {
            (self.absorbed / self.leaf) as f32 as f64
        } else {
            0.0
        }
    }
    /// The share of the light it absorbs that is set aside for its light reaction (a share, in single precision).
    pub fn keep(&self) -> f64 {
        if self.absorbed > 0.0 {
            (self.kept / self.absorbed) as f32 as f64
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
        Some(p) => crate::par::map_n(n, crate::par::UNCOUNTED, |i| w.life.cells[i].cover.stand(&w.cfg.phys, &w.chem, &p)),
        None => vec![Stand::default(); n],
    };
}
