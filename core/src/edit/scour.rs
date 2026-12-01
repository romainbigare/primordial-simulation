//! The ground a surge moves (handover.md 11.1): its head scours the low ground by the shore, where it runs deepest over
//! it, and what it took is laid on the high ground toward the limit of its run-up, where it slows and drops its load
//! (Soulsby 1997: a flow carries load as the cube of its speed, which falls as the liquid shoals). What is scoured is
//! loose ground only, and it goes through the outside node (`take_ground`, `move_ground`) in the amounts it was taken,
//! substance by substance, so no ground is made or lost.

use super::surge::Flooded;
use crate::World;
use std::collections::BTreeMap;

impl World {
    /// The ground under the surge's heads `flooded` scoured and laid. Each flooded sample has a rank u, its height over
    /// the surface's (1 at the limit of the run-up, 0 on the shore). It is scoured by `Config::edit_scour` × its head ×
    /// (1 − u) m, no deeper than the loose ground its cell holds lies over it; what that took is laid over the flooded
    /// samples by u², as loose ground of the substances it took (`take_ground`): the shore is stripped, and the ground
    /// laid thickest where the flow slows at the limit of the run-up. The samples are then built again over the ground
    /// (`flow::build::reshape`). Returns what was laid on each sample, m.
    pub(super) fn scour(&mut self, flooded: &[&Flooded]) -> Vec<(usize, f64)> {
        let s = self.terrain_samples();
        let across = s.across;
        let rank = |f: &&Flooded| f.h / (f.h + f.head);
        let area = self.mesh.cells().area();
        let mut loose: BTreeMap<usize, f64> = BTreeMap::new();
        let cut: Vec<(usize, f64)> = flooded.iter().filter_map(|f| {
            let room = *loose.entry(f.cell).or_insert_with(|| self.loose_m3(f.cell) / area[f.cell]);
            let m = (self.cfg.edit_scour * f.head * (1.0 - rank(f))).min(room);
            (m > 0.0).then_some((f.k, -m))
        }).collect();
        let weights: Vec<(usize, f64)> = flooded.iter().map(|f| (f.k, rank(f).powi(2))).collect();
        let whole: f64 = weights.iter().map(|&(k, w)| w * s.area(k)).sum();
        drop(s);
        let mut laid = Vec::new();
        if let Some((mix, dug)) = self.take_ground(&self.cells_of(&cut, across)).filter(|_| whole > 0.0) {
            laid = weights.iter().map(|&(k, w)| (k, w * dug / whole)).collect();
            self.move_ground(&self.cells_of(&laid, across), 1.0, &mix);
        }
        crate::flow::build::reshape(self);
        laid
    }
}
