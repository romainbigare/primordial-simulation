//! The genes of a slot as its month reads them, decoded once (`Dna::of`): each is a log10 or a power of 2, and a slot's
//! month reads them in the light reaction, the upkeep, the building and the seeds.

use super::{FIX, FROST, LEAF, LIGHT, MOIST, NG, REPAIR, STORE, WALLS};
use crate::math::dec;

/// What a slot's genes mean in its month: its capture area per kg of living cover, m²/kg (`LEAF`); its liquid need and
/// its light capacity (`MOIST`, `LIGHT`) and the share of it that its need leaves it (`eff`, `Physics::hydraulic`); its store of fuel per kg built, kg/kg (`STORE`); its walls per kg of body
/// matter (`WALLS`); its fixing capacity (`FIX`); its repair and its factor on upkeep (`REPAIR`, `Physics::repair`); its
/// frost gene, K (`FROST`).
#[derive(Clone, Copy, Default)]
pub(super) struct Dna {
    pub(super) leaf: f64,
    pub(super) moist: f64,
    pub(super) eff: f64,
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
            leaf: dec(g[LEAF]),
            moist: dec(g[MOIST]),
            eff: dec(ph.hydraulic as f32 * g[MOIST]),
            light: dec(g[LIGHT]),
            store: dec(g[STORE]),
            walls: dec(g[WALLS]),
            fix: dec(g[FIX]),
            repair: dec(g[REPAIR]),
            mend: ph.repair(g[REPAIR] as f64),
            frost: g[FROST] as f64,
        }
    }

    /// The light reaction a kg of living cover can run, mol per s, at `pace` of its pace at `t_cat` and activity `act`:
    /// 10^`LIGHT` of a liquid need of 1 (`moist`), times the share of that need its xylem conducts for
    /// (`eff`: xylem that works at lower water potentials conducts less per unit of enzyme; Gleason and others 2016,
    /// pp. 6, 9: no species is both efficient and safe, and the trade-off is weak), times the need and the activity.
    pub(super) fn capacity(&self, pace: f64, act: f64) -> f64 {
        self.light * self.eff * self.moist * pace * act
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Of two kinds of equal upkeep (10^LIGHT x need, `upkeep_rates`), the one of the wetter need stores more where
    /// the ground is wet and the one of the drier need stores more where it is dry; with `hydraulic` 0 the drier is
    /// never worse.
    #[test]
    fn at_equal_upkeep_the_wet_kind_wins_wet_and_the_dry_kind_dry() {
        let kind = |ph: &crate::Physics, moist: f32| {
            let mut g = [0.0f32; NG];
            (g[MOIST], g[LIGHT]) = (moist, -4.0 - moist);
            Dna::of(ph, &g)
        };
        let stores = |d: &Dna, w: f64| d.capacity(1.0, (w / d.moist).clamp(0.0, 1.0));
        let ph = crate::Physics::default();
        let (dry, wet) = (kind(&ph, -1.0), kind(&ph, -0.05));
        assert!(stores(&wet, 1.0) > 2.0 * stores(&dry, 1.0), "wet ground");
        assert!(stores(&dry, 0.05) > 2.0 * stores(&wet, 0.05), "dry ground");
        let free = crate::Physics { hydraulic: 0.0, ..ph };
        let (dry, wet) = (kind(&free, -1.0), kind(&free, -0.05));
        assert!([1.0, 0.5, 0.05].iter().all(|&w| stores(&dry, w) >= stores(&wet, w)), "free: dry never worse");
    }
}
