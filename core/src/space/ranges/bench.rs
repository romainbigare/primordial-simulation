//! A resistant shoulder on one side of a crest, with an occasional sheltered hollow.
//! Distances are in the range's along and across reaches, heights in noise units.
//! The hollow, its rim and its descending passage share one frame. Drainage and wear
//! decide whether it retains liquid.

use super::ease;

/// Bench height range in noise units.
const HEIGHT: [f64; 2] = [0.52, 0.70];
/// Along and across radii of the resistant shoulder, in reaches.
const ALONG: [f64; 2] = [0.76, 1.03];
const ACROSS: [f64; 2] = [0.50, 0.70];
/// Distance of the shoulder centre from the crest, in across reaches.
const OFFSET: [f64; 2] = [0.36, 0.48];
/// Squared elliptical radius at which the shoulder's edge starts falling.
const INNER: f64 = 0.60;
/// Downward tilt in noise units per across reach and retained original relief.
const GRADE: f64 = 0.065;
const ROUGHNESS: f64 = 0.12;
/// Centre and radii of a lower tread in shoulder reaches, and fraction of main height.
const SECONDARY: [f64; 3] = [0.83, 0.55, 0.25];
const TREAD_HEIGHT: [f64; 2] = [0.64, 0.85];
/// Fraction of shoulders receiving a hollow and its displacement along the crest.
const HOLLOW_SHARE: f64 = 0.56;
const HOLLOW_ALONG: [f64; 2] = [-0.35, 0.35];
/// Hollow radii, excavation depth, and enclosing rim height, in reaches or noise units.
const HOLLOW_RADII: [f64; 2] = [0.19, 0.15];
const HOLLOW_DEPTH: [f64; 2] = [0.09, 0.18];
const RIM_HEIGHT: f64 = 0.045;
/// Side-to-side variation in rim height, and fraction of a radius for fading the centre.
const RIM_ASYMMETRY: f64 = 0.22;
const CORE_RADIUS: f64 = 0.20;
/// Fraction of an outward radius over which the spill notch opens.
const NOTCH_START: f64 = 0.70;
/// Interior placement and extra excavation for a high-rim basin.
const HIGH_RIM_OFFSET: f64 = 0.65;
const HIGH_RIM_DEPTH: f64 = 1.7;
/// Rim thickness in hollow radii and saddle width along the hollow in reaches.
pub(super) const RIM_WIDTH: f64 = 0.24;
const SADDLE_WIDTH: f64 = 0.055;
/// Passage starts within the rim and continues into the falling outer shoulder.
const PASS_START: f64 = 0.65;
/// Passage grade in noise units per across reach and blend width in reaches.
const PASS_GRADE: f64 = 0.11;
const PASS_WIDTH: f64 = 0.10;

pub(super) struct Bench {
    side: f64,
    height: f64,
    along: f64,
    across: f64,
    offset: f64,
    tread: f64,
    hollow: Option<(f64, f64)>,
    high_rim_scale: Option<f64>,
}

impl Bench {
    pub(super) fn new(draw: &mut impl FnMut([f64; 2]) -> f64, side: f64, high_rim_scale: Option<f64>) -> Self {
        let height = draw(HEIGHT);
        let along = draw(ALONG);
        let across = draw(ACROSS);
        let offset = draw(OFFSET) * if high_rim_scale.is_some() { HIGH_RIM_OFFSET } else { 1.0 };
        let hollow = (draw([0.0, 1.0]) < HOLLOW_SHARE).then(|| (draw(HOLLOW_ALONG), draw(HOLLOW_DEPTH)));
        let tread = draw(TREAD_HEIGHT);
        let hollow = if high_rim_scale.is_some() && hollow.is_none() { Some((draw(HOLLOW_ALONG), draw(HOLLOW_DEPTH))) } else { hollow };
        Self { side, height, along, across, offset, tread, hollow, high_rim_scale }
    }

    /// A shoulder needs the support of the block around it. Compare positions on the
    /// existing coarse grid, keeping its drawn position when equally well supported.
    pub(super) fn seat(&mut self, sites: &[([f64; 2], f64)]) {
        let Some((at, depth)) = self.hollow else { return };
        let scale = self.high_rim_scale.unwrap_or(1.0);
        let [a, b] = HOLLOW_RADII.map(|r| r * scale);
        // Include ground just beyond the ends of the hollow and below its sill.
        const MARGIN: f64 = 1.4;
        let support = |x: f64, y: f64| {
            let mut total = 0.0;
            let mut sum = 0.0;
            for &([u, v], share) in sites {
                let r2 = ((x - u) / a).powi(2) + ((y - v) / b).powi(2);
                let weight = (1.0 - r2 / MARGIN.powi(2)).max(0.0);
                total += weight;
                sum += share * share * weight;
            }
            // A single isolated sample is weak evidence for a whole basin.
            sum / total.max(2.0)
        };
        let mut best = support(at, self.offset * self.side);
        // Anchor the along position to the extent of the shoulder. A high rim can
        // surround either flank, a smaller hollow stays on the side away from the spine.
        let mut centre = [at, self.offset * self.side];
        for along in [at, 0.0, HOLLOW_ALONG[0], HOLLOW_ALONG[1], 0.5 * at] {
            for across in [self.offset, self.offset * HIGH_RIM_OFFSET] {
                for sign in [self.side, -self.side] {
                    if sign != self.side && self.high_rim_scale.is_none() {
                        continue;
                    }
                    let score = support(along, across * sign);
                    if score > best {
                        centre = [along, across * sign];
                        best = score;
                    }
                }
            }
        }
        self.hollow = Some((centre[0], depth));
        self.offset = centre[1].abs();
        self.side = centre[1].signum();
    }

