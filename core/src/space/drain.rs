//! The way liquid leaves the terrain's samples (laws.md 0 and 5): a priority flood from the open low ground that does
//! not raise the ground (Barnes, Lehman and Mulla 2014). It reaches the samples across their sides by the level their
//! liquid stands to, lowest first: a sample's own height where it drains, and under a closed basin's level that of the
//! basin's lowest pass (the highest ground on the lowest way out). Each sample's liquid runs to one of the neighbours
//! reached before it that its flood's surface falls to, by a fixed draw of the sample with a chance in proportion to
//! the fall (Fairfield and Leymarie 1991): across a corner only where both samples beside the corner lie lower too, so
//! no way passes over the ridge between them. Under a closed basin's level, and on a level plain, the surface is that
//! level raised along the way the flood came, by `FLOOD_RISE` to twice that a m by each sample's draw, so the ways run
//! to the pass (Planchon and Darboux 2001; Cordonnier, Bovy and Braun 2019) and not in straight lines along the grid;
//! elsewhere it is the ground's own height. The samples' ways (`space::samples`) and the law that
//! wears the ground (`space::wear`) both run on it.

use super::grid::Grid;
use super::network::NONE;
use crate::rng::{Purpose, Rng};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// The rise of the flood's surface per m along its way across a closed basin, m per m: it only orders the samples
/// under one level, so the way of each runs to the pass and no way runs in a circle; far below the ground's slopes.
const FLOOD_RISE: f64 = 1e-6;

/// A sample waiting in the flood, by its level and then its height on the flood's surface: the lowest first, then the
/// lowest index.
pub(super) struct Low(pub(super) f64, pub(super) f64, pub(super) usize);

impl Ord for Low {
    fn cmp(&self, o: &Self) -> Ordering {
        o.0.total_cmp(&self.0).then(o.1.total_cmp(&self.1)).then(o.2.cmp(&self.2))
    }
}
impl PartialOrd for Low {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl PartialEq for Low {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Low {}

/// What the flood finds: of each sample its height on the flood's surface and the level its liquid stands to, m (its
/// own height on ground that drains), the neighbour its liquid runs to (`NONE` where none lies lower: a sink of the
/// open low ground) and how far it lies, m, and its place in the order the flood reached them (`NONE` if it never
/// did); and the samples in that order, so each comes after the one its liquid runs to.
pub(super) struct Flood {
    pub(super) surface: Vec<f64>,
    pub(super) level: Vec<f64>,
    pub(super) to: Vec<u32>,
    pub(super) apart: Vec<f64>,
    pub(super) rank: Vec<u32>,
    pub(super) order: Vec<u32>,
}

impl Flood {
    /// Does sample `k` of heights `z` lie under its basin's level (under standing liquid, with no way down)?
    pub(super) fn under(&self, z: &[f64], k: usize) -> bool {
        self.level[k] > z[k]
    }

