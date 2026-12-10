//! The wetness index of the samples.

use super::Samples;

/// How much liquid gathers at each of the samples `across` x `down`, `dy` m a side, of heights `h`, m, through which
/// `up` m² drain (`network::accumulate`): the topographic wetness index ln(a / tan β) (Beven and Kirkby 1979,
/// `inside::Grid::wetness_at`), a sample's width its side and its slope that of the samples' ground (`Grid::slope_at`).
/// A function of the place alone: the law (`inside::wet_ground`), the page's tiles and the tape read this one.
pub fn sample_index(across: usize, down: usize, dy: f64, up: &[f64], h: &[f64]) -> Vec<f64> {
    let grid = index_grid(across, down, dy);
    (0..h.len()).map(|k| index_at(&grid, dy, (up, h), k)).collect()
}

/// The grid the wetness index is read on (`sample_index`): samples `dy` m a side.
pub(super) fn index_grid(across: usize, down: usize, dy: f64) -> crate::inside::Grid {
    crate::inside::Grid::new(across, down, dy, vec![dy; down])
}

/// The wetness index of sample `k` of `grid`, its samples `dy` m a side (`sample_index`).
pub(super) fn index_at(grid: &crate::inside::Grid, dy: f64, (up, h): (&[f64], &[f64]), k: usize) -> f64 {
    crate::inside::Grid::wetness_at(up[k], dy * dy, grid.slope_at(h, k))
}

/// The wetness index of samples `across` x `down` as `sample_index` finds it, found again only where it can differ from
/// that of the samples `was` of the same grid: where what drains through a sample moved, or the height of the sample or
/// of one beside it across a side (`Grid::slope_at`), to the last bit; elsewhere it is `was`'s.
pub(super) fn index_from(was: &Samples, (across, down, dy): (usize, usize, f64), (up, h): (&[f64], &[f64])) -> Vec<f64> {
    let grid = index_grid(across, down, dy);
    let moved: Vec<bool> = h.iter().zip(&was.h).map(|(a, b)| a.to_bits() != b.to_bits()).collect();
    let near = |k: usize| {
        let (r, c) = (k / across, k % across);
        moved[k]
            || (c > 0 && moved[k - 1])
            || (c + 1 < across && moved[k + 1])
            || (r > 0 && moved[k - across])
            || (r + 1 < down && moved[k + across])
    };
    (0..h.len())
        .map(|k| if near(k) || up[k].to_bits() != was.up[k].to_bits() { index_at(&grid, dy, (up, h), k) } else { was.twi[k] })
        .collect()
}
