//! Frost that selects the hardy.

use pcore::rng::{Purpose, Rng};
use pcore::space::Leaf;
use pcore::World;
use std::collections::BTreeMap;
use worldgen::testkit::{self};

/// Lots drawn from a cell by the tests of the dispersal kernel.
const DRAWS: usize = 400_000;

/// Points along a side of the cells in the numerical integral of the kernel.
const POINTS: usize = 2000;

/// Standard errors within which what lands must match what the kernel says: four, as the test makes about thirty
/// comparisons (three would fail one run in ten by chance).
const SIGMAS: f64 = 4.0;

/// Fewest lots expected in a cell for its share to be tested (so the normal law holds for its count).
const ENOUGH: f64 = 30.0;

/// The lots of `DRAWS` that land in each cell, by its leaf, drawn from the cell `from` (stream `stream`).
fn landed(w: &World, from: Leaf, draws: usize, stream: u64) -> BTreeMap<Leaf, f64> {
    let i = w.map.cell(from).expect("a cell");
    let mut r = Rng::new(w.seed, stream, i as u64, Purpose::Cover);
    let mut by_leaf = BTreeMap::new();
    for _ in 0..draws {
        if let Some(j) = pcore::life::lot(w, i, &mut r) {
            *by_leaf.entry(w.map.leaves()[j]).or_insert(0.0) += 1.0 / draws as f64;
        }
    }
    by_leaf
}

/// The share of what starts evenly along a line of `side` m that a Gaussian of `sigma` m puts along a line of the same
/// length `o` m on, by the midpoint rule over `POINTS` points on each.
fn along(sigma: f64, side: f64, o: f64) -> f64 {
    let at = |k: usize| ((k as f64 + 0.5) / POINTS as f64 - 0.5) * side;
    let density = |d: f64| (-0.5 * d * d / (sigma * sigma)).exp() / (std::f64::consts::TAU.sqrt() * sigma);
    let sum: f64 = (0..POINTS).flat_map(|a| (0..POINTS).map(move |c| (a, c))).map(|(a, c)| density(o + at(c) - at(a))).sum();
    sum * side / (POINTS * POINTS) as f64
}

/// The share of what leaves cell `i` that the kernel puts in cell `j` of the same size: its two Gaussians, each a product
/// over east and south, integrated over `j` from points spread evenly over `i`.
fn kernel_share(w: &World, i: usize, j: usize) -> f64 {
    let (p, o) = (&w.cfg.phys, w.mesh.cells().offset(i, j));
    let south = w.map.length(w.map.leaves()[i].depth);
    let side = [w.mesh.cells().area()[i] / south, south];
    let by = |sigma: f64| along(sigma, side[0], o[0]) * along(sigma, side[1], o[1]);
    (1.0 - p.kernel_far_share) * by(p.kernel_near) + p.kernel_far_share * by(p.kernel_far)
}

/// What disperses lands by one kernel (`life::lot`), in expectation: over many lots, the share in each cell near the
/// source is the kernel's integral over it, within `SIGMAS` standard errors.
#[test]
fn lots_land_by_the_kernel() {
    let coarse = testkit::small_world();
    let source = coarse.map.leaves()[coarse.mesh.tree().cell_at(coarse.map.point_at(8.0, 8.0))];
    let whole = landed(&coarse, source, DRAWS, 1);
    let i = coarse.map.cell(source).expect("a cell");
    for (leaf, &share) in whole.iter().filter(|(_, s)| **s * DRAWS as f64 > ENOUGH) {
        let want = kernel_share(&coarse, i, coarse.map.cell(*leaf).expect("a cell"));
        let se = (want * (1.0 - want) / DRAWS as f64).sqrt();
        assert!(
            (share - want).abs() <= SIGMAS * se,
            "{leaf:?}: {share} lands, the kernel says {want}, {SIGMAS} standard errors are {}",
            SIGMAS * se
        );
    }
}
