//! One lobe of the high stand (laws.md 0, `space::delta`): a mouth fills the liquid it runs into with its own load,
//! outward from where its channel comes in, in the order of least cost (Dijkstra): deeper liquid costs more to fill, so
//! a lobe follows a drowned valley and the shallows; where the waves are strong a step away from the coast costs more,
//! so they spread it along the shore; where they are weak a step on along the channel costs less, so the channel carries
//! it out (Wright and Coleman 1973; Galloway 1975). Each sample fills up to the lobe's top (`delta::top`), and a front
//! falls from the lobe's edge at the load's angle of rest (`shelf::FORESET`).

use super::delta::{Liquid, Mouth};
use super::grid::Grid;
use super::shelf::FORESET;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// The depth of liquid under a lobe's top over which filling costs it one step more, m.
const DEPTH_COST_M: f64 = 10.0;
/// How much more a step away from the coast costs where the waves are those of an open coast (β).
const ALONG_COAST: f64 = 3.0;
/// How much less a step on along the channel costs where no waves come (γ, under 1).
const DOWN_CHANNEL: f64 = 0.5;
/// The full top and eight halvings put the front within 1/256 of the load.
const FRONT_ROUNDS: usize = 9;

/// A sample waiting in a search: its key (a cost, a distance or a height) and the sample; the least first, then the
/// least index.
pub(super) struct Step(pub(super) f64, pub(super) usize);

