//! How the cells' offsets raise the terrain's samples at a build (laws.md 1.3, `space::relief`): each cell's samples
//! are held to its ground, the offsets spread smoothly between the cells (`Lifting`, a job's stages: a blur each), so a
//! cell's samples' mean by area is its ground exactly (`Lift`, `heights`).

use super::relief::Relief;
use super::samples::Samples;
use super::square::Square;
use super::terrain::SAMPLE_DEPTH;

/// The share of a square's side in samples the offsets of the cells are smoothed over, each way.
const SMOOTH_SHARE: f64 = 0.5;
/// The passes of the box filter that smooths them: three give nearly a Gaussian's shape.
const SMOOTH_PASSES: usize = 3;
/// The rounds that smooth what the cells' means lack after the first smoothing: each takes most of the step left at
/// the cells' borders.
const SMOOTH_ROUNDS: usize = 8;

/// How the cells' offsets raise the samples (`Lifting`, `heights`): the offsets they are of (`Relief::offset`), and of each
/// sample the offsets spread smoothly and what its cell's mean then still lacked, m.
#[derive(Debug)]
pub(super) struct Lift {
    pub(super) offset: Vec<f64>,
    smooth: Vec<f64>,
    last: Vec<f64>,
}

/// The heights of the samples built from the seed's samples `seed` and the relief `r` as last built (`Relief::ground`),
/// raised by the cells' offsets as `l` spreads them (`Lifting`), m.
pub(super) fn heights(seed: &Samples, r: &Relief, l: &Lift) -> Vec<f64> {
    (0..seed.h.len()).map(|k| seed.h[k] + r.ground(k) + l.smooth[k] + l.last[k]).collect()
}

/// How the cells' offsets of the relief `r` (`Relief::offset`) raise the samples of the seed's samples `seed` of `map`
/// (`Lift`), a blur a stage: each sample by its cell's offset, the offsets spread smoothly between the cells
/// (`SMOOTH_SHARE` of a square each way, `SMOOTH_PASSES` passes of a box filter, round a globe's rows), what the cells'
/// means then lack spread the same way `SMOOTH_ROUNDS` times, and each cell's raised by the constant it still lacks, so
/// that its samples' mean by area is its ground exactly.
pub(super) struct Lifting {
    offset: Vec<f64>,
    /// of each sample the offset it takes and the group it is held to the mean of (its cell)
    target: Vec<f64>,
    group: Vec<u32>,
    cells: usize,
    /// the grid, `across` x `down`, round its rows where it wraps, and the filter's reach, samples
    grid: (usize, usize, bool),
    radius: usize,
    /// the offsets smoothed so far, and the rounds done
    smooth: Option<Vec<f64>>,
    rounds: usize,
}

impl Lifting {
    /// The lift of the relief `r` over the seed's samples `seed` of `map` (the type's doc), none of it done.
    pub(super) fn new(seed: &Samples, map: &Square, r: &Relief) -> Lifting {
        let n = seed.h.len();
        let (mut target, mut group) = (vec![0.0; n], vec![0u32; n]);
        for (i, l) in map.leaves().iter().enumerate() {
            for f in l.split(SAMPLE_DEPTH) {
                let k = seed.index(&f);
                (target[k], group[k]) = (r.offset[i], i as u32);
            }
        }
        let side = (1usize << (SAMPLE_DEPTH - map.square_depth())) as f64;
        let radius = (SMOOTH_SHARE * side).round() as usize;
        let (offset, cells, grid) = (r.offset.clone(), map.leaves().len(), (seed.across, seed.down, map.wrap));
        Lifting { offset, target, group, cells, grid, radius, smooth: None, rounds: 0 }
    }

    /// The stages of a lift: the offsets smoothed, then each round.
    pub(super) const STAGES: usize = SMOOTH_ROUNDS + 1;

    /// The stages left.
    pub(super) fn left(&self) -> usize {
        Self::STAGES - self.smooth.as_ref().map_or(0, |_| 1 + self.rounds)
    }

    /// The next blur over the seed's samples `seed`: the offsets smoothed, or a round's of what the groups' means lack,
    /// added. Returns whether blurs are left.
    pub(super) fn step(&mut self, seed: &Samples) -> bool {
        match self.smooth.as_mut() {
            None => self.smooth = Some(blur(&self.target, self.grid, self.radius)),
            Some(_) => {
                let lacks = self.lacks(seed);
                let more = blur(&lacks, self.grid, self.radius);
                let smooth = self.smooth.as_mut().expect("the offsets smoothed");
                smooth.iter_mut().zip(more).for_each(|(f, m)| *f += m);
                self.rounds += 1;
            }
        }
        self.left() > 0
    }

