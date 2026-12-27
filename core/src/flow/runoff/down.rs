//! The load's way down a block of trees of key samples (`trees::Trees`): the pools of its key samples, what each cell's
//! pick-up brings them, and what each settles and passes on (`Way::follow`).

use super::carriage::{Carriage, End, Shares, CLASS_COUNT};
use super::pick::Work;
use crate::{
    space::{network::NONE, samples::Samples},
    units::G_PER_KG,
    World,
};

/// The pools of a block's key samples: of each its row (mol of each solid substance, then the heat, J; `width`
/// numbers a key); and of each class the volume that came in at the top of its reach (from the key samples above and
/// what was picked up above it), that was picked up along its own reach, and that settled on the samples between it
/// and the key sample above (`Carriage::skip`), m³. The pass takes each pool once and leaves it none, so one room serves
/// a thread's blocks in turn.
#[derive(Default)]
pub(super) struct Pools {
    rows: Vec<f64>,
    came: Vec<[f64; CLASS_COUNT]>,
    own: Vec<[f64; CLASS_COUNT]>,
    dropped: Vec<[f64; CLASS_COUNT]>,
    width: usize,
}

impl Pools {
    /// Room for `keys` pools at least, all none.
    fn grow(&mut self, keys: usize, width: usize) {
        self.width = width;
        if self.came.len() < keys {
            self.rows.resize(keys * width, 0.0);
            [&mut self.came, &mut self.own, &mut self.dropped].into_iter().for_each(|v| v.resize(keys, [0.0; CLASS_COUNT]));
        }
    }
    /// Row `row` into pool `q`.
    fn add(&mut self, q: usize, row: &[f64]) {
        self.rows[q * self.width..(q + 1) * self.width].iter_mut().zip(row).for_each(|(a, b)| *a += b);
    }
    /// Pool `q`, taken: its row into `row`, and what came in, what its own reach picked up and what settled above.
    fn take(&mut self, q: usize, row: &mut [f64]) -> [[f64; CLASS_COUNT]; 3] {
        let at = &mut self.rows[q * self.width..(q + 1) * self.width];
        row.copy_from_slice(at);
        at.fill(0.0);
        [std::mem::take(&mut self.came[q]), std::mem::take(&mut self.own[q]), std::mem::take(&mut self.dropped[q])]
    }
}

/// What a key sample did in the month: whether any load came to it, the volume of each class it settled, m³, and of all;
/// what its cell's main channel carries, g per m³ of its liquid, where it is that; and the load that came in where it is
/// a way's end in a body, kg.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Passed {
    pub(super) held: bool,
    pub(super) settled: [f64; CLASS_COUNT],
    pub(super) gone: f64,
    pub(super) main: f32,
    pub(super) kg: f64,
}

/// What the ways down read, for every block alike: the world, its samples and its carriage, what ran through each sample (mol and
/// kg), the work and what each cell picked up (rows of the solids then the heat), of each solid its molar volume, m³/mol,
/// and its molar mass, kg/mol, and the index of each key sample's fork in the world's forks (or `NONE`).
pub(super) struct Way<'a> {
    pub(super) w: &'a World,
    pub(super) samples: &'a Samples,
    pub(super) c: &'a Carriage,
    pub(super) flux: &'a [[f64; 2]],
    pub(super) work: &'a Work,
    pub(super) picked: &'a [f64],
    pub(super) sol_v: Vec<f64>,
    pub(super) mm: Vec<f64>,
    pub(super) forks: Vec<u32>,
}

/// The sum of `row`'s mol, each by its number of `by`.
pub(super) fn weigh(row: &[f64], by: &[f64]) -> f64 {
    row.iter().zip(by).map(|(m, v)| m * v).sum()
}

