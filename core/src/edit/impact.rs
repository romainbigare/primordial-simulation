//! An impact crater made by an edit (handover.md 11: a body that strikes the ground from above): a bowl cut under a
//! brush, and the ground it displaced laid about it, so the rim stands raised (a simple crater: Melosh 1989, ch. 7):
//! the ejecta as a blanket of loose ground that thins away from the rim, as thick there as a crater of its size throws it
//! (McGetchin, Settle and Head 1973), and the rest of what the bowl gave (the ground the blow compacts and heaves up at
//! the rim: Pike 1977) as a smooth raised ring about it. What the bowl gives is what they take, substance by substance,
//! through the outside node (`move_ground`), so the books close and no ground is made or lost.

use super::Brush;
use crate::rng::{Purpose, Rng};
use crate::World;

/// The blanket of thrown-out ground reaches this many radii of its bowl from the centre: the continuous ejecta of a
/// simple crater ends about one crater radius past its rim (Melosh 1989, 6.3).
pub const BLANKET_RADII: f64 = 2.5;
/// The blanket thins as the distance from the centre to this power, in bowl radii (McGetchin, Settle and Head 1973:
/// thickness ∝ (r/R)^-3).
const BLANKET_POWER: i32 = -3;
/// The ejecta at the rim of a crater of radius R m lie `RIM_M` × R^`RIM_POWER` m thick (McGetchin, Settle and Head 1973:
/// 0.14 R^0.74 m, about 23 m for a crater 1 km in radius).
const RIM_M: f64 = 0.14;
const RIM_POWER: f64 = 0.74;
/// A fresh crater's blanket lies in rays (Melosh 1989, 6.3; Shoemaker 1962): between `RAYS_LEAST` and `RAYS_LEAST` +
/// `RAYS_MORE` of them, each `RAY_WIDTH` radians wide (half its thickness at that from its line), as thick on its line
/// as `RAY_GAIN` times the blanket between them. Rays come out from the rim: none within `RAYS_FROM` radii of the
/// centre (the blanket there is all but unbroken), whole from `RAYS_FROM` + `RAYS_FADE`, a smooth step between. The
/// blanket's volume is the same.
const RAYS_LEAST: usize = 7;
const RAYS_MORE: usize = 6;
const RAY_WIDTH: f64 = 0.12;
const RAY_GAIN: f64 = 4.0;
const RAYS_FROM: f64 = 1.25;
const RAYS_FADE: f64 = 0.5;