    /// The neighbours of sample `k` on grid `g` the flood reached before it (`Grid::ways`), the only ones liquid and
    /// load spread down to from it, so they spread in the flood's order.
    pub(super) fn earlier<'a>(&'a self, g: &'a Grid, k: usize) -> impl Iterator<Item = (usize, bool, f64)> + 'a {
        g.ways(k).filter(move |w| self.rank[w.0] < self.rank[k])
    }
}

/// The key of the draws of the ways down, apart from the terrain's other draws (`draws`).
const DRAW_KEY: u64 = u64::MAX - 64;

/// A fixed draw in [0, 1) for each of the `n` samples of the grid `by` samples a side to one, for `seed`: which of its
/// ways down a sample's liquid takes (`flood`).
pub(super) fn draws(seed: u64, by: usize, n: usize) -> Vec<f64> {
    (0..n).map(|k| Rng::new(seed, DRAW_KEY - by as u64, k as u64, Purpose::Terrain).f64()).collect()
}

/// The open low ground of heights `z` on grid `g` where its liquid stands at `stand`, m, where the flood starts
/// (`open_from`, from the lowest sample).
pub(super) fn open_low(g: &Grid, z: &[f64], stand: f64) -> Vec<bool> {
    open_from(g, z, stand, &[])
}

/// The open low ground of heights `z` on grid `g` where its liquid stands at `stand`, m: on a globe every sample under
/// `stand`; on an island those under it joined to the lowest of the samples `from` that lie under it, else to its
/// lowest sample, so ground under it inland is a closed basin too; and the lowest sample where none lies under it.
pub(super) fn open_from(g: &Grid, z: &[f64], stand: f64, from: &[usize]) -> Vec<bool> {
    let mut open: Vec<bool> = z.iter().map(|&h| h < stand && g.wrap).collect();
    if g.wrap && open.contains(&true) {
        return open;
    }
    let lowest = |ks: &mut dyn Iterator<Item = usize>| ks.min_by(|&a, &b| z[a].total_cmp(&z[b]).then(a.cmp(&b)));
    let start =
        lowest(&mut from.iter().copied().filter(|&k| !g.wrap && z[k] < stand)).or_else(|| lowest(&mut (0..z.len()))).expect("a sample");
    let mut todo = vec![start];
    open[start] = true;
    while let Some(k) = todo.pop() {
        for (j, _) in g.around(k) {
            if z[j] < stand && !open[j] {
                open[j] = true;
                todo.push(j);
            }
        }
    }
    open
}

/// The samples of the open low ground `open` of grid `g` where a flood starts (`flood`): all of them, or with `shore`
/// those beside land only (the rest it never reaches).
pub(super) fn starts(g: &Grid, open: &[bool], shore: bool) -> Vec<usize> {
    (0..g.n()).filter(|&i| open[i] && (!shore || g.around(i).any(|(j, _)| !open[j]))).collect()
}

/// The samples a slice of a flood takes (`Flooding::take`): about 15 ms in the page's worker, a 32nd of the flood of
/// the finest grid of a map 64 squares wide.
pub(super) const FLOOD_SLICE: usize = 1 << 15;

/// The flood of heights `z` on grid `g` from the samples `start` of the open low ground `open` (`Flood`, `starts`), run
/// to its end (`Flooding`).
pub(super) fn flood(g: &Grid, z: &[f64], open: &[bool], (start, draw): (&[usize], &[f64])) -> Flood {
    let mut f = Flooding::new(z, open, start);
    f.take(g, (z, draw), usize::MAX);
    f.end()
}

/// A flood under way (`Flood`): the sample of the lowest level first, then the lowest on the flood's surface, then the
/// least index. A neighbour across a side it reaches stands at its own height or the level the flood came at, the
/// higher, and on the surface at its own height or `FLOOD_RISE` times their distance times one and its draw higher than
/// the sample it was reached from, the higher, so each sample of land has a way down; of its ways down it takes one by
/// its draw (`pick`). It takes its samples a slice at a time (`take`), the same ones in the same order however it is
/// sliced, so a flood in slices is the flood run whole bit for bit. The starts wait in their own list, sorted so its
/// last is the lowest (`Low`), and the samples the flood reaches in a heap: the next is the lower of the two lowest, so
/// the flood takes them in the order one heap of all would, and the heap holds only the flood's edge.
pub(super) struct Flooding {
    surface: Vec<f64>,
    level: Vec<f64>,
    seen: Vec<bool>,
    to: Vec<u32>,
    apart: Vec<f64>,
    rank: Vec<u32>,
    order: Vec<u32>,
    first: Vec<Low>,
    heap: BinaryHeap<Low>,
    unseen: usize,
}

impl Flooding {
    /// The flood of heights `z` from the samples `start` of the open low ground `open`, none taken yet.
    pub(super) fn new(z: &[f64], open: &[bool], start: &[usize]) -> Flooding {
        let n = z.len();
        let mut first: Vec<Low> = start.iter().map(|&i| Low(z[i], z[i], i)).collect();
        first.sort_unstable();
        Flooding {
            surface: z.to_vec(),
            level: z.to_vec(),
            seen: open.to_vec(),
            to: vec![NONE; n],
            apart: vec![0.0; n],
            rank: vec![NONE; n],
            order: Vec::with_capacity(n),
            first,
            heap: BinaryHeap::new(),
            unseen: open.iter().filter(|&&o| !o).count(),
        }
    }