impl Way<'_> {
    /// The share of what its cell picked up that goes to pair `p` (`Carriage::pairs`), as a row into `row`: by its share of
    /// the cell's work. Whether any does.
    pub(super) fn share(&self, p: usize, row: &mut [f64]) -> bool {
        let (i, [above, own], width) = (self.c.pairs[p].cell as usize, self.work.pairs[p], row.len());
        let share = (above + own) / self.work.cells[i];
        if above + own > 0.0 {
            row.iter_mut().zip(&self.picked[i * width..(i + 1) * width]).for_each(|(r, m)| *r = m * share);
        }
        above + own > 0.0
    }

    /// What each cell picked up into the pools of block `b` (`Pools`), each class by the cell's texture: what a key sample's
    /// own reach picked up passes it by R, what was picked up above it comes in at the top of the reach.
    fn gather(&self, b: usize, pools: &mut Pools, row: &mut [f64]) {
        let t = &self.c.trees;
        for (q, &key) in t.keys[t.starts[b]..t.starts[b + 1]].iter().enumerate() {
            for p in self.c.pairs_at[key as usize] as usize..self.c.pairs_at[key as usize + 1] as usize {
                if !self.share(p, row) {
                    continue;
                }
                let ([above, own], v) = (self.work.pairs[p], weigh(row, &self.sol_v));
                let t = &self.w.soil[self.c.pairs[p].cell as usize].texture;
                for (l, part) in [t.fine, t.middle(), t.coarse].into_iter().enumerate() {
                    pools.came[q][l] += v * part * above / (above + own);
                    pools.own[q][l] += v * part * own / (above + own);
                }
                pools.add(q, row);
            }
        }
    }

    /// The load down block `b`: each key sample, after those whose ways lead to it, settles its share of each class
    /// (`soil::passes`), and its pool's rest goes on to the next; where a way ends, all of it settles. What each did goes into
    /// `done`, and the row of each that crosses to another cell into `crossed`, both in the order of the block.
    pub(super) fn follow(&self, b: usize, pools: &mut Pools, done: &mut [Passed], crossed: &mut [f64]) {
        let (c, t, width) = (self.c, &self.c.trees, self.sol_v.len() + 1);
        let (start, mut row) = (t.starts[b], vec![0.0; width]);
        pools.grow(done.len(), width);
        self.gather(b, pools, &mut row);
        let mut crossed = crossed.chunks_exact_mut(width);
        for (at, passed) in done.iter_mut().enumerate() {
            let q = t.keys[start + at] as usize;
            let [came, own, dropped] = pools.take(at, &mut row);
            let link = if c.link[q] == NONE { None } else { crossed.next() };
            let (k, i) = (c.keys[q] as usize, c.cell[q] as usize);
            *passed = Passed::default();
            if c.main[i] == q as u32 {
                passed.main = main_load(self.w, i, weigh(&row, &self.mm), self.flux[k][0]);
            }
            let all: f64 = came.iter().chain(&own).chain(&dropped).sum();
            passed.held = came.iter().chain(&own).chain(&dropped).any(|&v| v != 0.0);
            let mut out = step(came, own, &c.shares[q]);
            if passed.held && c.end[q] == End::On {
                let room = c.room[q] - self.w.relief.since(k) * self.samples.area(k);
                fill_room(&mut out, [came, own, dropped], room);
            }
            let on: f64 = out.iter().sum();
            passed.settled = std::array::from_fn(|l| came[l] + own[l] + dropped[l] - out[l]);
            passed.gone = all - on;
            if matches!(c.end[q], End::Open | End::Body) {
                passed.kg = weigh(&row, &self.mm);
            }
            let goes = c.end[q] == End::On && on > 0.0;
            row.iter_mut().for_each(|m| *m *= if goes { (on / all).min(1.0) } else { 0.0 });
            if let Some(link) = link {
                link.copy_from_slice(&row);
            }
            if goes {
                self.pass_on(q, start, (&mut row, out), pools);
            }
        }
    }

    /// What leaves key sample `q`, `row` and `out` m³ of each class, goes to the next key sample's pool of the block that
    /// starts at `start`; what the samples between take settles there. Where its liquid forks, a share takes the other branch.
    fn pass_on(&self, q: usize, start: usize, (row, out): (&mut [f64], [f64; CLASS_COUNT]), pools: &mut Pools) {
        let (c, at) = (self.c, |key: usize| self.c.trees.at[key] as usize - start);
        let next = at(c.next[q] as usize);
        let arrives = |l: usize, o: f64| o * f64::from(c.skip[q][l]);
        let Some(fork) = super::forks::at(self.w, &self.forks, q) else {
            pools.add(next, row);
            for (l, &o) in out.iter().enumerate() {
                (pools.came[next][l], pools.dropped[next][l]) =
                    (pools.came[next][l] + arrives(l, o), pools.dropped[next][l] + o - arrives(l, o));
            }
            return;
        };
        let (via, share) = (c.place[fork.via as usize] as usize, fork.share as f64);
        debug_assert!(via > q && c.cell[via] == c.cell[q] && c.link[q] == NONE);
        let alternate: Vec<f64> = row.iter().map(|&m| m * share).collect();
        row.iter_mut().zip(&alternate).for_each(|(m, part)| *m -= part);
        pools.add(at(via), &alternate);
        pools.add(next, row);
        for (l, &o) in out.iter().enumerate() {
            let (other, primary) = (o * share, o - o * share);
            pools.came[at(via)][l] += other;
            pools.came[next][l] += arrives(l, primary);
            pools.dropped[next][l] += primary - arrives(l, primary);
        }
    }
}