    /// Height change, exposure of the resistant layer and weight of a high encircling crest.
    pub(super) fn height(&self, [x, y]: [f64; 2], base: f64, high: impl FnOnce([f64; 2], f64) -> f64) -> (f64, f64, f64) {
        let u = self.side * y;
        let off = u - self.offset;
        let radius = (x / self.along).powi(2) + (off / self.across).powi(2);
        let main = 1.0 - ease(radius, [INNER, 1.0]);
        let secondary_radius = (x / SECONDARY[1]).powi(2) + ((u - SECONDARY[0]) / SECONDARY[2]).powi(2);
        // The next tread replaces the outer flank, leaving the upper surface intact.
        let secondary = (1.0 - main) * (1.0 - ease(secondary_radius, [INNER, 1.0]));
        let envelope = main + secondary;
        let mut top = self.height - GRADE * off;
        let mut crest = 0.0;
        if let Some((at, depth)) = self.hollow {
            let scale = self.high_rim_scale.unwrap_or(1.0);
            let excavation = if self.high_rim_scale.is_some() { HIGH_RIM_DEPTH * depth } else { depth };
            let (cut, uv, notch) = hollow((x - at) / scale, off / scale, excavation);
            top += cut;
            if self.high_rim_scale.is_some() {
                crest = high(uv, notch);
            } else {
                top += RIM_HEIGHT * low_rim(uv, notch);
            }
        }
        let step = self.height * (1.0 - self.tread);
        ((1.0 - ROUGHNESS) * (envelope * (top - base) - secondary * step), envelope, crest)
    }
}

/// A hollow with one narrow saddle and an outward passage on its falling side.
fn hollow(x: f64, u: f64, depth: f64) -> (f64, [f64; 2], f64) {
    let [a, b] = HOLLOW_RADII;
    let r = (x / a).hypot(u / b);
    let bowl = -depth * (-(r * r)).exp();
    let saddle = (-(x / SADDLE_WIDTH).powi(2)).exp() * ease(u / b, [0.0, NOTCH_START]);
    // A shallow outward cut connects the saddle to the outer shoulder.
    let along = (-(x / PASS_WIDTH).powi(2)).exp();
    let outward = ease(u / b, [PASS_START, 1.0]);
    let passage = along * outward * (-bowl - PASS_GRADE * (u - b).max(0.0));
    (bowl + passage, [x / a, u / b], 1.0 - saddle)
}

fn low_rim([x, y]: [f64; 2], notch: f64) -> f64 {
    let r = x.hypot(y);
    let peaks = 1.0 - RIM_ASYMMETRY * (x / (1.0 + r * r).sqrt() + 0.5).powi(2).min(1.0);
    peaks * ease(r, [0.0, CORE_RADIUS]) * (-((r - 1.0) / RIM_WIDTH).powi(2)).exp() * notch
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hollow_has_a_lower_outward_saddle_than_its_side_rim() {
        let [a, b] = HOLLOW_RADII;
        // The hollow is cut into a tilted shoulder. Measure the finished surface,
        // including the shoulder grade that carries the passage downhill.
        let mut bench = Bench::new(&mut |[lo, hi]| (lo + hi) * 0.5, 1.0, None);
        bench.hollow = Some((0.0, 0.12));
        let surface = |x, u| bench.height([x, bench.offset + u], 0.5, |_, _| unreachable!()).0;
        assert!(surface(0.0, b) < surface(a, 0.0));
        assert!(surface(0.0, b) < surface(-a, 0.0));
        assert!(surface(0.0, 0.0) < surface(0.0, b));
        assert!(surface(0.0, b * 1.2) < surface(0.0, b));
    }
    #[test]
    fn a_hollow_stays_on_supported_ground_and_keeps_its_draw_in_a_tie() {
        let mut middle = |[lo, hi]: [f64; 2]| (lo + hi) * 0.5;
        let mut bench = Bench::new(&mut middle, 1.0, Some(2.0));
        let at = bench.offset;
        bench.seat(&[]);
        assert_eq!((bench.offset, bench.side), (at, 1.0));
        bench.seat(&[([0.0, at], 0.0), ([-0.1, -at], 1.0), ([0.1, -at], 1.0), ([0.0, -at], 1.0)]);
        assert_eq!(bench.side, -1.0);
        let form = super::super::RangeForm::new(2, 0);
        let crest = |uv, notch| form.rim_crest(uv, notch);
        let at = bench.offset;
        let (centre, cap, peak) = bench.height([0.0, -at], 0.5, crest);
        let (outlet, _, gap) = bench.height([0.0, -at - 2.0 * HOLLOW_RADII[1]], 0.5, crest);
        assert!(cap > 0.0 && centre < outlet && peak < 1e-10 && gap < 1e-10);
    }

    #[test]
    fn high_rim_has_a_central_hollow_and_an_outward_notch() {
        let bench = Bench {
            side: 1.0,
            height: 0.6,
            along: 1.0,
            across: 0.6,
            offset: 0.3,
            tread: 0.7,
            hollow: Some((0.0, 0.08)),
            high_rim_scale: Some(2.0),
        };
        let [a, b] = HOLLOW_RADII;
        let form = super::super::RangeForm::new(1, 0);
        let crest = |uv, notch| form.rim_crest(uv, notch);
        let centre = bench.height([0.0, bench.offset], 0.5, crest).2;
        let side = bench.height([2.0 * a, bench.offset], 0.5, crest).2;
        let outlet = bench.height([0.0, bench.offset + 2.0 * b], 0.5, crest).2;
        assert!(centre < 1e-10 && side > centre && outlet < 1e-10);
    }
}
