//! The trunks a course breaks and floats (handover.md 11.3). A tree falls on a sample as soon as the flow there has
//! pressed it harder than it bears, or once the flood has dug out its roots (`force::falls`, the rule the laying reads
//! again), and the fallen trees make logs at
//! their feet, lying the way the flow runs. A log deeper in liquid than its trunk is thick floats with the current and
//! turns towards it; it stops where the liquid is thinner than that. Every draw is keyed by the world's seed, its time,
//! the sample and the group, never by the pieces the course is run in. It runs on one task and reads only the course and
//! what the course read of the world, so threads take no part.

use super::banks::{strip, Strip};
use super::field::{Field, NO_WAY};
use super::read::Cache;
use super::WET_LEAST_M;
use crate::edit::force::falls;
use crate::edit::logs::{Felled, Log, Shown, LOGS_MOST};
use crate::rng::{Purpose, Rng};
use crate::space::samples::Samples;
use crate::World;
use std::collections::HashMap;

/// The most logs the stems of one group on one sample make; each stands for its share of the stems.
const LOGS_A_SAMPLE: f64 = 3.0;
/// The time a broken tree takes to fall, s: a few seconds for trees to some tens of metres (a free fall about the foot).
const FALL_S: f64 = 4.0;

/// The logs a group makes on a sample at once: how many, the trees each stands for, the strip of bank they stood on
/// (none: the whole sample), and the time they broke, s.
struct Made {
    n: u32,
    stems: u32,
    strip: Option<Strip>,
    t: f64,
}

/// The key of the draws of group `g` on sample `k`.
fn key(k: u32, g: usize) -> u64 {
    (u64::from(k) << 6) | g as u64
}

/// A log of a course under way: what it leaves (`Felled`), its place now in squares, when it broke, s, and the draw that
/// keeps it when there are more than `LOGS_MOST`.
#[derive(Clone, Copy, Debug)]
struct Loose {
    out: Felled,
    at: [f64; 2],
    broke: f64,
    keep: u64,
}

/// The logs of a course: of each sample of its set the groups of its cell that broke there (by their place in the
/// cell's tall list), what its channel's banks took (by sample and group), and the logs they made.
#[derive(Clone, Debug, Default)]
pub(super) struct Drift {
    broke: Vec<u64>,
    banked: HashMap<(u32, u32), Banked>,
    loose: Vec<Loose>,
}

/// What a group of one sample lost to its channel's banks so far: the strip taken, m², the trees on it and those its
/// logs stand for, and how many logs.
#[derive(Clone, Copy, Debug, Default)]
struct Banked {
    m2: f64,
    stems: f64,
    logged: f64,
    logs: u32,
}

/// What a step of the drift reads: the world, the samples it began on and the ponds' levels, the field after the step,
/// what was read of the cells, and the time, s.
pub(super) struct After<'a> {
    pub w: &'a World,
    pub s: &'a Samples,
    pub levels: &'a [f64],
    pub field: &'a Field,
    pub cache: &'a Cache,
}

impl Drift {
    /// The logs at the end of the course, as the laying takes them.
    pub(super) fn felled(&self) -> Vec<Felled> {
        self.loose.iter().map(|l| Felled { log: Log { at: l.at.map(|v| v as f32), ..l.out.log }, ..l.out }).collect()
    }

    /// The logs as the page draws them at the time `t`, s.
    pub(super) fn shown(&self, a: &After, t: f64) -> Vec<Shown> {
        let per = (a.s.across / a.w.map.w) as f64;
        self.loose
            .iter()
            .map(|l| {
                let tip = ((t - l.broke) / FALL_S).clamp(0.0, 1.0) as f32;
                let log = Log { at: l.at.map(|v| v as f32), ..l.out.log };
                let [x, y] = l.at.map(|v| (v * per).floor().max(0.0) as usize);
                let deep = a.field.index.get(&((y * a.s.across + x) as u32)).map_or(0.0, |&c| a.field.d[c as usize]);
                Shown { log, tip, afloat: tip >= 1.0 && deep > (log.width as f64).max(WET_LEAST_M), id: (l.keep >> 32) as u32 }
            })
            .collect()
    }

    /// The share of the tall plants on sample `c` of the set that fell, by their count: the whole of a group broken, its
    /// strip of one the banks took.
    pub(super) fn share(&self, a: &After, c: usize) -> f64 {
        let f = a.field;
        if f.open[c] {
            return 0.0;
        }
        let (mut all, mut fell) = (0.0, 0.0);
        for (g, (tree, _)) in a.cache.tall(f.stems[c]).tall.iter().enumerate().take(u64::BITS as usize) {
            let whole = self.broke.get(c).is_some_and(|b| b & (1 << g) != 0);
            let banked = self.banked.get(&(c as u32, g as u32)).map_or(0.0, |b| b.m2 / f.area(c));
            (all, fell) = (all + tree.count, fell + tree.count * if whole { 1.0 } else { banked });
        }
        if all > 0.0 {
            fell / all
        } else {
            0.0
        }
    }

