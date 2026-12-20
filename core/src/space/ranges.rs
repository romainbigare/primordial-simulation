//! The shape of a highland block. Distances along and across are in its two reaches.
//! The flanks of a broken crest meet a gently tilted bench on one side. Both are
//! unworn heights, subject to the same incision and drainage as the rest of the island.

use crate::rng::{Purpose, Rng};
use std::f64::consts::TAU;

/// Separate sequence of draws for the form of each block.
const RANGE_FORM_KEY: u64 = 31;
/// Fractional variation of the radius at two, three and four lobes around the coast.
const LOBES: [f64; 3] = [0.12, 0.08, 0.05];
/// Radius over which tilt and the lobes lose their direction at the middle.
const CORE: f64 = 0.25;
/// Greatest displacement of the axis by the ground's warp, in reaches.
const BEND: f64 = 0.14;
/// Distance into the block (rise over the level) over which the high ground starts.
const INLAND: [f64; 2] = [0.06, 0.36];
/// Maximum height of the crest and height of the bench in units of the noise.
const CREST: [f64; 2] = [1.08, 1.39];
const BENCH: [f64; 2] = [0.52, 0.70];
/// Spacing, length and width of three high parts of the crest in reaches.
const STEP: f64 = 0.43;
/// Greatest shift along the crest as a share of its spacing.
const SHIFT: f64 = 0.25;
const LENGTH: [f64; 2] = [0.21, 0.36];
const WIDTH: [f64; 2] = [0.11, 0.19];
/// Greatest transverse excursion per reach and least relative strength of a spur.
const TURN: f64 = 0.68;
const STRENGTH: f64 = 0.58;
/// Share of a spur’s width by which its crest stands off the axis.
const STAGGER: f64 = 0.80;
/// Length, width and strength of the buttress running down its outer flank.
const BUTTRESS: [f64; 3] = [0.32, 0.095, 0.42];
/// Centre off the axis, radii, and squared radius of the bench before it slopes away.
const OFFSET: f64 = 0.36;
const RADII: [f64; 2] = [0.73, 0.40];
const INNER: f64 = 0.50;
/// Fall of the bench per reach, and share of the original relief it retains.
const GRADE: f64 = 0.06;
const ROUGHNESS: f64 = 0.12;
/// Share of the original relief left on the crest to break it into peaks and saddles.
const CREST_RELIEF: f64 = 0.28;
/// Share of benches with a hollow, its radius in reaches and depth in noise units.
const HOLLOW_SHARE: f64 = 0.35;
const HOLLOW_RADIUS: f64 = 0.16;
const HOLLOW_DEPTH: f64 = 0.095;

struct Spur {
    at: f64,
    length: f64,
    turn: f64,
    strength: f64,
    offset: f64,
}

pub(super) struct RangeForm {
    lobes: [[f64; 2]; 3],
    spurs: [Spur; 3],
    crest: f64,
    width: f64,
    bench: f64,
    side: f64,
    hollow: Option<f64>,
}

fn ease(x: f64, [lo, hi]: [f64; 2]) -> f64 {
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl RangeForm {
    pub(super) fn new(seed: u64, index: usize) -> Self {
        let mut rng = Rng::new(seed, RANGE_FORM_KEY, index as u64, Purpose::Terrain);
        let mut draw = |[lo, hi]: [f64; 2]| lo + (hi - lo) * rng.f64();
        let mut spurs = std::array::from_fn(|i| Spur {
            at: (i as f64 - 1.0 + draw([-SHIFT, SHIFT])) * STEP,
            length: draw(LENGTH),
            strength: draw([STRENGTH, 1.0]),
            turn: draw([-TURN, TURN]),
            offset: 0.0,
        });
        let crest = draw(CREST);
        let width = draw(WIDTH);
        let side = draw([-1.0, 1.0]).signum();
        let bench = draw(BENCH);
        let hollow = (draw([0.0, 1.0]) < HOLLOW_SHARE).then(|| draw([-STEP, STEP]));
        let lobes = LOBES.map(|a| {
            let phase = draw([0.0, TAU]);
            [a * phase.cos(), a * phase.sin()]
        });
        for spur in &mut spurs {
            spur.offset = width * draw([-STAGGER, STAGGER]);
        }
        Self { lobes, spurs, crest, width, bench, side, hollow }
    }

    /// The radius and length divisor for tilt. Powers of the local direction
    /// turn twice, three and four times around the coast and vanish at the centre.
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

    /// The share of the range that stands clear of the low ground.
    pub(super) fn inland(rise: f64) -> f64 {
        ease(rise, INLAND)
    }

    /// The high side of a ring is the centre of its range. Across the range
    /// measures distance from the curved rim, along it measures arc length.
    pub(super) fn rim(&self, [x, y]: [f64; 2], [a, b]: [f64; 2], ring: f64) -> [f64; 2] {
        let (r, _) = self.coast([x, y], x.hypot(y));
        let angle = (b * x - a * y).atan2(-a * x - b * y);
        [ring * angle, r - ring]
    }

    /// Height change over the block. The crest only fills a share of the space
    /// above the bench, so overlapping spurs cannot stack their full heights.
    pub(super) fn uplift(&self, local: [f64; 2], warp: [f64; 2], base: f64, inland: f64) -> f64 {
        let [x, y] = std::array::from_fn(|i| local[i] + BEND * (warp[i] / BEND).tanh());
        let off = self.side * y - OFFSET;
        let r2 = (x / RADII[0]).powi(2) + (off / RADII[1]).powi(2);
        let hollow = self.hollow.map_or(0.0, |at| HOLLOW_DEPTH * (-((x - at).powi(2) + off.powi(2)) / HOLLOW_RADIUS.powi(2)).exp());
        let top = self.bench - GRADE * off - hollow;
        let bench = (1.0 - ease(r2, [INNER, 1.0])) * (1.0 - ROUGHNESS) * (top - base);
        let mut crest = 0.0_f64;
        for spur in &self.spurs {
            let dx = x - spur.at;
            let transverse = y - spur.offset;
            let dy = transverse - spur.turn * dx;
            let weight = spur.strength * (-(dx / spur.length).powi(2) - (dy / self.width).powi(2)).exp();
            let [length, width, strength] = BUTTRESS;
            let branch = (dx + transverse * spur.turn) / width;
            let extent = transverse * self.side / length;
            let spur_weight = strength * (-(branch * branch + extent * extent)).exp() * ease(-extent, [0.0, 0.5]);
            crest += (weight + (1.0 - weight) * spur_weight) * (1.0 - crest);
        }
        inland * (bench + crest * (1.0 - CREST_RELIEF) * (self.crest - base - bench).max(0.0))
    }
}
