//! The ground of samples coarser than the finest (laws.md 0). The ground is made once, at the finest spacing
//! (`SAMPLE_DEPTH`), so a seed gives one island whatever spacing its map holds. A coarser sample stands at the height
//! of the fine sample under it that the most liquid drains through, where its liquid leaves it: a valley narrower than
//! a coarse sample keeps its floor and runs on (a drainage net upscaled by its outlet pixel; Yamazaki et al. 2009,
//! from memory). Its loose ground, settled load, age and dunes are means of the fine samples it covers, so what they
//! hold is kept. Its ways, ponds and wetness index are found again from those heights (`found::Found`).

use super::found::Ground;
use super::Samples;
use crate::space::drain::open_from;
use crate::space::grid::Grid;
use crate::space::wear::STAND_M;

/// The heights, the open low ground and the ground of the samples of the grid `coarse`, from the samples `fine` on the
/// grid `g` (the module's doc): the age of the loose ground is its mean by volume; the make of the bed is that of one
/// of the samples covered, taken by the coarse sample's draw `draw`, so each make keeps its share of the area on the
/// mean; the open low ground is what lies under the liquid's stand joined to where the fine one lies.
pub(super) fn coarsen(g: &Grid, coarse: &Grid, fine: &Samples, draw: &[f64]) -> (Vec<f64>, Vec<bool>, Ground) {
    let by = g.across / coarse.across;
    let covered = |k: usize| {
        let (row, column) = (k / coarse.across * by, k % coarse.across * by);
        (0..by * by).map(move |p| (row + p / by) * g.across + column + p % by)
    };
    let drained = |k: usize| covered(k).max_by(|&a, &b| fine.up[a].total_cmp(&fine.up[b])).expect("samples covered");
    let h: Vec<f64> = (0..coarse.n()).map(|k| fine.h[drained(k)]).collect();
    let mean = |x: &[f64]| g.mean_over(x, by);
    let loose = mean(&fine.loose);
    let volume: Vec<f64> = fine.loose.iter().zip(&fine.age).map(|(l, a)| l * a).collect();
    let age = mean(&volume).iter().zip(&loose).zip(mean(&fine.age)).map(|((v, l), a)| if *l > 0.0 { v / l } else { a }).collect();
    let dune = if fine.dune.is_empty() { Vec::new() } else { mean(&fine.dune) };
    let pick = |k: usize| ((draw[k] * (by * by) as f64) as usize).min(by * by - 1);
    let make = (0..coarse.n()).map(|k| fine.make[covered(k).nth(pick(k)).expect("samples covered")]).collect();
    let from: Vec<usize> = fine.open_samples().iter().map(|&k| k / g.across / by * coarse.across + k % g.across / by).collect();
    let open = open_from(coarse, &h, STAND_M, &from);
    (h, open, Ground { make, loose, settled: mean(&fine.settled), age, dune, books: fine.books })
}
