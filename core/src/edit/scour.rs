//! The ground a surge moves (handover.md 11.1): its head scours the low ground, where it runs deepest over it, and what
//! it took is laid on the high ground, where it slows and drops its load (Soulsby 1997: a flow carries load as the cube
//! of its speed, which falls as the liquid shoals). What is scoured is loose ground only, and it goes through the
//! outside node (`take_ground`, `move_ground`) in the amounts it was taken, substance by substance, so no ground is
//! made or lost.

use super::{falloff, Brush};
use crate::World;
use std::collections::BTreeMap;

impl World {
    /// The ground under the surge of depth `depth` m at the centre of the brush `b` scoured and laid. Of the covered
    /// land samples (above 0 m), each has a height rank u in the brush, 0 at the lowest, 1 at the highest. A sample is
    /// scoured by `Config::edit_scour` × `depth` × `falloff` × (1 − u) m, no deeper than the loose ground its cell holds
    /// lies over it; what that took is laid over the samples by `falloff` × u, as loose ground of the substances it took
    /// (`take_ground`). The samples are then built again over the ground (`flow::build::reshape`).
    pub(super) fn scour(&mut self, b: Brush, depth: f64) {
        let s = self.terrain_samples();
        let across = s.across;
        let land: Vec<(usize, f64)> = self.spanned(b, across).into_iter().filter(|&(k, _)| s.h[k] > 0.0).collect();
        let (low, high) = land.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &(k, _)| (lo.min(s.h[k]), hi.max(s.h[k])));
        let rank = |k: usize| if high > low { (s.h[k] - low) / (high - low) } else { 0.5 };
        let area = self.mesh.cells().area();
        let mut loose: BTreeMap<usize, f64> = BTreeMap::new();
        let cut: Vec<(usize, f64)> = land.iter().filter_map(|&(k, d)| {
            let i = self.cell_under(self.sample_place(k, across));
            let room = *loose.entry(i).or_insert_with(|| self.loose_m3(i) / area[i]);
            let m = (self.cfg.edit_scour * depth * falloff(d) * (1.0 - rank(k))).min(room);
            (m > 0.0).then_some((k, -m))
        }).collect();
        let weights: Vec<(usize, f64)> = land.iter().map(|&(k, d)| (k, falloff(d) * rank(k))).filter(|w| w.1 > 0.0).collect();
        let whole: f64 = weights.iter().map(|&(k, w)| w * s.area(k)).sum();
        drop(s);
        if let Some((mix, dug)) = self.take_ground(&self.cells_of(&cut, across)).filter(|_| whole > 0.0) {
            let laid: Vec<(usize, f64)> = weights.iter().map(|&(k, w)| (k, w * dug / whole)).collect();
            self.move_ground(&self.cells_of(&laid, across), 1.0, &mix);
        }
        crate::flow::build::reshape(self);
    }
}