/// What leaves a key sample, `out` m³ of each class, when what would settle there fills more than its room `room`, m³
/// (`Carriage::room`), of what came in, was picked up along its reach and settled from above (`dropped`): every class
/// settles by the share of what it would that the room takes, the rest passes on (the threshold channel, Parker 1978:
/// a sample rises no steeper than the slope at which nothing settles).
fn fill_room(out: &mut [f64; CLASS_COUNT], [came, own, dropped]: [[f64; CLASS_COUNT]; 3], room: f64) {
    let wanted: [f64; CLASS_COUNT] = std::array::from_fn(|l| came[l] + own[l] + dropped[l] - out[l]);
    let all: f64 = wanted.iter().sum();
    if all > room.max(0.0) {
        let share = room.max(0.0) / all;
        out.iter_mut().zip(wanted).for_each(|(o, x)| *o += x * (1.0 - share));
    }
}

/// What of a pool leaves a key sample of shares `sh`, m³ of each class: of what came in at the top of its reach,
/// `came`, the share that passes, and of what was picked up along it, `own`, the share of that (`Shares`).
fn step(came: [f64; CLASS_COUNT], own: [f64; CLASS_COUNT], sh: &Shares) -> [f64; CLASS_COUNT] {
    std::array::from_fn(|l| came[l] * f64::from(sh[0][l]) + own[l] * f64::from(sh[1][l]))
}