    /// Take the next `most` samples of the flood (all it has left where fewer) on grid `g`, of the heights `z` and the
    /// draws `draw` it was begun on (the same at every slice).
    pub(super) fn take(&mut self, g: &Grid, (z, draw): (&[f64], &[f64]), most: usize) {
        let mut down: Vec<(u32, f64, f64)> = Vec::with_capacity(8);
        for _ in 0..most {
            let Some(Low(l, s, i)) = self.next() else { return };
            self.rank[i] = self.order.len() as u32;
            self.order.push(i as u32);
            down.clear();
            for (j, corner, d) in g.ways(i) {
                // Reached before: no higher on the surface. A way down where it is lower; across a corner only from
                // ground that drains and where both samples beside the corner were reached before too, so the way
                // passes over no ridge between them.
                let rank = &self.rank;
                if rank[j] != NONE
                    && s > self.surface[j]
                    && (!corner || (l <= z[i] && g.corner_sides(i, j).iter().all(|&q| rank[q] != NONE)))
                {
                    down.push((j as u32, (s - self.surface[j]) / d, d));
                }
                if self.seen[j] || corner {
                    continue;
                }
                (self.seen[j], self.unseen) = (true, self.unseen - 1);
                (self.surface[j], self.level[j]) = (z[j].max(s + FLOOD_RISE * d * (1.0 + draw[j])), z[j].max(l));
                self.heap.push(Low(self.level[j], self.surface[j], j));
            }
            (self.to[i], self.apart[i]) = pick(&down, draw[i]);
        }
    }

    /// The next sample of the flood: the lower of the lowest start and the lowest of the heap.
    fn next(&mut self) -> Option<Low> {
        match (self.heap.peek(), self.first.last()) {
            (Some(h), Some(f)) if f > h => self.first.pop(),
            (Some(_), _) => self.heap.pop(),
            (None, _) => self.first.pop(),
        }
    }

    /// Has the flood taken all its samples?
    pub(super) fn done(&self) -> bool {
        self.first.is_empty() && self.heap.is_empty()
    }

    /// The samples the flood has left to take: the starts, its edge, and the ground it has not reached.
    pub(super) fn left(&self) -> usize {
        self.first.len() + self.heap.len() + self.unseen
    }

    /// The flood found, once it has taken all its samples.
    pub(super) fn end(self) -> Flood {
        assert!(self.done(), "a flood ends once it has taken all its samples");
        Flood { surface: self.surface, level: self.level, to: self.to, apart: self.apart, rank: self.rank, order: self.order }
    }
}

/// The way down a sample's liquid takes among `down` (each a neighbour, its fall over its distance and its distance,
/// m), by the sample's fixed draw `u` in [0, 1): each with a chance in proportion to its fall (Fairfield and Leymarie
/// 1991), so on an even slope the ways run on the mean along its fall and not along the grid; none where `down` is
/// empty.
fn pick(down: &[(u32, f64, f64)], u: f64) -> (u32, f64) {
    let all: f64 = down.iter().map(|w| w.1).sum();
    let mut below = 0.0;
    for &(j, fall, d) in down {
        below += fall / all;
        if u < below {
            return (j, d);
        }
    }
    down.last().map_or((NONE, 0.0), |&(j, _, d)| (j, d))
}

#[cfg(test)]
mod tests {
    use super::{draws, flood, open_low, starts, Flooding};
    use crate::rng::{Purpose, Rng};
    use crate::space::grid::Grid;

    /// A flood taken a few samples at a time (`Flooding::take`) is the flood run whole, to the last bit.
    #[test]
    fn a_flood_in_slices_is_the_flood_whole() {
        let (side, dy) = (48, 100.0);
        let g = Grid::new(side, side, false, dy, vec![dy; side]);
        let z: Vec<f64> = (0..g.n()).map(|k| 50.0 * Rng::new(1, 0, k as u64, Purpose::Terrain).f64() - 10.0).collect();
        let open = open_low(&g, &z, 0.0);
        let (start, draw) = (starts(&g, &open, false), draws(1, 1, g.n()));
        let whole = flood(&g, &z, &open, (&start, &draw));
        let mut sliced = Flooding::new(&z, &open, &start);
        while !sliced.done() {
            sliced.take(&g, (&z, &draw), 37);
        }
        let sliced = sliced.end();
        let bits = |v: &[f64]| v.iter().map(|x| x.to_bits()).collect::<Vec<u64>>();
        assert_eq!((&sliced.order, &sliced.to, &sliced.rank), (&whole.order, &whole.to, &whole.rank));
        assert_eq!(
            (bits(&sliced.surface), bits(&sliced.level), bits(&sliced.apart)),
            (bits(&whole.surface), bits(&whole.level), bits(&whole.apart))
        );
    }
}
