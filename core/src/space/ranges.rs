//! Seeded highland formations in the rise's along and across coordinates. The coast,
//! crest and shelves belong to one raised block and share its orientation.

mod bench;

use crate::rng::{Purpose, Rng};
use bench::Bench;
use std::f64::consts::TAU;

/// Independent random sequence for each block's form.
const RANGE_FORM_KEY: u64 = 31;
/// Radius below which coastal direction fades to zero.
const CORE: f64 = 0.25;
/// Greatest bounded displacement of the crest by the terrain warp, in reaches.
const BEND: f64 = 0.14;
/// Rise above the low ground over which highland relief fades in.
const INLAND: [f64; 2] = [0.06, 0.36];
/// Crest height in noise units and fraction of original relief retained there.
const CREST_HEIGHT: [f64; 2] = [1.05, 1.40];
const CREST_RELIEF: f64 = 0.28;
/// Longitudinal half-length and transverse width of the principal spine.
const SPINE_LENGTH: f64 = 0.83;
const SPINE_WIDTH: f64 = 0.12;
/// Offset of the spine to the steep side, and breadth of the secondary valley.
const AXIS_SLOPE: f64 = 0.22;
const SPINE_OFFSET: f64 = 0.18;
const VALLEY_WIDTH: f64 = 0.12;
/// Position and relative depth of the valley alongside the branching spine.
const VALLEY_OFFSET: f64 = 0.28;
const VALLEY_DEPTH: f64 = 0.4;
/// Fractional coastal radius variation at two, three, four and five lobes.
const COAST_LOBES: [f64; 4] = [0.16, 0.11, 0.08, 0.045];
/// Share of formations assigned to a breached rim or a subdued block.
const RIM_SHARE: f64 = 0.20;
const SUBDUED_SHARE: f64 = 0.12;
/// Cumulative probability of a tilted form after rim and subdued forms.
const TILTED_LIMIT: f64 = 0.66;
/// Radius of the high rim, in reaches of its narrow band.
const RIM_RADIUS: [f64; 2] = [1.5, 2.5];
/// Ranges of spur length, width, strength, turn, and stagger in reaches.
const SPUR_LENGTH: [f64; 2] = [0.32, 0.58];
const SPUR_WIDTH: [f64; 2] = [0.08, 0.15];
const SPUR_STRENGTH: [f64; 2] = [0.38, 0.72];
const SPUR_TURN: [f64; 2] = [-0.85, 0.85];
const SPUR_STAGGER: f64 = 0.20;
/// Spacing of spur and saddle centres, and saddle width and relative depth.
const PEAK_STEP: f64 = 0.42;
const SADDLE_WIDTH: [f64; 2] = [0.075, 0.15];
const SADDLE_DEPTH: [f64; 2] = [0.25, 0.58];
/// Range of the tilted spine's end-to-end relative height gradient.
const TILT_GRADE: [f64; 2] = [0.18, 0.38];
/// Radius and strength of an isolated subdued summit.
const SUMMIT_LENGTH: f64 = 0.27;
const SUMMIT_WIDTH: f64 = 0.22;
const SUMMIT_STRENGTH: f64 = 0.55;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Formation {
    Branching,
    Tilted,
    Rim,
    Subdued,
}

struct Spur {
    at: f64,
    length: f64,
    width: f64,
    turn: f64,
    offset: f64,
    strength: f64,
    saddle_width: f64,
    saddle_depth: f64,
}

pub(super) struct RangeForm {
    kind: Formation,
    lobes: [[f64; 2]; 4],
    bench: Bench,
    side: f64,
    crest: f64,
    axis: f64,
    spurs: [Spur; 3],
    grade: f64,
    bend: f64,
}

