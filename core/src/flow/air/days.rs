//! The working memory of the air level's days over a step (`Days`, read by `daily::exchange`), and each block's
//! vapour through a day with its rain (`vapour`, laws.md 1.5).

use super::super::Scratch;
use super::ground::Ground;
use super::rain::{Pool, Room};
use super::rise::saturates;
use super::step::Active;
use super::together::Together;
use crate::{units::R_GAS, World, AIR};

/// Instructions of the vapour's day (`Pool::day`, `par::pays`) per node and active gas (its saturation and sums), about
/// 760 a raining node-day in all with the next two on a settled island.
const DAY_NODE_WORK: usize = 100;
/// Instructions of the vapour's day per node of a gas that may condense (its piece of entries, rate and rain).
const DAY_RAIN_WORK: usize = 500;
/// Instructions of the vapour's day per ratio it crosses (`rain::Break`, kept in a heap), as its last day crossed.
const DAY_EVENT_WORK: usize = 300;

/// The working memory of a step's days (`exchange`), made once per step and refilled each day: per node the
/// temperature at the day's start, its mean over the day, and that at its mean ground, K; how far the air is from the
/// step's start and what its ground gives it (`given`, `[j * (1 + nx) + o]`); per block its warming, K (`warmth`); per
/// active gas and block its vapour (`Stock`, `[y * nb + b]`); and the day's mean air (`[gi * na + j]`, mol), what each
/// node rains and that times its ratio (`[y * na + j]`), and the change of each block's vapour (`[y * nb + b]`, mol).
pub(super) struct Days {
    pub(super) start: Vec<f64>,
    pub(super) t: Vec<f64>,
    pub(super) ts: Vec<f64>,
    pub(super) moved: Vec<f64>,
    pub(super) got: Vec<f64>,
    pub(super) warms: Vec<f64>,
    pub(super) stocks: Vec<Stock>,
    pub(super) mean: Vec<f64>,
    pub(super) rain: Vec<f64>,
    pub(super) ratio: Vec<f64>,
    pub(super) dx: Vec<f64>,
}

/// A block's vapour of one active gas over a step (`vapour`): its place among them (`[y * nb + b]`), its day (`Pool`,
/// with its nodes' shares `Pool::v` fixed for the step), what it keeps from day to day (`Room`), and the day's vapour at
/// its start and its mean, mol.
pub(super) struct Stock {
    at: usize,
    pool: Pool,
    room: Room,
    sums: [f64; 2],
}

impl Days {
    /// The working memory of a step of `na` air nodes, `ng` gases of the air of which `nx` are active, and the blocks
    /// `blocks`, as one evens them.
    pub(super) fn new((na, ng, nx): (usize, usize, usize), blocks: &[Vec<u32>], one: &Together) -> Days {
        let (nb, v) = (blocks.len(), |len: usize| vec![0.0; len]);
        let stocks = (0..nx * nb)
            .map(|i| {
                let v = blocks[i % nb].iter().map(|&j| one.v[j as usize]).collect();
                let pool = Pool { c: 0.0, s: 0.0, v, off: Vec::new(), full: Vec::new() };
                Stock { at: i, pool, room: Room::default(), sums: [0.0; 2] }
            })
            .collect();
        Days {
            start: v(na),
            t: v(na),
            ts: v(na),
            moved: v(na * (1 + nx)),
            got: v(na * (1 + nx)),
            warms: Vec::with_capacity(nb),
            stocks,
            mean: v(ng * na),
            rain: v(nx * na),
            ratio: v(nx * na),
            dx: v(nx * nb),
        }
    }
}

/// What saturates air node `j` of active gas `ac` at `ts` K at its mean ground, mol: the gas at its saturation pressure
/// there filling the height its amount fills (`Scratch::hk`).
pub(super) fn saturating(w: &World, s: &Scratch, ac: &Active, j: usize, ts: f64) -> f64 {
    let na = w.mesh.level(AIR).n();
    (s.sat[ac.k].at(ts) * w.mesh.level(AIR).area()[j] * s.hk[ac.gi * na + j] / (R_GAS * ts)).max(0.0)
}

