//! The ground a surge moves (handover.md 11.1): its head scours the low ground by the shore, where it runs deepest over
//! it, and what it took is laid as a sheet of loose ground that is thickest some way inland and thins toward the shore
//! and toward the limit of its run-up, where the flow has dropped what it could carry (Soulsby 1997: a flow carries load
//! as the cube of its speed; Jaffe and Gelfenbaum 2007; Goto and others 2011: the sheet a wave of 2011 laid on the Sendai
//! plain was mostly under 30 cm, its thickest about a metre, and ended short of the limit). What the land does not
//! take the backwash carries out as suspended load, where it settles on the floor of the open liquid. What is
//! scoured is loose ground only, and it goes through the outside node (`take_ground`, `move_ground`) in the amounts it
//! was taken, substance by substance, so no ground is made or lost.

use super::flood::Flooded;
use crate::space::relief::Relief;
use crate::World;
use std::collections::BTreeMap;

/// The rank u (`World::scour`) at which a surge's deposit is thickest: its shape u³ (1 − u) peaks at 3/4.
const DEPOSIT_PEAK: f64 = 0.75;

/// The shape of a surge's deposit over the rank u, 1 at its peak (`DEPOSIT_PEAK`): none on the shore and at the limit.
fn deposit_shape(u: f64) -> f64 {
    let at = |u: f64| u.powi(3) * (1.0 - u);
    (at(u.clamp(0.0, 1.0)) / at(DEPOSIT_PEAK)).max(0.0)
}

impl World {
    /// The ground under a flood's heads `flooded` scoured and laid (`World::flood`). Each flooded sample has a rank u
    /// (`Flooded::rank`: 0 where the flood runs deepest, a surge's shore; 1 at its edge, a surge's limit). It is scoured by `Config::edit_scour` × its head ×
    /// (1 − u) m, no deeper than the loose ground its cell holds lies over it. What that took is laid over the flooded
    /// samples by `deposit_shape` of u, as loose ground of the substances it took (`take_ground`), no thicker than
    /// `Config::edit_deposit_m` at its peak, and on a sample where an earlier wave of the train laid ground L (a surge
    /// of the stroke under way, `World::laid`) the share exp(−L / `edit_deposit_m`) of that: the wave reworks the sheet it runs over and carries most
    /// of its load on (Goto and others 2011: the sheet of a whole wave train is mostly under a metre), so six waves
    /// lay at most about 2 `edit_deposit_m` on one sample. The rest goes out with the backwash, laid on the floor of
    /// the open liquid it reached `offshore` (samples under the planet's level) by its depth there, the deep floor
    /// taking the most; where it reached none (a deluge reaches none), all is laid on the land.
    /// Returns what was laid on each land sample, m, and how deep each it scoured was dug, m.
    pub(super) fn scour(&mut self, flooded: &[&Flooded], offshore: &[usize]) -> (Vec<(usize, f64)>, BTreeMap<usize, f64>) {
        let s = self.terrain_samples();
        let across = s.across;
        let rank = |f: &&Flooded| f.rank;
        let area = self.mesh.cells().area();
        let mut loose: BTreeMap<usize, f64> = BTreeMap::new();
        let cut: Vec<(usize, f64)> = flooded
            .iter()
            .filter_map(|f| {
                let room = *loose.entry(f.cell).or_insert_with(|| self.loose_m3(f.cell) / area[f.cell]);
                let m = (self.cfg.edit_scour * f.head * (1.0 - rank(f))).min(room);
                (m > 0.0).then_some((f.k, -m))
            })
            .collect();
        // (What an earlier wave of the train laid on a sample this one reworks: it lays the less the more lies there, by
        // exp(−laid / `edit_deposit_m`).)
        let reworked =
            |k: usize| (-self.laid.get(&(k as u32)).copied().unwrap_or(0.0) / self.cfg.edit_deposit_m.max(f64::MIN_POSITIVE)).exp();
        let weights: Vec<(usize, f64)> = flooded.iter().map(|f| (f.k, deposit_shape(rank(f)) * reworked(f.k))).collect();
        let whole: f64 = weights.iter().map(|&(k, w)| w * s.area(k)).sum();
        let floor: Vec<(usize, f64)> = offshore.iter().map(|&k| (k, -s.h[k])).filter(|p| p.1 > 0.0).collect();
        let deep: f64 = floor.iter().map(|&(k, d)| d * s.area(k)).sum();
        drop(s);
        let (mut laid, mut dug_m) = (Vec::new(), BTreeMap::new());
        if let Some((mix, dug)) = self.take_ground(&self.cells_of(&cut, across)).filter(|_| whole > 0.0 || deep > 0.0) {
            dug_m = cut.iter().map(|&(k, m)| (k, -m)).collect();
            // (The land takes up to `edit_deposit_m` at the deposit's peak, all where no floor of the open liquid was reached.)
            let most = if deep > 0.0 { self.cfg.edit_deposit_m * whole } else { dug };
            let on_land = if whole > 0.0 { dug.min(most) } else { 0.0 };
            laid = weights.iter().map(|&(k, w)| (k, w * on_land / whole.max(f64::MIN_POSITIVE))).filter(|p| p.1 > 0.0).collect();
            let out: Vec<(usize, f64)> =
                floor.iter().map(|&(k, d)| (k, d * (dug - on_land) / deep.max(f64::MIN_POSITIVE))).filter(|p| p.1 > 0.0).collect();
            self.move_ground_as(&self.cells_of(&laid, across), (1.0, &mix), Relief::lay_built);
            laid.iter().for_each(|&(k, m)| *self.laid.entry(k as u32).or_default() += m);
            self.move_ground_as(&self.cells_of(&out, across), (1.0, &mix), Relief::lay_built);
        }
        (laid, dug_m)
    }
}