impl World {
    /// An impact under the brush `b`: its ground cut to a bowl `depth` m deep at its centre, depth × (1 − d²) at a
    /// distance d from it in radii (`move_ground`, the loose ground first, never more than a cell holds), and what the
    /// cut took, by substance, laid as loose ground past the bowl's edge, out to `BLANKET_RADII`: the ejecta, at a
    /// distance x from the centre in bowl radii `RIM_M` R^`RIM_POWER` m × x^`BLANKET_POWER` × (1 − (x / `BLANKET_RADII`)²)²
    /// thick (R the bowl's radius, m; no more than the cut gave), thicker on its rays (`rays`, drawn from the world's
    /// seed and the place), and the rest of the cut as a ring raised about the rim, thick as (1 − (x / `BLANKET_RADII`)²)²;
    /// then the ground slides
    /// till it stands no steeper than loose ground rests at (`World::slid`), what slid laid as that same loose ground.
    /// The crater is not worn (`World::wear_edits`): it is made in a moment and stands fresh, its rim sharp and its
    /// blanket whole (Melosh 1989, ch. 7); what other edits shaped before it is worn first. Every taker standing on the
    /// land under the blanket dies, excavated, struck or buried (Melosh 1989, ch. 6 and 7: `slay`, cause `BROKEN`; a blow
    /// over liquid kills none). The logs that lay in the bowl are gone (`take_logs`). Whether any ground moved.
    pub(crate) fn impact(&mut self, b: Brush, depth: f64) -> bool {
        if depth <= 0.0 {
            return false;
        }
        self.wear_edits();
        let blanket = Brush { centre: b.centre, radius_m: BLANKET_RADII * b.radius_m };
        // (The members stand over the land the blow finds: those under the blanket are counted before the crater is cut.)
        let struck = self.land_under(blanket);
        let across = self.terrain_samples().across;
        let bowl: Vec<(usize, f64)> = self.spanned(b, across).into_iter().map(|(k, d)| (k, -depth * (1.0 - d * d))).collect();
        let cut = self.cells_of(&bowl, across);
        let Some((mix, dug)) = self.take_ground(&cut) else { return false };
        self.take_logs(&bowl, across);
        let s = self.terrain_samples();
        let rays = self.rays(b);
        let per = (s.across / self.map.w) as f64;
        let way = |k: usize| (((k / across) as f64 + 0.5) / per - b.centre[1]).atan2(((k % across) as f64 + 0.5) / per - b.centre[0]);
        let rim_m = RIM_M * b.radius_m.powf(RIM_POWER);
        let ring: Vec<(usize, f64, f64)> = self
            .spanned(blanket, across)
            .into_iter()
            .filter(|&(_, d)| d * BLANKET_RADII >= 1.0)
            .map(|(k, d)| {
                let x = d * BLANKET_RADII;
                (k, rim_m * x.powi(BLANKET_POWER) * super::falloff(d) * rays(way(k), x), super::falloff(d))
            })
            .collect();
        let (thrown, heaved): (f64, f64) =
            ring.iter().fold((0.0, 0.0), |(t, h), &(k, ejecta, up)| (t + ejecta * s.area(k), h + up * s.area(k)));
        drop(s);
        // (The ejecta are no more than the cut gave; the rest is heaved up about the rim.)
        let kept = if thrown > 0.0 { (dug / thrown).min(1.0) } else { 0.0 };
        if heaved > 0.0 {
            let rest = dug - kept * thrown;
            let laid: Vec<(usize, f64)> = ring.iter().map(|&(k, ejecta, up)| (k, kept * ejecta + up * rest / heaved)).collect();
            self.move_ground(&self.cells_of(&laid, across), 1.0, &mix);
        }
        let givers: Vec<usize> = bowl.iter().map(|p| p.0).chain(ring.iter().map(|p| p.0)).collect();
        self.slide_as(&givers, &mix, across);
        self.relief.worn = true;
        struck.into_iter().for_each(|(i, share)| self.slay_under(i, (crate::life::BROKEN, b.key()), share));
        true
    }

    /// The rays of the blanket of an impact under the brush `b`: the thickness of its blanket at a bearing (radians) and
    /// a distance x from the centre (bowl radii) as a share of what it would be with none, 1 + g `RAY_GAIN` e^-(δ/w)² at
    /// δ from the nearest ray's line (g the step from none at `RAYS_FROM` to whole `RAYS_FADE` past it), scaled so its
    /// mean over all bearings is 1; their number and bearings drawn from the world's seed and the place.
    fn rays(&self, b: Brush) -> impl Fn(f64, f64) -> f64 {
        let mut rng = Rng::new(self.seed, b.key(), 0, Purpose::Edit);
        let lines: Vec<f64> = (0..RAYS_LEAST + rng.below(RAYS_MORE + 1)).map(|_| 2.0 * std::f64::consts::PI * rng.f64()).collect();
        let ray = move |a: f64| {
            let off = |l: &f64| (a - l + std::f64::consts::PI).rem_euclid(2.0 * std::f64::consts::PI) - std::f64::consts::PI;
            lines.iter().map(|l| (-(off(l) / RAY_WIDTH).powi(2)).exp()).fold(0.0, f64::max)
        };
        /// The bearings the mean thickness is taken over.
        const MEAN_STEPS: usize = 720;
        let mean = (0..MEAN_STEPS).map(|i| ray(2.0 * std::f64::consts::PI * i as f64 / MEAN_STEPS as f64)).sum::<f64>() / MEAN_STEPS as f64;
        move |a, x| {
            let t = ((x - RAYS_FROM) / RAYS_FADE).clamp(0.0, 1.0);
            let gain = RAY_GAIN * t * t * (3.0 - 2.0 * t);
            (1.0 + gain * ray(a)) / (1.0 + gain * mean)
        }
    }
}
