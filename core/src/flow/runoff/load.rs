//! The load the running liquid carries (laws.md 1.3). Each month each land cell picks up loose solids from the work its
//! runoff does there (`pick_up`), and the load goes down the samples' ways, in three particle classes (fine, middle,
//! coarse). It is followed only at the **key samples** (`Carriage`): those where some of a class settles, each land
//! cell's main channel, and the samples where the ways end (in a body, or on land where none runs on). Each key sample
//! holds a **pool** this month (`down::Pools`): what came in at the top of its reach, from the key samples above and what
//! was picked up above it, and what was picked up along its own reach (mol of each solid substance and its heat). One
//! pass over the key samples, each before the next, settles its share of each class (`soil::passes`) and moves the rest
//! on; where a way ends, all of it settles in the cell that holds that sample. The ways make trees that share no
//! sample, so the pass goes down blocks of them side by side (`trees`, `down`); then what each key sample did is summed
//! in the order of the key samples, so no sum depends on the threads.
//!
//! The books: a move goes from the cell it leaves to the cell of the key sample it reaches; what settles stays in the
//! node it reached. The moves over each link between two cells (`Carriage::links`) are summed and booked once.
//! **Known limit:** in a pool the substances and the particle classes are independent: what leaves takes the pool's
//! mixture of substances by the share of its volume that leaves.

use super::super::land::solid;
use super::carriage::{End, CLASS_COUNT};
use super::down::{weigh, Passed, Pools, Way};
use super::pick::pick_up;
use super::{Bodies, Crossings, Scratch};
use crate::{space::network::NONE, store::Move, World};

/// What the load did in a month: the moves of the bed into loose ground (`wear`); of each cell what its main channel
/// carried, g per m³ of its liquid, and the depth that settled on it, m; the plumes: each sample where a way entered a
/// body, with the load that came in there, kg/s; the volumes of the month (`Volumes`); of each cell the volume of
/// each class that settled on it, m³ (`mix`); and what the month laid on the samples' relief (taken where under none),
/// m (`Relief`): what settles at a key sample lies on it; what reaches a body piles on its entry sample, until the next
/// build lays it out (`flow::build`); and each cell's greatest liquid flow, mol.
pub(super) struct Carried {
    pub(super) broke: Vec<Move>,
    pub(super) loads: Vec<[f32; 2]>,
    pub(super) plumes: Vec<(u32, f32)>,
    pub(super) volumes: Volumes,
    pub(super) settled: Vec<[f64; CLASS_COUNT]>,
    pub(super) relief: Vec<(u32, f64)>,
    pub(super) most: Vec<f64>,
}

/// The volumes of the load in a month, m³: picked up, carried into the open low ground, carried into the other bodies,
/// settled on land, and of the bed worn into loose ground (`Counters::load`).
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Volumes {
    picked: f64,
    open: f64,
    bodies: f64,
    land: f64,
    worn: f64,
}

impl Volumes {
    /// In the order of `Counters::load`.
    pub(super) fn counts(&self) -> [f64; 5] {
        [self.picked, self.open, self.bodies, self.land, self.worn]
    }
}

/// The rows the load moves over each link of `Carriage::links` in a month, summed (`width` numbers a link).
struct Links {
    rows: Vec<f64>,
    width: usize,
}

impl Links {
    /// `row` moved over link `l`.
    fn add(&mut self, l: u32, row: &[f64]) {
        let at = l as usize * self.width;
        self.rows[at..at + self.width].iter_mut().zip(row).for_each(|(a, b)| *a += b);
    }
}

/// One month of the load (the module's doc) over the bodies `b`, what ran through each sample `flux` (mol and kg), the
/// solid substances `sol`, in a month of `dt` s: each cell's pick-up, its share to each of its pairs by their work,
/// the load's way down each block of trees on the pool (`down::Way`), and what each key sample did, in their order. Notes
/// the crossings in `x`. Returns `Carried`.
pub(super) fn carry(w: &World, s: &mut Scratch, b: &Bodies, (flux, sol): (&[[f64; 2]], &[usize]), x: &mut Crossings, dt: f64) -> Carried {
    let c = b.carriage(w);
    let (n, width, samples) = (w.mesh.cells().n(), sol.len() + 1, w.terrain_samples());
    let mut forks = if w.forks.is_empty() { Vec::new() } else { vec![NONE; c.keys.len()] };
    for (index, fork) in w.forks.iter().enumerate() {
        forks[c.place[fork.from as usize] as usize] = index as u32;
    }
    let mut picked = std::mem::take(&mut s.spare.picked);
    let (work, broke, taken) = pick_up(w, s, b, (flux, sol), &mut picked, (c, &forks));
    let mut relief: Vec<(u32, f64)> = taken.into_iter().map(|(k, m)| (k, -m)).collect();
    let (sol_v, mm) = (sol.iter().map(|&k| s.sp[k].v[0]).collect(), sol.iter().map(|&k| s.sp[k].mm).collect());
    let way = Way { w, samples: &samples, c, flux, work: &work, picked: &picked, sol_v, mm, forks };
    let mut volumes = Volumes { worn: broke.iter().map(|m| m.mol * s.sp[m.k as usize].v[0]).sum(), ..Volumes::default() };
    volumes.picked = (0..n).filter(|&i| work.cells[i] > 0.0).map(|i| weigh(&picked[i * width..(i + 1) * width - 1], &way.sol_v)).sum();
    let (done, crossed) = down_the_ways(&way);
    let (mut settled, mut loads, mut plumes) = (vec![[0.0; CLASS_COUNT]; n], vec![[0.0f32; 2]; n], Vec::new());
    for (q, &k) in c.keys.iter().enumerate() {
        let (i, passed) = (c.cell[q] as usize, &done[c.trees.at[q] as usize]);
        if c.main[i] == q as u32 {
            loads[i][0] = passed.main;
        }
        if !passed.held {
            continue;
        }
        (0..CLASS_COUNT).for_each(|l| settled[i][l] += passed.settled[l]);
        if passed.gone > 0.0 {
            relief.push((k, passed.gone / samples.area(k as usize)));
        }
        match c.end[q] {
            End::Open => volumes.open += passed.gone,
            End::Body => volumes.bodies += passed.gone,
            End::On | End::Land => volumes.land += passed.gone,
        }
        if matches!(c.end[q], End::Open | End::Body) {
            plumes.push((k, (passed.kg / dt) as f32));
        }
    }
    cross(&way, &crossed, x);
    let area = w.mesh.cells().area();
    loads.iter_mut().zip(&settled).zip(area).for_each(|((l, v), a)| l[1] = (v.iter().sum::<f64>() / a) as f32);
    s.spare.picked = picked;
    Carried { broke, loads, plumes, volumes, settled, relief, most: work.most }
}

