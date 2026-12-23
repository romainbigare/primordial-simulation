//! The layer of remains a flame dries and lights, by depth.

use crate::flame::SORB_HIGHEST;
use crate::units::SIGMA;

/// The layer of remains on the drier ground of a cell: the relative vapour of the air in it at its top and at its
/// bottom, the share of what its ground holds for roots that its ground holds, and its sorption curve's scale and power
/// at its temperature; and the share of the cell's land saturated (`inside::wet_ground`) or under a
/// flood's sheet, where no flame runs.
#[derive(Clone)]
pub(super) struct Layer {
    pub(super) top: f64,
    pub(super) bottom: f64,
    pub(super) wet: f64,
    pub(super) curve: [f64; 2],
    pub(super) awash: f64,
}

/// Steps of halving that find where the liquid of a layer reaches a bound (`Layer::share`): its depth to 2^-40.
pub(super) const HALVINGS: usize = 40;

impl Layer {
    /// The relative vapour at the share `z` of its depth from its top: a straight line from its top to its bottom.
    pub(super) fn h(&self, z: f64) -> f64 {
        self.top + (self.bottom - self.top) * z
    }
    /// What its sorption curve holds at relative vapour `h`, per kg dry (Nelson 2000; `h` at most `SORB_HIGHEST`).
    pub(super) fn sorbed(&self, h: f64) -> f64 {
        self.curve[0] * (-(1.0 - h.min(SORB_HIGHEST)).ln()).powf(self.curve[1])
    }
    /// The share of its load from its top down to where the liquid it holds per kg dry reaches `most`: at the share z of its depth it holds what its curve holds there and, as duff drawing liquid up
    /// from the ground, `hold` × its ground's share × z.
    pub(super) fn share(&self, most: f64, hold: f64) -> f64 {
        let at = |z: f64| self.sorbed(self.h(z)) + hold * self.wet * z;
        if at(1.0) <= most {
            1.0
        } else if at(0.0) >= most {
            0.0
        } else {
            let (mut lo, mut hi) = (0.0, 1.0);
            for _ in 0..HALVINGS {
                let mid = (lo + hi) / 2.0;
                if at(mid) < most {
                    lo = mid
                } else {
                    hi = mid
                }
            }
            lo
        }
    }
}

/// The least load of remains whose flame holds its heat on ground at `t` K, kg a m², where a kg of them burning leaves
/// `net` J once it is lit: a flaming bed at `t_burn` sends σ (T_b⁴ − T⁴) a m² of its top to the open sky for as long
/// as its particles flame (`flame::residence`), and a thinner bed frees less heat than that, so its flame cools and goes
/// out (a flame in fine dead leaves stops spreading under 0.1 to 0.2 kg/m²; Cheney and Sullivan 2008). None burns where
/// a kg frees no more than lighting it takes.
pub(super) fn least(ph: &crate::Physics, t: f64, net: f64) -> f64 {
    let lost = SIGMA * (ph.t_burn.powi(4) - t.powi(4)).max(0.0) * crate::flame::residence(ph);
    if net > 0.0 {
        lost / net
    } else {
        f64::INFINITY
    }
}
