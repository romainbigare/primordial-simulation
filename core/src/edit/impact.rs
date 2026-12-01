//! An impact crater made by an edit (handover.md 11: a body that strikes the ground from above): a bowl cut under a
//! brush, and the ground it threw out laid about it as a blanket of loose ground that thins away from its rim, so the
//! rim stands raised (a simple crater: Melosh 1989, ch. 7). What the bowl gives is what the blanket takes, substance by
//! substance, through the outside node (`move_ground`), so the books close and no ground is made or lost.

use super::Brush;
use crate::rng::{Purpose, Rng};
use crate::World;

/// The blanket of thrown-out ground reaches this many radii of its bowl from the centre: the continuous ejecta of a
/// simple crater ends about one crater radius past its rim (Melosh 1989, 6.3).
pub const BLANKET_RADII: f64 = 2.5;
/// The blanket thins as the distance from the centre to this power, in bowl radii (McGetchin, Settle and Head 1973:
/// thickness ∝ (r/R)^-3).
const BLANKET_POWER: i32 = -3;
/// A fresh crater's blanket lies in rays (Melosh 1989, 6.3; Shoemaker 1962): between `RAYS_LEAST` and `RAYS_LEAST` +
/// `RAYS_MORE` of them, each `RAY_WIDTH` radians wide (half its thickness at that from its line), as thick on its line
/// as `RAY_GAIN` times the blanket between them. The blanket's volume is the same.
const RAYS_LEAST: usize = 7;
const RAYS_MORE: usize = 6;
const RAY_WIDTH: f64 = 0.12;
const RAY_GAIN: f64 = 4.0;

impl World {
    /// An impact under the brush `b`: its ground cut to a bowl `depth` m deep at its centre, depth × (1 − d²) at a
    /// distance d from it in radii (`move_ground`, the loose ground first, never more than a cell holds), and what the
    /// cut took, by substance, laid as loose ground past the bowl's edge, as thick at a distance x from the centre in
    /// bowl radii as x^`BLANKET_POWER` × (1 − (x / `BLANKET_RADII`)²)², out to `BLANKET_RADII`, thicker on its rays
    /// (`rays`, drawn from the world's seed and the place); then the ground slides
    /// till it stands no steeper than loose ground rests at (`World::slid`), what slid laid as that same loose ground.
    /// The crater is not worn (`World::wear_edits`): it is made in a moment and stands fresh, its rim sharp and its
    /// blanket whole (Melosh 1989, ch. 7); what other edits shaped before it is worn first. Whether any ground moved.
    pub(crate) fn impact(&mut self, b: Brush, depth: f64) -> bool {
        if depth <= 0.0 {
            return false;
        }
        self.wear_edits();
        let across = self.terrain_samples().across;
        let bowl: Vec<(usize, f64)> = self.spanned(b, across).into_iter().map(|(k, d)| (k, -depth * (1.0 - d * d))).collect();
        let cut = self.cells_of(&bowl, across);
        let Some((mix, dug)) = self.take_ground(&cut) else { return false };
        let blanket = Brush { centre: b.centre, radius_m: BLANKET_RADII * b.radius_m };
        let s = self.terrain_samples();
        let rays = self.rays(b);
        let per = (s.across / self.map.w) as f64;
        let way = |k: usize| (((k / across) as f64 + 0.5) / per - b.centre[1]).atan2(((k % across) as f64 + 0.5) / per - b.centre[0]);
        let thick: Vec<(usize, f64)> = self.spanned(blanket, across).into_iter().filter_map(|(k, d)| {
            let x = d * BLANKET_RADII;
            (x >= 1.0).then(|| (k, x.powi(BLANKET_POWER) * super::falloff(d) * rays(way(k))))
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
        self.relief.worn = true;
        true
    }

    /// The rays of the blanket of an impact under the brush `b`: the thickness of its blanket at a bearing (radians) as a
    /// share of what it would be with none, 1 + `RAY_GAIN` e^-(δ/w)² at δ from the nearest ray's line, scaled so its
    /// mean over all bearings is 1; their number and bearings drawn from the world's seed and the place.
    fn rays(&self, b: Brush) -> impl Fn(f64) -> f64 {
        let place = b.centre[0].to_bits() ^ b.centre[1].to_bits().rotate_left(29);
        let mut rng = Rng::new(self.seed, place, 0, Purpose::Edit);
        let lines: Vec<f64> = (0..RAYS_LEAST + rng.below(RAYS_MORE + 1)).map(|_| 2.0 * std::f64::consts::PI * rng.f64()).collect();
        let raw = move |a: f64| {
            let off = |l: &f64| (a - l + std::f64::consts::PI).rem_euclid(2.0 * std::f64::consts::PI) - std::f64::consts::PI;
            1.0 + RAY_GAIN * lines.iter().map(|l| (-(off(l) / RAY_WIDTH).powi(2)).exp()).fold(0.0, f64::max)
        };
        /// The bearings the mean thickness is taken over.
        const MEAN_STEPS: usize = 720;
        let mean = (0..MEAN_STEPS).map(|i| raw(2.0 * std::f64::consts::PI * i as f64 / MEAN_STEPS as f64)).sum::<f64>() / MEAN_STEPS as f64;
        move |a| raw(a) / mean
    }
}