/// The load down every block of trees, on the pool: what each key sample did, and the row of each that crosses to
/// another cell, in the order of the blocks (`Trees`).
fn down_the_ways(way: &Way) -> (Vec<Passed>, Vec<f64>) {
    let (t, width) = (&way.c.trees, way.sol_v.len() + 1);
    let (mut done, mut crossed) = (vec![Passed::default(); t.keys.len()], vec![0.0; t.rows[t.keys.len()] as usize * width]);
    let (mut rest, mut rows) = (&mut done[..], &mut crossed[..]);
    let mut blocks = Vec::with_capacity(t.starts.len());
    for (b, ends) in t.starts.windows(2).enumerate() {
        let (mine, after) = rest.split_at_mut(ends[1] - ends[0]);
        let (cross, others) = rows.split_at_mut((t.rows[ends[1]] - t.rows[ends[0]]) as usize * width);
        blocks.push((b, mine, cross));
        (rest, rows) = (after, others);
    }
    crate::par::each_init(&mut blocks, t.keys.len() / KEYS_PER_ITEM, Pools::default, |pools, (b, done, crossed)| {
        way.follow(*b, pools, done, crossed)
    });
    (done, crossed)
}

/// Key samples that make one item of work of the pool's count (`par::SERIAL_BELOW`): some microseconds of their pass.
const KEYS_PER_ITEM: usize = 32;

/// What the load moved over each link of `Carriage::links`, summed, into `x`: each pair's share of its cell's pick-up,
/// then the rows `crossed` of the key samples, each in their order.
fn cross(way: &Way, crossed: &[f64], x: &mut Crossings) {
    let (c, width) = (way.c, way.sol_v.len() + 1);
    let mut links = Links { rows: vec![0.0; c.links.len() * width], width };
    let mut row = vec![0.0; width];
    for (p, pair) in c.pairs.iter().enumerate() {
        if pair.link != NONE && way.share(p, &mut row) {
            links.add(pair.link, &row);
        }
    }
    for (q, &link) in c.link.iter().enumerate().filter(|l| *l.1 != NONE) {
        let at = c.trees.rows[c.trees.at[q] as usize] as usize * width;
        links.add(link, &crossed[at..at + width]);
    }
    for (l, &(from, to)) in c.links.iter().enumerate() {
        let r = &links.rows[l * width..(l + 1) * width];
        if r.iter().any(|&m| m != 0.0) {
            x.push(from, to, r[..width - 1].iter().copied().enumerate(), r[width - 1]);
        }
    }
}

/// What settled on each cell, `settled` (m³ of each class, `Carried`), mixes into its texture by volume over its loose
/// ground (the solids `sol`) up to `skin_m` deep, as the texture of a cell is found (`soil::of_world`): the load booked,
/// what it held before is what it holds less what settled. Its pores are found again at the month's start where they
/// moved (`soil::month`).
pub(in crate::flow) fn mix(w: &mut World, s: &Scratch, settled: &[[f64; CLASS_COUNT]], sol: &[usize]) {
    let area = w.mesh.cells().area();
    for (i, v) in settled.iter().enumerate().filter(|(_, v)| v.iter().sum::<f64>() > 0.0) {
        let came: f64 = v.iter().sum();
        let loose: f64 = sol.iter().map(|&k| solid(w, s, k, i) * s.sp[k].v[0]).sum();
        let held = (loose - came).clamp(0.0, w.cfg.skin_m * area[i]);
        let t = &mut w.soil[i].texture;
        (t.fine, t.coarse) = ((t.fine * held + v[0]) / (held + came), (t.coarse * held + v[2]) / (held + came));
    }
}
