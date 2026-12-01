//! An impact crater made by an edit (handover.md 11: a body that strikes the ground from above): a bowl cut under a
//! brush, and the ground it threw out laid about it as a blanket of loose ground that thins away from its rim, so the
//! rim stands raised (a simple crater: Melosh 1989, ch. 7). What the bowl gives is what the blanket takes, substance by
//! substance, through the outside node (`move_ground`), so the books close and no ground is made or lost.

use super::Brush;
use crate::chem::Phase;
use crate::store::{Class, Node};
use crate::World;

/// The blanket of thrown-out ground reaches this many radii of its bowl from the centre: the continuous ejecta of a
/// simple crater ends about one crater radius past its rim (Melosh 1989, 6.3).
pub const BLANKET_RADII: f64 = 2.5;
/// The blanket thins as the distance from the centre to this power, in bowl radii (McGetchin, Settle and Head 1973:
/// thickness ∝ (r/R)^-3).
const BLANKET_POWER: i32 = -3;

impl World {
    /// An impact under the brush `b`: its ground cut to a bowl `depth` m deep at its centre, depth × (1 − d²) at a
    /// distance d from it in radii (`move_ground`, the loose ground first, never more than a cell holds), and what the
    /// cut took, by substance, laid as loose ground past the bowl's edge, as thick at a distance x from the centre in
    /// bowl radii as x^`BLANKET_POWER` × (1 − (x / `BLANKET_RADII`)²)², out to `BLANKET_RADII`; then the ground slides
    /// till it stands no steeper than loose ground rests at (`World::slid`), what slid laid as that same loose ground.
    /// Whether any ground moved.
    pub(crate) fn impact(&mut self, b: Brush, depth: f64) -> bool {
        if depth <= 0.0 {
            return false;
        }
        let across = self.terrain_samples().across;
        let bowl: Vec<(usize, f64)> = self.spanned(b, across).into_iter().map(|(k, d)| (k, -depth * (1.0 - d * d))).collect();
        let cut = self.cells_of(&bowl, across);
        let held = |w: &World| -> Vec<f64> { (0..w.chem.ns()).map(|k| cut.keys().map(|&i| w.stock(Node::ground(i))(k) + w.stock(Node::new(Class::Bed, i))(k)).sum()).collect() };
        let was = held(self);
        if !self.move_ground(&cut, 0.0, &[]) {
            return false;
        }
        // What the cut took, m³ of each substance (as solid): the blanket's mix.
        let mix: Vec<(usize, f64)> = was.iter().zip(held(self)).enumerate().map(|(k, (a, b))| (k, (a - b) * self.chem.molar_volume(k, Phase::Solid))).filter(|&(_, v)| v > 0.0).collect();
        let dug: f64 = mix.iter().map(|p| p.1).sum();
        let blanket = Brush { centre: b.centre, radius_m: BLANKET_RADII * b.radius_m };
        let s = self.terrain_samples();
        let thick: Vec<(usize, f64)> = self.spanned(blanket, across).into_iter().filter_map(|(k, d)| {
            let x = d * BLANKET_RADII;
            (x >= 1.0).then(|| (k, x.powi(BLANKET_POWER) * super::falloff(d)))
        }).collect();
        let whole: f64 = thick.iter().map(|&(k, t)| t * s.area(k)).sum();
        drop(s);
        if whole > 0.0 {
            let laid: Vec<(usize, f64)> = thick.iter().map(|&(k, t)| (k, t * dug / whole)).collect();
            self.move_ground(&self.cells_of(&laid, across), 1.0, &mix);
        }
        let givers: Vec<usize> = bowl.iter().chain(&thick).map(|p| p.0).collect();
        let slid = self.slid(&givers, &givers.iter().map(|&k| (k, 0.0)).collect::<Vec<_>>());
        self.move_ground(&self.cells_of(&slid, across), 1.0, &mix);
        true
    }
}

