//! What the running world laid on the terrain's samples (laws.md 0 and 1.3): the samples' ground is the seed's
//! (`Terrain::samples`) plus the relief, the solid volume per area the load laid on each sample, m (as
//! `World::surface_z`), never under none, and what edits raised or lowered there (`shaped`, under none where they
//! lowered it). The load writes what it laid (`flow::runoff`): what settles at a sample lies on it, and what a cell's
//! runoff picks up comes first from its samples' relief; the edits write what they shaped (`World::shape`). The relief
//! says where in a cell its matter lies; the matter is booked in the cell's ground and bed nodes.

use super::samples::Samples;
use super::square::Square;
use super::terrain::SAMPLE_DEPTH;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::BTreeMap;
use std::ops::Index;

/// `len` numbers of which most are none, kept by the places that hold some (a relief's samples that something laid on or
/// shaped are few): read as a list of `len` numbers (`get`, `Index`, `iter`), in the order of the places.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layer {
    len: usize,
    some: BTreeMap<u32, f64>,
}

impl Layer {
    /// How many numbers it holds.
    pub fn size(&self) -> usize {
        self.len
    }
    /// It holds `n` numbers: the new ones none, those past `n` gone.
    pub fn resize(&mut self, n: usize) {
        self.some.retain(|&k, _| (k as usize) < n);
        self.len = n;
    }
    /// Number `k`, none past its length.
    pub fn get(&self, k: usize) -> Option<&f64> {
        (k < self.len).then(|| self.some.get(&(k as u32)).unwrap_or(&0.0))
    }
    /// Number `k` is `v` (none is kept as no place).
    pub fn set(&mut self, k: usize, v: f64) {
        assert!(k < self.len, "number {k} of {}", self.len);
        if v == 0.0 {
            self.some.remove(&(k as u32));
        } else {
            self.some.insert(k as u32, v);
        }
    }
    /// Every number, in order.
    pub fn iter(&self) -> impl Iterator<Item = &f64> {
        (0..self.len).map(|k| self.some.get(&(k as u32)).unwrap_or(&0.0))
    }
    /// The places that hold some, with what they hold, in order.
    pub fn some(&self) -> impl Iterator<Item = (usize, f64)> + '_ {
        self.some.iter().map(|(&k, &v)| (k as usize, v))
    }
}

impl Index<usize> for Layer {
    type Output = f64;
    fn index(&self, k: usize) -> &f64 {
        self.get(k).expect("a number of the layer")
    }
}

/// The relief of the samples (the module's doc): of each sample what the load laid on it, m, now and when the samples
/// were last built from it (`built`; none at all before the first lay or build), and what edits shaped of it, m
/// (`shaped`); of each cell how far its ground stood over the mean of its samples, the seed's with what had been laid
/// and shaped, at the last build, m (`offset`, `heights`); how many builds there were (`builds`, one each
/// `Config::build_years`, which the years of the build are read from); the version of the samples built from it, one
/// more at every build and every reshape after edits (`version`, by which built samples are kept, `Terrain::built`;
/// none: the seed's samples); the key of each pond of the samples last built, in the order of their numbers
/// (`ponds::keys`, by which the next build numbers its ponds, `ponds::renumber`); whether edits shaped it since the
/// samples were last built (`due`, not saved: a world read from a snapshot builds them from it); and whether what they
/// shaped since was worn as the edits settle (`worn`, `World::wear_edits`; not saved, as `due`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Relief {
    pub laid: Layer,
    pub built: Layer,
    pub shaped: Layer,
    pub offset: Vec<f64>,
    pub builds: u32,
    pub version: u32,
    pub ponds: Vec<u32>,
    pub due: bool,
    pub worn: bool,
}

