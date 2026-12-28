//! The terrain's samples and its ponds.

use super::build::leaf_at;
use crate::math::central;
use crate::space::network::NONE;
use crate::space::relief::Relief;
use crate::space::square::Square;
use crate::space::tree::BLOCK;
use crate::space::wear::Books;
use crate::space::Leaf;

/// The samples of a map for one seed: its width and height in samples, and of each sample row by row its height, m;
/// the terrain's channels on them (`space::network`): the sample its liquid runs to (`network::NONE` for a sink of the
/// open low ground), the area that drains through it, m², and its neighbour upstream that the most drains through
/// (`NONE` where none runs to it), and the samples in the order the flood reached them (each after the one its liquid
/// runs to), and how far it lies from the sample its liquid runs to, m (none where it runs to none); the
/// pond each lies in (`NONE` on ground that drains), and the ponds; the make of each sample's bed at its surface
/// (`space::strata`, as the wear left it); the depth of its loose ground the wear left, m, how much of it settled in
/// the wear's last stage, m (all of it on the open low ground), and how long it has lain, years (`mantle::age`); and
/// the volumes the wear moved (`wear::Books`); and how much liquid gathers at each, its topographic wetness index
/// ln(a / tan β) (`sample_index`); the channel law of the terrain (`Terrain::channel`); and what edits had shaped of
/// each sample when these were built from the relief, m (`Relief::shaped`; none for the seed's).
#[derive(Clone, Debug)]
pub struct Samples {
    pub seed: u64,
    pub(super) depth: u8,
    pub across: usize,
    pub down: usize,
    pub h: Vec<f64>,
    pub to: Vec<u32>,
    pub order: Vec<u32>,
    pub up: Vec<f64>,
    pub main: Vec<u32>,
    pub run: Vec<f64>,
    pub pond: Vec<u32>,
    pub ponds: Vec<Pond>,
    pub make: Vec<u8>,
    pub loose: Vec<f64>,
    pub settled: Vec<f64>,
    pub age: Vec<f64>,
    /// Inherited and newly sorted wind deposit, m. Empty when neither is present.
    pub dune: Vec<f64>,
    pub books: Books,
    pub twi: Vec<f64>,
    pub channel: [f64; 2],
    /// The area of a sample of each row, m² (`Square::place_of`, found with the samples): a sample's is its row's.
    pub rows: Vec<f64>,
    pub shaped: Vec<f64>,
}

/// A pond: the samples of one closed basin that lie under its level, where liquid stands at one level before it runs
/// over the basin's lowest pass. Its pass is the first sample out of it on the way its liquid leaves by, and the level
/// is that of the pass, m. The open low ground is ponds too, one for each part of it joined through its samples (an
/// island's one): its liquid leaves by no pass (`network::NONE`) and stands at any level (infinite). A place of the
/// list no pond holds (`ponds::renumber`) has no pass and no level (NaN).
#[derive(Clone, Copy, Debug)]
pub struct Pond {
    pub pass: u32,
    pub level: f64,
}

impl Samples {
    /// The depth of each sample below its air block.
    pub fn depth(&self) -> u8 {
        self.depth
    }

    /// The key of each place of the ponds, numbered after the keys `was` (`ponds::kept_keys`): the first of its pond's
    /// samples, and for an empty place the key it had.
    pub fn pond_keys(&self, was: &[u32]) -> Vec<u32> {
        crate::space::ponds::kept_keys(&self.pond, self.ponds.len(), was)
    }
    /// The keys `was` of the places of its ponds (`Relief::ponds`) for a build of the years to number its ponds after:
    /// the empty places dropped where they are too many (`ponds::compact`).
    pub fn compact_keys(&self, was: &[u32]) -> Vec<u32> {
        crate::space::ponds::compact(was, &self.ponds)
    }
    /// The samples of the open low ground (the ponds of no pass).
    pub fn open_samples(&self) -> Vec<usize> {
        (0..self.pond.len()).filter(|&k| self.pond[k] != NONE && self.ponds[self.pond[k] as usize].pass == NONE).collect()
    }

    /// The side of a sample from north to south on `map`, m.
    pub fn side_m(&self, map: &Square) -> f64 {
        map.length(self.depth)
    }

    /// The area of sample `k`, m² (its row's, `rows`).
    #[inline]
    pub fn area(&self, k: usize) -> f64 {
        self.rows[k / self.across]
    }

    /// The mean by area of `x(samples, k)` over the samples `k` of leaf `l` (of the map's sample depth or coarser).
    pub fn over(&self, l: Leaf, x: impl Fn(&Samples, usize) -> f64) -> f64 {
        self.mean_of(l.split(self.depth).map(|f| self.index(&f)), x)
    }

    /// The mean of `x` over the samples `ks`, by their area.
    pub fn mean_of(&self, ks: impl Iterator<Item = usize>, x: impl Fn(&Samples, usize) -> f64) -> f64 {
        let (area, sum) = ks.map(|k| (self.area(k), x(self, k))).fold((0.0, 0.0), |(a, sum), (da, v)| (a + da, sum + da * v));
        sum / area
    }

    /// The mean rise of the ground toward the south over leaf `l` of `map`, m per m: by area over the samples it covers,
    /// each its central difference north to south (one-sided at the map's edge). It is what the sun on a cell reads of
    /// the way the cell faces (`flow::on_slope`).
    pub fn rise_south(&self, map: &Square, l: Leaf) -> f64 {
        let dy = self.side_m(map);
        let at = |f: &Leaf| {
            let k = self.index(f);
            central(k / self.across, self.down, |r| self.h[r * self.across + k % self.across], dy)
        };
        let (area, sum) =
            l.split(self.depth).map(|f| (self.area(self.index(&f)), at(&f))).fold((0.0, 0.0), |(a, by), (da, r)| (a + da, by + da * r));
        sum / area
    }

    /// What edits of the relief `r` shaped of sample `k` since these samples were built, m (`Relief::shaped`).
    pub fn shaped_since(&self, r: &Relief, k: usize) -> f64 {
        r.shaped_at(k) - self.shaped.get(k).copied().unwrap_or(0.0)
    }

    /// The height of the ground of sample `k` as it stands, m: as built, with what edits of the relief `r` shaped since
    /// (`shaped_since`).
    pub fn height_now(&self, r: &Relief, k: usize) -> f64 {
        self.h[k] + self.shaped_since(r, k)
    }

    /// The slope of sample `k` to the sample its liquid runs to, rise over run (none where it runs to none or uphill).
    pub fn slope(&self, k: usize) -> f64 {
        if self.to[k] == NONE {
            0.0
        } else {
            (self.h[k] - self.h[self.to[k] as usize]).max(0.0) / self.run[k]
        }
    }

    /// The leaf of sample `k` (the map's sample depth).
    pub fn leaf(&self, k: usize) -> Leaf {
        leaf_at(self.across, k, self.depth)
    }

    /// The index of the sample over leaf `l` of the map's sample depth.
    pub fn index(&self, l: &Leaf) -> usize {
        let side = BLOCK >> self.depth;
        (l.y / side) as usize * self.across + (l.x / side) as usize
    }
}