    /// A step of `dt` s ending at the time `t`: the stems the flow now breaks make logs, and the logs afloat move.
    pub(super) fn step(&mut self, a: &After, (t, dt): (f64, f64)) {
        self.break_trees(a, t);
        self.break_banks(a, t);
        self.float(a, (t, dt));
        self.bound();
    }

    /// The logs of the trees the flood dug out, `dug` m deep on the sample `k`, at the time `t`, s.
    pub(super) fn dig(&mut self, a: &After, dug: impl Iterator<Item = (usize, f64)>, t: f64) {
        for (k, m) in dug.filter(|d| d.1 > 0.0) {
            if let Some(&c) = a.field.index.get(&(k as u32)) {
                self.fell(a, c as usize, m, t);
            }
        }
        self.bound();
    }

    /// The groups of trees the flow of each sample has newly broken make their logs.
    fn break_trees(&mut self, a: &After, t: f64) {
        let f = a.field;
        for c in 0..f.len() {
            if f.open[c] || f.peak[c] as f64 <= crate::edit::flood::FLOODED_LEAST_M {
                continue;
            }
            if f.push[c] as f64 <= a.cache.tall(f.stems[c]).least || !crate::flow::dry_at(a.s, a.levels, f.k[c] as usize) {
                continue;
            }
            self.fell(a, c, 0.0, t);
        }
    }

    /// The groups of trees on sample `c` of the set that newly fall, its flow as it ran and its ground dug `dug` m,
    /// make their logs at the time `t`, s.
    fn fell(&mut self, a: &After, c: usize, dug: f64, t: f64) {
        let f = a.field;
        if f.open[c] {
            return;
        }
        let cell = a.cache.tall(f.stems[c]);
        let ph = &a.w.cfg.phys;
        self.broke.resize(f.len(), 0);
        for (g, &(tree, bound)) in cell.tall.iter().enumerate().take(u64::BITS as usize) {
            let flow = (f.push[c] as f64, f.rush[c] as f64, dug);
            if self.broke[c] & (1 << g) != 0 || !falls(ph, flow, tree.height, bound) {
                continue;
            }
            self.broke[c] |= 1 << g;
            // (What its banks took of the sample already is not taken twice.)
            let banked = self.banked.get(&(c as u32, g as u32)).map_or(0.0, |b| b.m2);
            let stems = tree.count * (f.area(c) - banked) / cell.land * a.w.cfg.edit_stand;
            let mut rng = Rng::new(a.w.seed, a.w.time, key(f.k[c], g), Purpose::Drift);
            let many = stems.min(LOGS_A_SAMPLE);
            let n = many.floor() + f64::from(rng.f64() < many.fract());
            if n >= 1.0 {
                self.make(a, (c, g), Made { n: n as u32, stems: (stems / n).round().max(1.0) as u32, strip: None, t }, rng);
            }
        }
    }

    /// The trees on the strips the channels take, as they widen, make their logs beside the channel.
    fn break_banks(&mut self, a: &After, t: f64) {
        let f = a.field;
        for c in 0..f.len() {
            if f.open[c] || f.way[c] == NO_WAY {
                continue;
            }
            let cell = a.cache.tall(f.stems[c]);
            if cell.tall.is_empty() || !crate::flow::dry_at(a.s, a.levels, f.k[c] as usize) {
                continue;
            }
            let Some(strip) = strip(a.w, f, cell, c) else { continue };
            for (g, &(tree, bound)) in cell.tall.iter().enumerate().take(u64::BITS as usize) {
                let whole = self.broke.get(c).is_some_and(|b| b & (1 << g) != 0);
                if whole || !falls(&a.w.cfg.phys, (0.0, 0.0, strip.depth), tree.height, bound) {
                    continue;
                }
                let b = self.banked.entry((c as u32, g as u32)).or_default();
                if strip.m2 <= b.m2 {
                    continue;
                }
                b.stems += tree.count * (strip.m2 - b.m2) / cell.land * a.w.cfg.edit_stand;
                b.m2 = strip.m2;
                // (One draw a sample and group for all its widening, so its logs come one after another.)
                let mut rng = Rng::new(a.w.seed, a.w.time, key(f.k[c], g) | 1 << 63, Purpose::Drift);
                let n = ((b.stems.min(LOGS_A_SAMPLE) + rng.f64()).floor() as u32).saturating_sub(b.logs);
                if n == 0 {
                    continue;
                }
                let each = ((b.stems - b.logged) / f64::from(n)).round().max(1.0);
                (b.logs, b.logged) = (b.logs + n, b.logged + each * f64::from(n));
                let rng = Rng::new(a.w.seed, a.w.time, key(f.k[c], g) ^ (u64::from(b.logs) << 40), Purpose::Drift);
                self.make(a, (c, g), Made { n, stems: each as u32, strip: Some(strip), t }, rng);
            }
        }
    }