impl Ord for Step {
    fn cmp(&self, o: &Self) -> Ordering {
        o.0.total_cmp(&self.0).then(o.1.cmp(&self.1))
    }
}
impl PartialOrd for Step {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl PartialEq for Step {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Step {}

/// Of each sample, the search that last reached it (a stamp, so a search costs only the samples it reaches) and what
/// it reached it at.
pub(super) struct Seen {
    stamp: Vec<u32>,
    at: Vec<f64>,
}

impl Seen {
    /// No sample of `n` reached.
    pub(super) fn new(n: usize) -> Seen {
        Seen { stamp: vec![u32::MAX; n], at: vec![0.0; n] }
    }
    /// What search `m` reached sample `k` at (infinite where it did not).
    fn get(&self, m: u32, k: usize) -> f64 {
        if self.stamp[k] == m {
            self.at[k]
        } else {
            f64::INFINITY
        }
    }
    /// Search `m` reaches sample `k` at `at`.
    fn set(&mut self, m: u32, k: usize, at: f64) {
        (self.stamp[k], self.at[k]) = (m, at);
    }
}

/// A lobe: the samples of its top, in the order filled, and of its front, each with the m³ it got.
pub(super) struct Lobe {
    pub(super) top: Vec<(usize, f64)>,
    pub(super) front: Vec<(usize, f64)>,
}

/// The lobe of mouth `mouth` (the `m`th) on the heights `built`, m: from its entry, each sample of the open low ground
/// in the order of least cost (the module's doc) filled up to its top until the load is laid, the last in part; then
/// its front at `FORESET` down from its edge (`front`), the load it takes moved from the samples filled last, so the
/// lobe holds the load exactly (none where it finds no more room: what it laid is the lobe's). `seen` holds the
/// searches' marks.
pub(super) fn fill(g: &Grid, built: &mut [f64], (liquid, mouth, m): (&Liquid, &Mouth, u32), (seen, near): (&mut Seen, &mut Seen)) -> Lobe {
    let (top, own) = (mouth.top, liquid.body[mouth.entry]);
    let mut heap = BinaryHeap::from([Step(0.0, mouth.entry)]);
    seen.set(m, mouth.entry, 0.0);
    let (mut left, mut filled) = (mouth.load, Vec::new());
    while let Some(Step(c, k)) = heap.pop() {
        if left <= 0.0 {
            break;
        }
        if c > seen.get(m, k) {
            continue;
        }
        let put = ((top - built[k]).max(0.0) * g.area(k)).min(left);
        if put > 0.0 {
            built[k] += put / g.area(k);
            left -= put;
            filled.push((k, put));
        }
        for (j, d) in g.around(k).filter(|&(j, _)| liquid.body[j] == own) {
            let cost = c + d * step(g, (k, j), (liquid, mouth), (top - built[j]).max(0.0));
            if cost < seen.get(m, j) {
                seen.set(m, j, cost);
                heap.push(Step(cost, j));
            }
        }
    }
    let front = front(g, built, (liquid, top, m, own), &mut filled, near);
    Lobe { top: filled, front }
}

/// The samples of a channel a mouth's heading is read along, upstream of its mouth.
const HEADING_SAMPLES: usize = 4;

/// The way the channel at sample `k` comes into sample `entry` of grid `g`, a unit vector east and south: from the
/// sample `HEADING_SAMPLES` up its main channel (`up` of each sample, `NONE` for none) to the entry.
pub(super) fn heading(g: &Grid, up: impl Fn(usize) -> u32, (k, entry): (usize, usize)) -> [f64; 2] {
    let mut from = k;
    for _ in 0..HEADING_SAMPLES {
        if up(from) == super::network::NONE {
            break;
        }
        from = up(from) as usize;
    }
    let v = offset(g, from, entry);
    let len = v[0].hypot(v[1]);
    if len > 0.0 {
        [v[0] / len, v[1] / len]
    } else {
        [0.0; 2]
    }
}

/// The east and south of a step of grid `g` from sample `k` to sample `j`, m: across a globe's seam the short way.
pub(super) fn offset(g: &Grid, k: usize, j: usize) -> [f64; 2] {
    let (rk, ck, rj, cj) = ((k / g.across) as i64, (k % g.across) as i64, (j / g.across) as i64, (j % g.across) as i64);
    let mut dc = cj - ck;
    if g.wrap && 2 * dc.abs() > g.across as i64 {
        dc -= dc.signum() * g.across as i64;
    }
    [dc as f64 * g.dx[j / g.across], (rj - rk) as f64 * g.dy]
}

/// The cost of a step from sample `k` to sample `j` of grid `g` per m of it, for the lobe of `mouth` over `liquid`, where
/// `j` lies `depth` m under its top: one, and more by the depth over `DEPTH_COST_M`; more by `ALONG_COAST` times how
/// open `j` lies to the waves times the square of how far the step leads away from the coast; less by `DOWN_CHANNEL`
/// times how sheltered `j` lies times how far the step leads on along the channel.
fn step(g: &Grid, (k, j): (usize, usize), (liquid, mouth): (&Liquid, &Mouth), depth: f64) -> f64 {
    let s = offset(g, k, j);
    let len = s[0].hypot(s[1]);
    let s = [s[0] / len, s[1] / len];
    let (out, on) = (s[0] * liquid.seaward[j][0] + s[1] * liquid.seaward[j][1], s[0] * mouth.heading[0] + s[1] * mouth.heading[1]);
    let e = liquid.exposed[j];
    (1.0 + depth / DEPTH_COST_M) * (1.0 + ALONG_COAST * e * out * out) * (1.0 - DOWN_CHANNEL * (1.0 - e) * on.max(0.0))
}

/// The front falls at FORESET from the samples of the top, in fill order.
/// Find how much of the top can stand with that slope on the available load.
/// Keep the upper bracket (too much front) and thin its front to fit. Neither
/// the top nor the front can rise past the height of the flood.
fn front(
    g: &Grid,
    built: &mut [f64],
    (liquid, top, m, own): (&Liquid, f64, u32, u32),
    filled: &mut Vec<(usize, f64)>,
    near: &mut Seen,
) -> Vec<(usize, f64)> {
    let load: f64 = filled.iter().map(|f| f.1).sum();
    if load == 0.0 {
        return Vec::new();
    }
    // The footprints are nested. Raising a sample adds a source to the slope,
    // so the volume of the top and the front together increases with the top.
    let bed: Vec<_> = filled.iter().map(|&(k, v)| (k, built[k] - v / g.area(k), v)).collect();
    let set = |volume: f64, h: &mut [f64], top: &mut Vec<(usize, f64)>| {
        top.clear();
        let mut left = volume;
        for &(k, z, room) in &bed {
            let put = room.min(left);
            h[k] = z + put / g.area(k);
            if put > 0.0 {
                top.push((k, put));
                left -= put;
            }
        }
    };
    let (mut lo, mut hi) = (0.0, load);
    let (mut ring, mut scale) = (Vec::new(), 0.0);
    let mut volume = hi;
    for round in 0..FRONT_ROUNDS {
        let id = (m as usize * FRONT_ROUNDS + round) as u32;
        if round > 0 {
            set(volume, built, filled);
        }
        let mut face = slope(g, built, (liquid, id, own), filled, near);
        let mut wanted = 0.0;
        for (k, rise) in &mut face {
            *rise = rise.min((top - built[*k]).max(0.0)) * g.area(*k);
            wanted += *rise;
        }
        let left = load - volume;
        if wanted >= left {
            hi = volume;
            ring = face;
            scale = if wanted > 0.0 { left / wanted } else { 0.0 };
            if wanted == left {
                break;
            }
        } else {
            lo = volume;
        }
        volume = (lo + hi) * 0.5;
    }
    set(hi, built, filled);
    for (k, put) in &mut ring {
        *put *= scale;
        built[*k] += *put / g.area(*k);
    }
    ring.retain(|&(_, put)| put > 0.0);
    ring
}

/// The samples of the liquid of the body `own` round a lobe whose samples are `filled` on the heights `built` that its
/// front raises, each with how much, m: from the lobe out, each to the height of the lobe's sample it is reached from
/// less `FORESET` times how far it lies, the highest such height (search `id` of `near`, which holds the heights,
/// negated), down to where that meets the bed.
fn slope(g: &Grid, built: &[f64], (liquid, id, own): (&Liquid, u32, u32), filled: &[(usize, f64)], near: &mut Seen) -> Vec<(usize, f64)> {
    filled.iter().for_each(|&(k, _)| near.set(id, k, -built[k]));
    let mut heap: BinaryHeap<Step> = filled.iter().map(|&(k, _)| Step(-built[k], k)).collect();
    let mut ring = Vec::new();
    while let Some(Step(c, k)) = heap.pop() {
        if c > near.get(id, k) {
            continue;
        }
        let at = -c;
        for (j, len) in g.around(k) {
            let hj = at - FORESET * len;
            if liquid.body[j] == own && hj > built[j] && -hj < near.get(id, j) {
                near.set(id, j, -hj);
                heap.push(Step(-hj, j));
            }
        }
        if at > built[k] {
            ring.push((k, at - built[k]));
        }
    }
    ring.sort_by_key(|r| r.0);
    ring.dedup_by_key(|r| r.0);
    ring
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A front above a deep bed can draw down the whole lobe. Its load still
    /// fits in the original footprint and no column may stand above its top.
    #[test]
    fn a_front_keeps_its_load_below_its_top() {
        let g = Grid::new(5, 5, false, 1.0, vec![1.0; 5]);
        let liquid = Liquid::new(&g, (vec![true; g.n()], vec![0.0; g.n()]), (vec![0.0; g.n()], vec![0; g.n()]));
        let mut built = vec![-10.0; g.n()];
        let mouth = Mouth { entry: 12, load: 50.0, top: 0.0, heading: [1.0, 0.0] };
        let mut seen = (Seen::new(g.n()), Seen::new(g.n()));
        let lobe = fill(&g, &mut built, (&liquid, &mouth, 0), (&mut seen.0, &mut seen.1));
        let laid = lobe.top.iter().chain(&lobe.front).map(|p| p.1).sum::<f64>();
        assert!((laid - mouth.load).abs() < 1e-9);
        assert!(built.iter().all(|&h| h <= mouth.top + 1e-9));
    }

    /// A partially filled top sample can also receive the front from its higher neighbour.
    #[test]
    fn front_reaches_a_partly_filled_top() {
        let g = Grid::new(2, 1, false, 1.0, vec![1.0]);
        let liquid = Liquid::new(&g, (vec![true; g.n()], vec![0.0; g.n()]), (vec![0.0; g.n()], vec![0; g.n()]));
        let mut built = vec![-10.0; g.n()];
        let mouth = Mouth { entry: 0, load: 11.0, top: 0.0, heading: [1.0, 0.0] };
        let mut seen = (Seen::new(g.n()), Seen::new(g.n()));
        let lobe = fill(&g, &mut built, (&liquid, &mouth, 0), (&mut seen.0, &mut seen.1));
        let laid = lobe.top.iter().chain(&lobe.front).map(|p| p.1).sum::<f64>();
        assert!((laid - mouth.load).abs() < 1e-9);
        assert!((built.iter().map(|h| h + 10.0).sum::<f64>() - mouth.load).abs() < 1e-9);
        assert!(built.iter().all(|&h| h <= mouth.top + 1e-9));
        let step = mouth.load / (1 << (FRONT_ROUNDS - 1)) as f64;
        let upper = (((mouth.load + FORESET) / 2.0) / step).ceil() * step;
        assert!((built[0] - (-10.0 + upper)).abs() < 1e-9);
        assert!((built[1] - (-10.0 + mouth.load - upper)).abs() < 1e-9);
    }
}