/// The load in cell `i`'s main channel, g per m³ of its liquid, from the load that passes there, `kg`, and the liquid,
/// `mol`, in the month.
fn main_load(w: &World, i: usize, kg: f64, mol: f64) -> f32 {
    let per_m3 = w.liquid_in(i, |k| w.g(k, i)).map_or(0.0, |l| l.1);
    if per_m3 > 0.0 && mol > 0.0 {
        (G_PER_KG * kg / (mol / per_m3)) as f32
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::{fill_room, step, Shares, CLASS_COUNT};
    use crate::soil::{passes, threshold_slope, CLASSES};

    /// A reach of a channel in which a flood of `q` m³/s a m of width runs `depth` m deep down `slope`, `run` m long,
    /// over particles 1.65 times the liquid's weight (a common rock's particles), at 9.81 m/s²: its shares.
    fn reach(slope: f64) -> Shares {
        let (q, depth, run, g) = (1.4, 1.9, 125.0, 9.81);
        passes((g * depth * slope).sqrt(), q, run, 1.65, g).map(|r| r.map(|x| x as f32))
    }

    /// A load of each class carried down a chain of reaches of `slopes`, each picking up `got` m³ of each class: what
    /// settles in each, and what leaves the last.
    fn down(slopes: &[f64], load: [f64; CLASS_COUNT], got: [f64; CLASS_COUNT]) -> (Vec<[f64; CLASS_COUNT]>, [f64; CLASS_COUNT]) {
        let mut came = load;
        let settled = slopes
            .iter()
            .map(|&s| {
                let out = step(came, got, &reach(s));
                let left = std::array::from_fn(|l| came[l] + got[l] - out[l]);
                came = out;
                left
            })
            .collect();
        (settled, came)
    }

    /// A load carried down a steep reach and then a flat plain: the coarse class passes the steep reaches and settles
    /// on the plain, the fine passes both; what came in and was picked up is what settled and what left.
    #[test]
    fn a_load_settles_where_its_flow_slows() {
        let slopes: Vec<f64> = (0..20).map(|r| if r < 10 { 0.02 } else { 1e-4 }).collect();
        let (load, got) = ([1.0; CLASS_COUNT], [0.01; CLASS_COUNT]);
        let (settled, out) = down(&slopes, load, got);
        let (steep, flat) = settled.split_at(10);
        let sum = |part: &[[f64; CLASS_COUNT]], l: usize| part.iter().map(|x| x[l]).sum::<f64>();
        assert!(
            sum(steep, 2) < 1e-3 * sum(flat, 2),
            "coarse settles on the plain, not the steep reaches: {} {}",
            sum(steep, 2),
            sum(flat, 2)
        );
        assert!(sum(flat, 2) > 0.5 && out[0] > 0.9, "most coarse settles on the plain ({}), most fine passes ({})", sum(flat, 2), out[0]);
        for l in 0..CLASS_COUNT {
            let came = load[l] + got[l] * slopes.len() as f64;
            assert!((came - sum(&settled, l) - out[l]).abs() < 1e-12, "class {l} is kept");
        }
    }

    /// Down a channel that grows ever flatter the coarse class settles first: the mean size of what settles falls
    /// along it.
    #[test]
    fn coarse_settles_before_fine() {
        let slopes: Vec<f64> = (0..20).map(|r| 1e-2 * 10f64.powf(-0.3 * r as f64)).collect();
        let (settled, _) = down(&slopes, [1.0; CLASS_COUNT], [0.0; CLASS_COUNT]);
        // The mean log-size of each class.
        let size = CLASSES.map(|[a, b]| (a * b).sqrt().ln());
        let mean: Vec<f64> = settled
            .iter()
            .filter(|x| x.iter().sum::<f64>() > 0.0)
            .map(|x| x.iter().zip(size).map(|(v, s)| v * s).sum::<f64>() / x.iter().sum::<f64>())
            .collect();
        let falls = mean.windows(2).all(|m| m[1] <= m[0] + 1e-9) && mean[mean.len() - 1] < mean[0] - 1.0;
        assert!(falls, "the mean size of what settles falls: {mean:?}");
    }

    /// The threshold slope (`soil::threshold_slope`) is where `passes` lets every class pass: the room and the shares
    /// read one rule.
    #[test]
    fn nothing_settles_down_the_threshold_slope() {
        let (depth, q, run, buoyant, g) = (1.9, 1.4, 125.0, 1.65, 9.81);
        let u = (g * depth * threshold_slope(depth, buoyant, g)).sqrt();
        let shares = passes(u, q, run, buoyant, g).map(|r| r.map(|x| x as f32));
        assert_eq!(shares, [[1.0; CLASS_COUNT]; 2], "at the threshold slope");
    }

    /// A load comes month after month into a plain of samples, each with the same room: each settles no more than its
    /// room, and the deposit grows forward: the first samples full, what lies below them less the farther down.
    #[test]
    fn a_sample_holds_load_up_to_its_room() {
        let (rooms, months) = ([1.0; 10], 12);
        let mut laid = [0.0; 10];
        for _ in 0..months {
            let mut came = [0.0, 0.2, 0.3];
            for (k, &room) in rooms.iter().enumerate() {
                let mut out = step(came, [0.0; CLASS_COUNT], &reach(1e-5));
                fill_room(&mut out, [came, [0.0; CLASS_COUNT], [0.0; CLASS_COUNT]], room - laid[k]);
                laid[k] += came.iter().sum::<f64>() - out.iter().sum::<f64>();
                came = out;
            }
        }
        assert!(laid.iter().all(|&x| x <= 1.0 + 1e-12), "a sample over its room: {laid:?}");
        let full = laid.iter().take_while(|&&x| x > 1.0 - 1e-12).count();
        let falls = laid.windows(2).all(|p| p[1] <= p[0]);
        assert!(full >= 3 && falls, "the deposit grows forward from full samples: {laid:?}");
    }
}