    /// The logs `made` of group `g` on sample `c` of the set, their places drawn from `rng`: along the way the flow ran,
    /// anywhere on the sample; of a strip of bank, along the channel, on its strip to either side.
    fn make(&mut self, a: &After, (c, g): (usize, usize), made: Made, mut rng: Rng) {
        let (f, cell) = (a.field, a.cache.tall(a.field.stems[c]));
        let (tree, k) = (cell.tall[g].0, f.k[c] as usize);
        let per = (a.s.across / a.w.map.w) as f64;
        let way = made.strip.map_or_else(|| f.lean[c].map(f64::from), |s| s.way);
        let turn = way[1].atan2(way[0]) as f32;
        let corner = [(k % a.s.across) as f64, (k / a.s.across) as f64];
        for _ in 0..made.n {
            let (u, v) = (rng.f64(), rng.f64());
            let at = match made.strip {
                None => [(corner[0] + u) / per, (corner[1] + v) / per],
                Some(s) => {
                    let along = (u - 0.5) * s.length;
                    let side = if v < 0.5 { -1.0 } else { 1.0 } * (s.width[0] + (2.0 * v).fract() * (s.width[1] - s.width[0])) / 2.0;
                    let m = [along * s.way[0] - side * s.way[1], along * s.way[1] + side * s.way[0]];
                    let beside = [(corner[0] + 0.5 + m[0] / f.dx(c)) / per, (corner[1] + 0.5 + m[1] / f.grid.dy) / per];
                    // (A strip that reaches into the open liquid keeps its tree's log on its own sample.)
                    let [x, y] = beside.map(|p| (p * per).floor().max(0.0) as usize);
                    let open = f.index.get(&((y * a.s.across + x) as u32)).is_some_and(|&n| f.open[n as usize]);
                    if open {
                        [(corner[0] + u) / per, (corner[1] + v) / per]
                    } else {
                        beside
                    }
                }
            };
            let log = Log { at: [0.0; 2], turn, length: tree.height as f32, width: tree.width as f32, age: 0.0, stems: made.stems };
            let out = Felled { log, cell: cell.cell, kg: f64::from(made.stems) * tree.walls };
            self.loose.push(Loose { out, at, broke: made.t, keep: rng.u64() });
        }
    }

    /// Each log that has fallen and lies deeper in liquid than it is thick moves a step of `dt` s with the current of
    /// its sample and turns towards it.
    fn float(&mut self, a: &After, (t, dt): (f64, f64)) {
        let f = a.field;
        let per = (a.s.across / a.w.map.w) as f64;
        for l in self.loose.iter_mut().filter(|l| t - l.broke >= FALL_S) {
            let k = [l.at[0], l.at[1]].map(|v| (v * per).floor().max(0.0) as usize);
            let k = k[1] * a.s.across + k[0];
            let Some(&c) = f.index.get(&(k as u32)) else { continue };
            let c = c as usize;
            if f.d[c] <= (l.out.log.width as f64).max(WET_LEAST_M) {
                continue;
            }
            let [u, v] = f.velocity(c);
            let at = [l.at[0] + u * dt / (f.dx(c) * per), l.at[1] + v * dt / (f.grid.dy * per)];
            let to = [(at[0] * per).floor(), (at[1] * per).floor()];
            let inside = to[0] >= 0.0 && to[1] >= 0.0 && to[0] < a.s.across as f64 && to[1] < a.s.down as f64;
            // (It does not go into the open liquid, whose samples run no current of the course: it stays at the liquid's
            // edge, at its own place and turn, till the backwash takes it along or leaves it there.)
            let next = inside.then(|| f.index.get(&((to[1] as usize * a.s.across + to[0] as usize) as u32))).flatten();
            if next.is_none_or(|&n| f.open[n as usize]) {
                continue;
            }
            l.at = at;
            let speed = u.hypot(v);
            if speed > 0.0 {
                let turn = l.out.log.turn as f64;
                // (An axis has no head: it turns the nearer way to the current.)
                let off = (v.atan2(u) - turn + std::f64::consts::FRAC_PI_2).rem_euclid(std::f64::consts::PI) - std::f64::consts::FRAC_PI_2;
                l.out.log.turn = (turn + off * (speed * dt / l.out.log.length as f64).min(1.0)) as f32;
            }
        }
    }

    /// No more than `LOGS_MOST` logs: those of the lowest draws go.
    fn bound(&mut self) {
        if self.loose.len() <= LOGS_MOST {
            return;
        }
        let mut keep: Vec<u64> = self.loose.iter().map(|l| l.keep).collect();
        let over = keep.len() - LOGS_MOST;
        let cut = *keep.select_nth_unstable(over).1;
        self.loose.retain(|l| l.keep >= cut);
    }
}