impl Relief {
    /// `m` m laid on sample `k` of `n` samples.
    pub fn lay(&mut self, k: usize, m: f64, n: usize) {
        if self.laid.size() != n {
            self.laid.resize(n);
        }
        self.laid.set(k, self.laid[k] + m);
    }
    /// `m` m laid on sample `k` of `n` samples by a flow an edit made (a surge's sheet of what it scoured, `World::scour`):
    /// as the load lays it (`lay`), loose ground that settled, but in the samples at their next build at once (`built`,
    /// as a build takes it; `flow::build::reshape` after the edits), so no build finds it piled at a mouth (`since`).
    pub fn lay_built(&mut self, k: usize, m: f64, n: usize) {
        self.lay(k, m, n);
        if self.built.size() != n {
            self.built.resize(n);
        }
        self.built.set(k, self.built[k] + m);
        self.due = true;
    }
    /// At most `m` m taken from sample `k`'s relief, never under none: what was taken, m.
    pub fn take(&mut self, k: usize, m: f64) -> f64 {
        let Some(&at) = self.laid.get(k) else { return 0.0 };
        let taken = m.min(at).max(0.0);
        self.laid.set(k, at - taken);
        taken
    }
    /// What lies on sample `k`, m.
    pub fn at(&self, k: usize) -> f64 {
        self.laid.get(k).copied().unwrap_or(0.0)
    }
    /// What was laid on sample `k` since the samples were last built, m (less what was taken).
    pub fn since(&self, k: usize) -> f64 {
        self.at(k) - self.built.get(k).copied().unwrap_or(0.0)
    }
    /// `m` m shaped of sample `k` of `n` samples by an edit (raised; lowered where under none): the samples are due to
    /// be built again, and what edits shaped since to be worn.
    pub fn shape(&mut self, k: usize, m: f64, n: usize) {
        if self.shaped.size() != n {
            self.shaped.resize(n);
        }
        self.shaped.set(k, self.shaped[k] + m);
        (self.due, self.worn) = (true, false);
    }
    /// What edits shaped of sample `k`, m.
    pub fn shaped_at(&self, k: usize) -> f64 {
        self.shaped.get(k).copied().unwrap_or(0.0)
    }
    /// What the samples were last built with on sample `k` over the seed's height: what was laid by then and what edits
    /// shaped, m.
    pub fn ground(&self, k: usize) -> f64 {
        self.built.get(k).copied().unwrap_or(0.0) + self.shaped_at(k)
    }
}

/// The relief as saved: of each list its length and the samples that hold some, each with what it holds; the cells'
/// offsets, the builds, the version and the ponds' keys.
#[derive(Serialize, Deserialize)]
struct Sparse {
    laid: (u32, Vec<(u32, f64)>),
    built: (u32, Vec<(u32, f64)>),
    shaped: (u32, Vec<(u32, f64)>),
    offset: Vec<f64>,
    builds: u32,
    version: u32,
    ponds: Vec<u32>,
}

/// The length of `v` and its samples that hold some, in their order.
fn sparse(v: &Layer) -> (u32, Vec<(u32, f64)>) {
    (v.size() as u32, v.some().map(|(k, m)| (k as u32, m)).collect())
}

/// `n` samples, those of `v` holding what it says and the rest none.
fn dense((n, v): (u32, Vec<(u32, f64)>)) -> Layer {
    let mut d = Layer::default();
    d.resize(n as usize);
    v.iter().for_each(|&(k, m)| d.set(k as usize, m));
    d
}

impl Serialize for Relief {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        Sparse {
            laid: sparse(&self.laid),
            built: sparse(&self.built),
            shaped: sparse(&self.shaped),
            offset: self.offset.clone(),
            builds: self.builds,
            version: self.version,
            ponds: self.ponds.clone(),
        }
        .serialize(to)
    }
}

impl<'de> Deserialize<'de> for Relief {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Relief, D::Error> {
        let s = Sparse::deserialize(from)?;
        Ok(Relief {
            laid: dense(s.laid),
            built: dense(s.built),
            shaped: dense(s.shaped),
            offset: s.offset,
            builds: s.builds,
            version: s.version,
            ponds: s.ponds,
            due: false,
            worn: false,
        })
    }
}

/// The share of a square's side in samples the offsets of the cells are smoothed over, each way (`heights`).
const SMOOTH_SHARE: f64 = 0.5;
/// The passes of the box filter that smooths them: three give nearly a Gaussian's shape.
const SMOOTH_PASSES: usize = 3;
/// The rounds that smooth what the cells' means lack after the first smoothing: each takes most of the step left at
/// the cells' borders.
const SMOOTH_ROUNDS: usize = 8;

