//! What the running world laid on the terrain's samples (laws.md 0 and 1.3): the samples' ground is the seed's
//! (`Terrain::samples`) plus the relief, the solid volume per area the load laid on each sample, m (as
//! `World::surface_z`), never under none, and what edits raised or lowered there (`shaped`, under none where they
//! lowered it). The load writes what it laid (`flow::runoff`): what settles at a sample lies on it, and what a cell's
//! runoff picks up comes first from its samples' relief; the edits write what they shaped (`World::shape`). The relief
//! says where in a cell its matter lies; the matter is booked in the cell's ground and bed nodes.

use super::transport::Drift;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::ops::Index;

/// Places of a block of a `Layer`: a bit of a word each.
const BLOCK: usize = 64;

/// `len` numbers of which most are none, kept by the places that hold some (a relief's samples that something laid on or
/// shaped are few): read as a list of `len` numbers (`get`, `Index`, `iter`), in the order of the places. A number is
/// found by the count of the places before it in its block (`Block`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layer {
    len: usize,
    blocks: Vec<Block>,
}

/// `BLOCK` places that follow each other: a bit for each that holds some, and their numbers in the order of the places.
#[derive(Clone, Debug, Default, PartialEq)]
struct Block {
    holds: u64,
    some: Vec<f64>,
}

impl Block {
    /// Whether place `at` holds some, and how many of the places before it do.
    fn find(&self, at: usize) -> (bool, usize) {
        (self.holds >> at & 1 == 1, (self.holds & ((1 << at) - 1)).count_ones() as usize)
    }
    /// Place `at` holds `v` (none is kept as no place).
    fn set(&mut self, at: usize, v: f64) {
        match self.find(at) {
            (true, q) if v == 0.0 => {
                self.some.remove(q);
                self.holds &= !(1 << at);
            }
            (true, q) => self.some[q] = v,
            (false, q) if v != 0.0 => {
                self.some.insert(q, v);
                self.holds |= 1 << at;
            }
            _ => (),
        }
    }
    /// The places that hold some, with what they hold, in order.
    fn each(&self) -> impl Iterator<Item = (usize, f64)> + '_ {
        (0..BLOCK).filter(|&at| self.holds >> at & 1 == 1).zip(self.some.iter().copied())
    }
}

impl Layer {
    /// How many numbers it holds.
    pub fn size(&self) -> usize {
        self.len
    }
    /// It holds `n` numbers: the new ones none, those past `n` gone.
    pub fn resize(&mut self, n: usize) {
        self.blocks.resize(n.div_ceil(BLOCK), Block::default());
        if let Some(last) = self.blocks.last_mut() {
            let kept = n - (n - 1) / BLOCK * BLOCK;
            last.some.truncate((0..kept).filter(|&at| last.find(at).0).count());
            last.holds &= u64::MAX >> (BLOCK - kept);
        }
        self.len = n;
    }
    /// Number `k`, none past its length.
    pub fn get(&self, k: usize) -> Option<&f64> {
        (k < self.len).then(|| {
            let block = &self.blocks[k / BLOCK];
            let (holds, q) = block.find(k % BLOCK);
            if holds {
                &block.some[q]
            } else {
                &0.0
            }
        })
    }
    /// Number `k` is `v` (none is kept as no place).
    pub fn set(&mut self, k: usize, v: f64) {
        assert!(k < self.len, "number {k} of {}", self.len);
        self.blocks[k / BLOCK].set(k % BLOCK, v);
    }
    /// Every number, in order.
    pub fn iter(&self) -> impl Iterator<Item = &f64> {
        (0..self.len).map(|k| &self[k])
    }
    /// The places that hold some, with what they hold, in order.
    pub fn some(&self) -> impl Iterator<Item = (usize, f64)> + '_ {
        self.blocks.iter().enumerate().flat_map(|(b, block)| block.each().map(move |(at, v)| (b * BLOCK + at, v)))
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
/// none: the seed's samples); the keys the ponds of the samples last built were numbered after
/// (`ponds::keys` of the ponds of the samples before them, `World::next_pond_keys`; `ponds::renumber`), so the relief
/// holds all they were built from; whether edits shaped it since the
/// samples were last built (`due`, not saved: a world read from a snapshot builds them from it); and whether what they
/// shaped since was worn as the edits settle (`worn`, `World::wear_edits`; not saved, as `due`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Relief {
    pub laid: Layer,
    pub built: Layer,
    pub shaped: Layer,
    /// Signed movement within each cell by the wind, m. The area integral over a cell is zero.
    pub wind: Layer,
    /// Newly wind-sorted deposit still present at each sample, m.
    pub sorted: Layer,
    /// Dry spells and transport capacity accrued since the last use, by cell.
    pub drift: Vec<Drift>,
    /// Latest surface wind that drove the transport, by air node, m/s east and south.
    pub gust: Vec<[f32; 2]>,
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
        self.built.get(k).copied().unwrap_or(0.0) + self.wind.get(k).copied().unwrap_or(0.0) + self.shaped_at(k)
    }
}

/// The relief as saved: of each list its length and the samples that hold some, each with what it holds; the cells'
/// offsets, the builds, the version and the ponds' keys.
#[derive(Serialize, Deserialize)]
struct Sparse {
    laid: (u32, Vec<(u32, f64)>),
    built: (u32, Vec<(u32, f64)>),
    shaped: (u32, Vec<(u32, f64)>),
    wind: (u32, Vec<(u32, f64)>),
    sorted: (u32, Vec<(u32, f64)>),
    drift: Vec<Drift>,
    gust: Vec<[f32; 2]>,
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
            wind: sparse(&self.wind),
            sorted: sparse(&self.sorted),
            drift: self.drift.clone(),
            gust: self.gust.clone(),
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
            wind: dense(s.wind),
            sorted: dense(s.sorted),
            drift: s.drift,
            gust: s.gust,
            offset: s.offset,
            builds: s.builds,
            version: s.version,
            ponds: s.ponds,
            due: false,
            worn: false,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{Layer, Relief};

    /// A layer reads as the plain list of its numbers after any run of numbers set, taken away and cut off, also over the
    /// ends of its blocks.
    #[test]
    fn a_layer_reads_as_its_list() {
        let (mut layer, mut list) = (Layer::default(), vec![0.0; 300]);
        layer.resize(300);
        for step in 0..2000usize {
            let (k, v) = (step * 7919 % 300, (step % 5) as f64);
            layer.set(k, v);
            list[k] = v;
        }
        for n in [300, 193, 192, 70, 128] {
            layer.resize(n);
            list.resize(n, 0.0);
            assert!(layer.iter().eq(&list), "{n} numbers");
            assert!(layer.some().eq(list.iter().copied().enumerate().filter(|x| x.1 != 0.0)), "the places of {n} numbers");
        }
        layer.resize(0);
        assert_eq!(layer, Layer::default());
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
            wind: layer(&[-0.25, 0.25]),
            sorted: layer(&[0.0, 0.25]),
            drift: vec![super::Drift { vector_m2: [3.0, -4.0], gross_m2: 7.0, axis_m2: [1.0, 2.0], dry_months: 11 }],
            gust: vec![[1.25, -2.0]],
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