/// The mean air of a day of `dd` seconds from the air `x` at its start (`[gi * na + j]`), at the day's mean
/// temperatures `t` (per node, K; `ts` at its mean ground): per block and active gas what its ground gives and what its
/// nodes rain, of what each holds over what saturates the cells that see it in `rain_time` (`Wet`), follow the block's
/// vapour exactly through the day (`Pool`, in its `Stock`), from what its ground gives at the day's warmth (`got`,
/// `[j * (1 + nx) + o]`). Into `mean`; into `rain` and `ratio`, per active gas and node (`[y * na + j]`), what it rains
/// over the day, mol, and that times the ratio it rains at; and into `dx`, per active gas and block (`[y * nb + b]`),
/// the change of its vapour from the day's start to its mean, mol.
pub(super) fn vapour(
    w: &World,
    s: &Scratch,
    (act, ground): (&[Active], &Ground),
    (blocks, one, lifts): (&[Vec<u32>], &Together, &[f64]),
    (x, got, ts): (&[f64], &[f64], &[f64]),
    (dd, dt): (f64, f64),
    (stocks, [mean, rain, ratio, dx]): (&mut [Stock], [&mut [f64]; 4]),
) {
    let (na, nx, nb) = (ts.len(), act.len(), blocks.len());
    // What the other threads could take of the blocks: per node, per node of a gas that may condense, and per ratio
    // crossed.
    let shareable = crate::par::shareable(stocks.iter().map(|stock| {
        let nodes = blocks[stock.at % nb].len();
        nodes * DAY_NODE_WORK + if act[stock.at / nb].cond { nodes * DAY_RAIN_WORK + stock.room.events * DAY_EVENT_WORK } else { 0 }
    }));
    // Per active gas and block (`[y * nb + b]`), each on the pool: the block's vapour at the day's start and its mean
    // over the day, mol, and per node of the block what it rains and that times its ratio (`Pool::day`).
    let day = |Stock { at, pool, room, sums }: &mut Stock| {
        let (y, b) = (*at / nb, *at % nb);
        let (ac, nodes) = (&act[y], &blocks[b]);
        // What saturates each node as the ground lifts its air or lets it sink (`rise::saturates`), its lower half from
        // its air now.
        let lower = |j: usize| (0..s.state.gas.len()).map(|q| (1.0 - s.split[q * na + j]) * x[q * na + j]).sum::<f64>();
        let full = |j: usize| {
            if ac.cond {
                saturates(saturating(w, s, ac, j, ts[j]), lifts[j], lower(j), s.split[ac.gi * na + j], w.cfg.rain_time)
            } else {
                0.0
            }
        };
        let held = |j: u32| x[ac.gi * na + j as usize];
        let all: f64 = nodes.iter().map(|&j| held(j)).sum();
        let gives: f64 = nodes.iter().map(|&j| got[j as usize * (1 + nx) + 1 + y]).sum();
        let slope = one.gas[y * nb + b];
        (pool.c, pool.s) = (gives - slope * all, slope);
        pool.off.clear();
        pool.off.extend(nodes.iter().zip(&pool.v).map(|(&j, v)| held(j) - v * all));
        pool.full.clear();
        pool.full.extend(nodes.iter().map(|&j| full(j as usize)));
        *sums = [all, pool.day((&ground.wet, y, nodes), all, (dd, dt, w.cfg.rain_time), room)];
    };
    if crate::par::pays(shareable) {
        crate::par::each_init(stocks, nx * na, || (), |_, stock| day(stock));
    } else {
        stocks.iter_mut().for_each(day);
    }
    mean.copy_from_slice(x);
    rain.fill(0.0);
    ratio.fill(0.0);
    for Stock { at: i, room, sums: [all, mid], .. } in stocks.iter() {
        dx[*i] = mid - all;
        let (y, nodes) = (i / nb, &blocks[i % nb]);
        for (q, &j) in nodes.iter().enumerate() {
            let (j, at_x) = (j as usize, act[y].gi * na + j as usize);
            mean[at_x] = x[at_x] + one.v[j] * (mid - all);
            (rain[y * na + j], ratio[y * na + j]) = (room.rain[q], room.ratio[q]);
        }
    }
}
