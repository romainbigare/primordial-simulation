//! Initial wind-shaped deposits on broad, gentle low ground. The deposits are part of the sampled ground before its
//! final drainage is found. Their common transport direction is fixed at formation, not by the current wind.

use super::drain::{flood, starts};
use super::grid::Grid;
use super::network::accumulate;
use super::wear::Worn;
use crate::rng::{mix, Purpose, Rng};
use std::f64::consts::TAU;

/// Along-transport spacing of the seeded crests, m.
const SPACING_M: f64 = 1650.0;
/// Greatest crest height above the deposit's floor, m.
const HEIGHT_M: f64 = 125.0;
/// Width of the apron around a deposit, m.
const EDGE_M: f64 = 500.0;
/// Radius used to identify broad ground rather than individual samples, m.
const BROAD_M: f64 = 1000.0;
/// Lowest ground eligible for a deposit, m above the open low ground.
const LOW_M: f64 = 35.0;
/// Highest mean ground eligible for a deposit, m.
const HIGH_M: f64 = 800.0;
/// Greatest local slope of the underlying ground.
const STEEP: f64 = 0.25;
/// Greatest slope of the broad mean ground.
const BROAD_SLOPE: f64 = 0.075;
/// Catchment area above which a channel is left open, m².
const CHANNEL_M2: f64 = 4.0e6;
/// Minimum depth of a basin excluded from the deposit, m.
const POND_M: f64 = 0.5;
/// Key for the direction and the independently drawn crest locations.
const DUNE_KEY: u64 = u64::MAX - 200;