fn ease(x: f64, [lo, hi]: [f64; 2]) -> f64 {
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl RangeForm {
    pub(super) fn new(seed: u64, index: usize) -> Self {
        let mut rng = Rng::new(seed, RANGE_FORM_KEY, index as u64, Purpose::Terrain);
        let mut draw = |[lo, hi]: [f64; 2]| lo + (hi - lo) * rng.f64();
        let identity = draw([0.0, 1.0]);
        let kind = if identity < RIM_SHARE {
            Formation::Rim
        } else if identity < RIM_SHARE + SUBDUED_SHARE {
            Formation::Subdued
        } else if identity < TILTED_LIMIT {
            Formation::Tilted
        } else {
            Formation::Branching
        };
        let side = if draw([0.0, 1.0]) < 0.5 { -1.0 } else { 1.0 };
        let crest = draw(CREST_HEIGHT);
        let axis = draw([-SPINE_OFFSET, SPINE_OFFSET]) - side * SPINE_OFFSET;
        let spurs = std::array::from_fn(|i| Spur {
            at: (i as f64 - 1.0) * PEAK_STEP + draw([-SPUR_STAGGER, SPUR_STAGGER]),
            length: draw(SPUR_LENGTH),
            width: draw(SPUR_WIDTH),
            turn: draw(SPUR_TURN),
            offset: draw([-SPUR_STAGGER, SPUR_STAGGER]),
            strength: draw(SPUR_STRENGTH),
            saddle_width: draw(SADDLE_WIDTH),
            saddle_depth: draw(SADDLE_DEPTH),
        });
        let grade = draw(TILT_GRADE) * if draw([0.0, 1.0]) < 0.5 { -1.0 } else { 1.0 };
        let bend = draw([-AXIS_SLOPE, AXIS_SLOPE]);
        let rim = draw(RIM_RADIUS);
        let lobes = COAST_LOBES.map(|a| {
            let phase = draw([0.0, TAU]);
            [a * phase.cos(), a * phase.sin()]
        });
        let bench = Bench::new(&mut draw, side, (kind == Formation::Rim).then_some(rim));
        Self { kind, lobes, bench, side, crest, axis, spurs, grade, bend }
    }

    /// Radius with coastal lobes; the directional terms fade at the centre.
    pub(super) fn coast(&self, [x, y]: [f64; 2], radius: f64) -> (f64, f64) {
        let divisor = (radius * radius + CORE * CORE).sqrt();
        let (x, y) = (x / divisor, y / divisor);
        let (mut u, mut v, mut scale) = (x, y, 1.0);
        for [a, b] in self.lobes {
            (u, v) = (u * x - v * y, u * y + v * x);
            scale += a * u + b * v;
        }
        (radius / scale, divisor)
    }

    pub(super) fn inland(rise: f64) -> f64 {
        ease(rise, INLAND)
    }

    /// On a ring the along coordinate is arc length and across is radial distance from the rim.
    pub(super) fn rim(&self, [x, y]: [f64; 2], [a, b]: [f64; 2], ring: f64) -> [f64; 2] {
        let (r, _) = self.coast([x, y], x.hypot(y));
        let angle = (b * x - a * y).atan2(-a * x - b * y);
        [ring * angle, r - ring]
    }

    pub(super) fn warped(local: [f64; 2], warp: [f64; 2]) -> [f64; 2] {
        std::array::from_fn(|i| local[i] + BEND * (warp[i] / BEND).tanh())
    }

    pub(super) fn seat(&mut self, sites: &[([f64; 2], f64)]) {
        self.bench.seat(sites);
    }

    /// A shelf and a crest share the same warped coordinates and the same inland fade.
    pub(super) fn uplift(&self, local: [f64; 2], warp: [f64; 2], base: f64, inland: f64) -> (f64, f64) {
        let [x, y] = Self::warped(local, warp);
        let (shelf, envelope, rim) = self.bench.height([x, y], base, |uv, notch| self.rim_crest(uv, notch));
        let crest = self.crest_weight(x, y, rim);
        (inland * (shelf + crest * (1.0 - CREST_RELIEF) * (self.crest - base - shelf).max(0.0)), inland * envelope * (1.0 - crest))
    }

    /// A broken oval crest and short outward branches, in the hollow's normalized frame.
    fn rim_crest(&self, [u, v]: [f64; 2], notch: f64) -> f64 {
        /// Retained low ridge between peaks, and angular width added to each spur width.
        const RIDGE_FLOOR: f64 = 0.28;
        const ANGULAR_WIDTH: f64 = 0.27;
        /// Outward branch centre and width, in hollow radii.
        const BRANCH_RADIUS: f64 = 1.22;
        const BRANCH_WIDTH: f64 = 0.19;
        let r2 = u * u + v * v;
        // At three radii even the widest radial term is below 1e-25.
        const OUTER_RADIUS: f64 = 3.0;
        if r2 >= OUTER_RADIUS.powi(2) {
            return 0.0;
        }
        let r = r2.sqrt();
        let radial = (-((r - 1.0) / bench::RIM_WIDTH).powi(2)).exp() * ease(r2, [0.0, 0.04]);
        let mut peaks: f64 = 0.0;
        let mut branches: f64 = 0.0;
        let mut saddles = 1.0;
        for spur in &self.spurs {
            let angle = spur.at * TAU / 2.0 + spur.offset + 0.5 * spur.turn * (r - 1.0).max(0.0);
            let direction = (u * angle.cos() + v * angle.sin()) / r.max(1e-9);
            let angular = (-2.0 * (1.0 - direction.clamp(-1.0, 1.0)) / (ANGULAR_WIDTH + spur.width).powi(2)).exp();
            peaks += spur.strength * angular * (1.0 - peaks);
            let saddle_angle = angle + 0.55;
            let saddle_direction = (u * saddle_angle.cos() + v * saddle_angle.sin()) / r.max(1e-9);
            let saddle = (-2.0 * (1.0 - saddle_direction.clamp(-1.0, 1.0)) / (ANGULAR_WIDTH + spur.saddle_width).powi(2)).exp();
            saddles *= 1.0 - spur.saddle_depth * saddle;
            let branch = spur.strength * angular * (-((r - BRANCH_RADIUS) / BRANCH_WIDTH).powi(2)).exp();
            branches += branch * (1.0 - branches);
        }
        let ridge = radial * (RIDGE_FLOOR + (1.0 - RIDGE_FLOOR) * peaks);
        let outside = ease(r, [1.0, 1.1]);
        notch * saddles * (ridge + (1.0 - ridge) * branches * outside)
    }

    fn crest_weight(&self, x: f64, y: f64, rim: f64) -> f64 {
        let axis = self.axis + self.bend * x;
        let spine = (-(x / SPINE_LENGTH).powi(2) - ((y - axis) / SPINE_WIDTH).powi(2)).exp();
        match self.kind {
            Formation::Branching => {
                let mut crest = spine;
                for spur in &self.spurs {
                    let dx = x - spur.at;
                    let dy = y - axis - spur.offset - spur.turn * dx;
                    let branch = spur.strength * (-(dx / spur.length).powi(2) - (dy / spur.width).powi(2)).exp();
                    crest += branch * (1.0 - crest);
                }
                let valley = 1.0 - VALLEY_DEPTH * (-((y - axis - self.side * VALLEY_OFFSET) / VALLEY_WIDTH).powi(2)).exp();
                crest * valley
            }
            Formation::Tilted => {
                let mut saddles = 1.0;
                for spur in &self.spurs {
                    saddles *= 1.0 - spur.saddle_depth * (-((x - spur.at) / spur.saddle_width).powi(2)).exp();
                }
                let grade = (1.0 + self.grade * (x / SPINE_LENGTH).tanh()) / (1.0 + self.grade.abs());
                spine * saddles * grade
            }
            Formation::Subdued => {
                let summit = &self.spurs[1];
                SUMMIT_STRENGTH * (-((x - summit.at) / SUMMIT_LENGTH).powi(2) - ((y - axis - summit.offset) / SUMMIT_WIDTH).powi(2)).exp()
            }
            Formation::Rim => rim,
        }
    }
}