/// How the cells' offsets raise the samples (`lift`, `heights`): the offsets they are of (`Relief::offset`), and of each
/// sample the offsets spread smoothly and what its cell's mean then still lacked, m.
#[derive(Debug)]
pub(super) struct Lift {
    pub(super) offset: Vec<f64>,
    smooth: Vec<f64>,
    last: Vec<f64>,
}

/// The heights of the samples built from the seed's samples `seed` and the relief `r` as last built (`Relief::ground`),
/// raised by the cells' offsets as `l` spreads them (`lift`), m.
pub(super) fn heights(seed: &Samples, r: &Relief, l: &Lift) -> Vec<f64> {
    (0..seed.h.len()).map(|k| seed.h[k] + r.ground(k) + l.smooth[k] + l.last[k]).collect()
}

/// How the cells' offsets of the relief `r` (`Relief::offset`) raise the samples of the seed's samples `seed` of `map`
/// (`Lift`): each sample by its cell's offset, the offsets spread smoothly between the
/// cells (`SMOOTH_SHARE` of a square each way, `SMOOTH_PASSES` passes of a box filter, round a globe's rows), what the
/// cells' means then lack spread the same way `SMOOTH_ROUNDS` times, and each cell's raised by the constant it still
/// lacks, so that its samples' mean by area is its ground exactly.
pub(super) fn lift(seed: &Samples, map: &Square, r: &Relief) -> Lift {
    let n = seed.h.len();
    // Of each sample, the offset it takes and the group it is held to the mean of (its cell).
    let (mut target, mut group) = (vec![0.0; n], vec![0u32; n]);
    for (i, l) in map.leaves().iter().enumerate() {
        for f in l.split(SAMPLE_DEPTH) {
            let k = seed.index(&f);
            (target[k], group[k]) = (r.offset[i], i as u32);
        }
    }
    let cells = map.leaves().len();
    let side = (1usize << (SAMPLE_DEPTH - map.square_depth())) as f64;
    let radius = (SMOOTH_SHARE * side).round() as usize;
    // What each group's mean by area of `f` lacks of its own offset, at each of its samples.
    let lacks = |f: &[f64]| {
        let mut sums = vec![[0.0; 2]; cells];
        (0..n).for_each(|k| {
            let g = group[k] as usize;
            sums[g] = [sums[g][0] + seed.area(k), sums[g][1] + seed.area(k) * (target[k] - f[k])];
        });
        (0..n).map(|k| sums[group[k] as usize][1] / sums[group[k] as usize][0]).collect::<Vec<f64>>()
    };
    // The offsets smoothed, what the groups' means then lack smoothed and added, `SMOOTH_ROUNDS` times; then each group
    // raised by what it still lacks, so its mean is exact.
    let grid = (seed.across, seed.down, map.wrap);
    let mut smooth = blur(&target, grid, radius);
    for _ in 0..SMOOTH_ROUNDS {
        let more = blur(&lacks(&smooth), grid, radius);
        smooth.iter_mut().zip(more).for_each(|(f, m)| *f += m);
    }
    let last = lacks(&smooth);
    Lift { offset: r.offset.clone(), smooth, last }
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
    use super::{blur, Layer, Relief};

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

    /// A relief saved and read again is the same, also where a list holds only none.
    #[test]
    fn a_relief_reads_back_the_same() {
        let layer = |v: &[f64]| {
            let mut l = Layer::default();
            l.resize(v.len());
            v.iter().enumerate().for_each(|(k, &m)| l.set(k, m));
            l
        };
        let r = Relief {
            laid: layer(&[0.0; 4]),
            built: layer(&[0.0, 1.5, 0.0]),
            shaped: layer(&[-2.0, 0.0]),
            offset: vec![0.25],
            builds: 2,
            version: 3,
            ponds: vec![7, 2],
            due: false,
            worn: false,
        };
        let back: Relief = serde_json::from_str(&serde_json::to_string(&r).expect("saved")).expect("read");
        assert_eq!(back, r);
    }
}