/// A smooth transition from zero to one.
fn smooth(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// The largest slope to a side neighbour.
fn slope(g: &Grid, h: &[f64], k: usize) -> f64 {
    g.sides(k).iter().map(|&(j, d)| ((h[k] - h[j]) / d).abs()).fold(0.0, f64::max)
}

/// The eligibility envelope: broad low ground, with a gentle apron to shores, channels, basins and steep ground.
fn envelope(g: &Grid, worn: &Worn, draw: &[f64]) -> Vec<f64> {
    let h = &worn.h;
    let f = flood(g, h, &worn.open, (&starts(g, &worn.open, false), draw));
    let (up, _) = accumulate(&f.to, &f.order, |k| g.area(k));
    let mean = g.spread(h, BROAD_M);
    let safe: Vec<bool> = (0..g.n())
        .map(|k| {
            !worn.open[k] && h[k] > LOW_M && mean[k] < HIGH_M && slope(g, h, k) < STEEP && f.level[k] - h[k] < POND_M && up[k] < CHANNEL_M2
        })
        .collect();
    let distance = g.edge_distance(&safe);
    let broad: Vec<f64> = (0..g.n()).map(|k| if safe[k] && slope(g, &mean, k) < BROAD_SLOPE { 1.0 } else { 0.0 }).collect();
    let breadth = g.spread(&broad, BROAD_M);
    (0..g.n()).map(|k| smooth(distance[k] / EDGE_M) * smooth((breadth[k] - 0.3) / 0.4)).collect()
}

/// A repeatable draw at a signed lattice point, with separate keys for the independent fields.
fn draw(seed: u64, field: u64, x: i64, y: i64) -> f64 {
    let key = seed
        ^ DUNE_KEY
        ^ field.wrapping_mul(0xa24baed4963ee407)
        ^ (x as u64).wrapping_mul(0x9e3779b97f4a7c15)
        ^ (y as u64).wrapping_mul(0xd1b54a32d192ed03);
    (mix(key) >> 11) as f64 * (1.0 / (1u64 << 53) as f64)
}

/// Smooth one-dimensional noise, including across zero. Each crest has its own line of draws.
fn line(seed: u64, field: u64, row: i64, v: f64, scale: f64) -> f64 {
    let p = v / scale;
    let i = p.floor() as i64;
    let t = smooth(p - i as f64);
    let a = draw(seed, field, row, i);
    a + t * (draw(seed, field, row, i + 1) - a)
}

/// Smooth, bounded two-dimensional noise for a shared, slowly turning transport direction.
fn field(seed: u64, key: u64, u: f64, v: f64, scale: f64) -> f64 {
    let (x, y) = (u / scale, v / scale);
    let (i, j) = (x.floor() as i64, y.floor() as i64);
    let (a, b) = (smooth(x - i as f64), smooth(y - j as f64));
    let bottom = draw(seed, key, i, j) * (1.0 - a) + draw(seed, key, i + 1, j) * a;
    let top = draw(seed, key, i, j + 1) * (1.0 - a) + draw(seed, key, i + 1, j + 1) * a;
    bottom * (1.0 - b) + top * b
}

/// A long gentle stoss and a short, steeper lee; the sharp crest is resolved by the terrain samples.
fn profile(along: f64) -> f64 {
    if along < 0.0 {
        (1.0 + along / 1050.0).max(0.0)
    } else {
        (1.0 - along / 250.0).max(0.0)
    }
}

/// Height of the wind deposit at transport coordinates `u, v`, m. Each crest follows its own slow bends and varies
/// in height and length, while two shared, bounded warps turn the field over several kilometres. Where neighbouring
/// crests meet they merge; a low rolling apron occupies the gaps (Lancaster 1995).
pub(super) fn relief(seed: u64, u: f64, v: f64) -> f64 {
    let warp = 1200.0 * (line(seed, 9, 0, v, 8000.0) - 0.5)
        + 750.0 * (field(seed, 1, u, v, 9000.0) - 0.5)
        + 350.0 * (field(seed, 2, u, v, 4500.0) - 0.5);
    let warped = u + warp;
    let nearest = (warped / SPACING_M).round() as i64;
    let mut ridge: f64 = 0.0;
    for row in nearest - 2..=nearest + 2 {
        let offset = 1400.0 * (line(seed, 3, row, v, 4400.0) - 0.5)
            + 650.0 * (line(seed, 4, row, v, 2600.0) - 0.5)
            + 500.0 * (draw(seed, 5, row, 0) - 0.5);
        let strength = 0.7 * line(seed, 6, row, v, 6200.0) + 0.3 * line(seed, 7, row, v, 2700.0);
        let height = 110.0 * smooth((strength - 0.36) / 0.40);
        ridge = ridge.max(height * profile(warped - row as f64 * SPACING_M - offset));
    }
    let apron = 6.0 * smooth((field(seed, 8, u, v, 3500.0) - 0.2) / 0.55);
    (ridge + apron).min(HEIGHT_M)
}

/// The seeded formation direction of the initial dune field, radians east toward south.
pub fn formation_angle(seed: u64) -> f64 {
    TAU * Rng::new(seed, DUNE_KEY, u64::MAX, Purpose::Terrain).f64()
}

/// Add a seeded loose deposit to the worn samples, returning its depth at each sample in metres. The source is initial
/// material, not erosion, so it does not enter the wear books. The final flood sees the resulting heights.
pub(super) fn deposit(seed: u64, g: &Grid, worn: &mut Worn, draw: &[f64]) -> Vec<f64> {
    let envelope = envelope(g, worn, draw);
    let angle = formation_angle(seed);
    let (sin, cos) = angle.sin_cos();
    let mut deposit = vec![0.0; g.n()];
    for k in 0..g.n() {
        if envelope[k] <= 0.0 {
            continue;
        }
        // This setting is only for an island: its sample rows have a common scale.
        let x = (k % g.across) as f64 * g.dx[k / g.across];
        let y = (k / g.across) as f64 * g.dy;
        let (u, v) = (x * cos + y * sin, -x * sin + y * cos);
        let depth = envelope[k] * relief(seed, u, v);
        deposit[k] = depth;
        worn.h[k] += depth;
        let old = worn.loose[k];
        worn.loose[k] += depth;
        worn.settled[k] += depth;
        if worn.loose[k] > 0.0 {
            worn.age[k] *= old / worn.loose[k];
        }
    }
    deposit
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crest_has_long_stoss_and_short_lee() {
        assert_eq!(profile(0.0), 1.0);
        assert!(profile(-200.0) > profile(200.0));
        assert_eq!(profile(250.0), 0.0);
        assert!(profile(-900.0) > 0.0);
    }

    #[test]
    fn field_is_repeatable_and_continuous() {
        let a = relief(5, 1250.0, -800.0);
        assert_eq!(a, relief(5, 1250.0, -800.0));
        assert_ne!(a, relief(6, 1250.0, -800.0));
        for v in -100..100 {
            let y = v as f64 * 125.0;
            assert!((relief(5, 1250.0, y) - relief(5, 1250.0, y + 0.01)).abs() < 0.1);
        }
    }

    #[test]
    fn deposit_is_repeatable_and_books_its_initial_material() {
        use crate::space::wear::Books;

        let g = Grid::new(128, 128, false, 125.0, vec![125.0; 128]);
        let ground = || {
            let h: Vec<f64> = (0..g.n()).map(|k| if k % g.across == 0 { 0.0 } else { 100.0 }).collect();
            Worn {
                open: (0..g.n()).map(|k| k % g.across == 0).collect(),
                h,
                loose: vec![2.0; g.n()],
                settled: vec![1.0; g.n()],
                age: vec![100.0; g.n()],
                make: vec![0; g.n()],
                books: Books::default(),
            }
        };
        let draw = vec![0.5; g.n()];
        let (mut first, mut second) = (ground(), ground());
        let (a, b) = (deposit(17, &g, &mut first, &draw), deposit(17, &g, &mut second, &draw));
        assert_eq!(a, b);
        assert!(a.iter().copied().fold(0.0, f64::max) > 50.0);
        for (k, &depth) in a.iter().enumerate() {
            assert!((0.0..=HEIGHT_M).contains(&depth));
            if first.open[k] {
                assert_eq!(depth, 0.0);
            }
            let bed = if first.open[k] { 0.0 } else { 100.0 };
            assert!((first.h[k] - bed - depth).abs() < 1e-12);
            assert!((first.loose[k] - 2.0 - depth).abs() < 1e-12);
            assert!((first.settled[k] - 1.0 - depth).abs() < 1e-12);
            assert!((first.age[k] * first.loose[k] - 200.0).abs() < 1e-10);
        }
    }
}