    /// The lift over the seed's samples `seed`, each group raised by what it still lacks, so its mean is exact; panics
    /// before every blur is done.
    pub(super) fn end(self, seed: &Samples) -> Lift {
        assert_eq!(self.left(), 0, "a lift ends when its blurs are done");
        let last = self.lacks(seed);
        Lift { offset: self.offset, smooth: self.smooth.expect("the offsets smoothed"), last }
    }

    /// What each group's mean by area over the seed's samples `seed` of the offsets smoothed lacks of its own offset, at
    /// each of its samples.
    fn lacks(&self, seed: &Samples) -> Vec<f64> {
        let (f, n, group) = (self.smooth.as_ref().expect("the offsets smoothed"), self.target.len(), &self.group);
        let mut sums = vec![[0.0; 2]; self.cells];
        (0..n).for_each(|k| {
            let g = group[k] as usize;
            sums[g] = [sums[g][0] + seed.area(k), sums[g][1] + seed.area(k) * (self.target[k] - f[k])];
        });
        (0..n).map(|k| sums[group[k] as usize][1] / sums[group[k] as usize][0]).collect()
    }
}

/// Values `v` on a grid `across` x `down` smoothed by `SMOOTH_PASSES` passes of a box filter `radius` samples each way
/// along the rows and then the columns: shorter at the grid's edges, but round the rows where they `wrap` (a globe's).
/// Each line's running sums are found first, then its values from them; the columns all at once, row by row, so the
/// grid is read in its order.
fn blur(v: &[f64], (across, down, wrap): (usize, usize, bool), radius: usize) -> Vec<f64> {
    let mut x = v.to_vec();
    // The running sums of a row; of the columns, `[q * across + c]` the sum of column c over its first q samples.
    let (mut row, mut col) = (vec![0.0; across + 1], vec![0.0; (down + 1) * across]);
    for _ in 0..SMOOTH_PASSES {
        for line in x.chunks_exact_mut(across) {
            (0..across).for_each(|q| row[q + 1] = row[q] + line[q]);
            for (q, out) in line.iter_mut().enumerate() {
                let (lo, hi) = span(q, (across, wrap), radius);
                let upto = |q: i64| upto(q, across, row[across], |m| row[m]);
                *out = (upto(hi) - upto(lo)) / (hi - lo) as f64;
            }
        }
        for q in 0..down {
            for c in 0..across {
                col[(q + 1) * across + c] = col[q * across + c] + x[q * across + c];
            }
        }
        for q in 0..down {
            let (lo, hi) = span(q, (down, false), radius);
            for c in 0..across {
                let upto = |q: i64| upto(q, down, col[down * across + c], |m| col[m * across + c]);
                x[q * across + c] = (upto(hi) - upto(lo)) / (hi - lo) as f64;
            }
        }
    }
    x
}

/// The samples a box filter of `radius` sums for sample `q` of a line of `len` (round it where `round`): from `lo` up
/// to `hi` (not `hi`), shorter at the line's ends, past them round it.
fn span(q: usize, (len, round): (usize, bool), radius: usize) -> (i64, i64) {
    let (q, r, len) = (q as i64, radius as i64, len as i64);
    if round && 2 * r < len {
        (q - r, q + r + 1)
    } else if round {
        (0, len)
    } else {
        ((q - r).max(0), (q + r + 1).min(len))
    }
}

/// The sum of a line of `len` samples over its first `q` (past its ends, round it: `whole` for each time round), its
/// running sums `prefix`.
#[inline]
fn upto(q: i64, len: usize, whole: f64, prefix: impl Fn(usize) -> f64) -> f64 {
    let n = len as i64;
    let (turns, at) = if (0..n).contains(&q) { (0, q) } else { (q.div_euclid(n), q.rem_euclid(n)) };
    turns as f64 * whole + prefix(at as usize)
}

#[cfg(test)]
mod tests {
    use super::blur;

    /// Round a wrapped grid's rows the box filter has no seam: a step at the seam is smoothed as one inside the rows.
    #[test]
    fn the_blur_has_no_seam_round_a_globe() {
        let (across, down) = (16, 2);
        let v: Vec<f64> = (0..across * down).map(|k| if (k % across + 4) % across < 8 { 1.0 } else { 0.0 }).collect();
        let shifted: Vec<f64> = (0..across * down).map(|k| v[(k / across) * across + (k % across + 4) % across]).collect();
        let (a, b) = (blur(&v, (across, down, true), 2), blur(&shifted, (across, down, true), 2));
        let back: Vec<f64> = (0..across * down).map(|k| b[(k / across) * across + (k % across + across - 4) % across]).collect();
        assert!(a.iter().zip(&back).all(|(x, y)| (x - y).abs() < 1e-12), "the filter moves with the rows");
    }
}
