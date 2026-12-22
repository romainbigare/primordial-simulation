//! The trunks a course breaks and floats (handover.md 11.3). A tree falls on a sample as soon as the flow there has
//! pressed it harder than it bears, or once the flood has dug out its roots (`force::falls`, the rule the laying reads
//! again), and the fallen trees make logs at
//! their feet, lying the way the flow runs. A log deeper in liquid than its trunk is thick floats with the current and
//! turns towards it; it stops where the liquid is thinner than that. Every draw is keyed by the world's seed, its time,
//! the sample and the group, never by the pieces the course is run in. It runs on one task and reads only the course and
//! what the course read of the world, so threads take no part.

use super::field::Field;
use super::read::Cache;
use super::WET_LEAST_M;
use crate::edit::force::falls;
use crate::edit::logs::{Felled, Log, LOGS_MOST};
use crate::rng::{Purpose, Rng};
use crate::space::samples::Samples;
use crate::World;

/// The most logs the stems of one group on one sample make; each stands for its share of the stems.
const LOGS_A_SAMPLE: f64 = 3.0;
/// The time a broken tree takes to fall, s: a few seconds for trees to some tens of metres (a free fall about the foot).
const FALL_S: f64 = 4.0;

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
/// cell's tall list), and the logs they made.
#[derive(Clone, Debug, Default)]
pub(super) struct Drift {
    broke: Vec<u64>,
    loose: Vec<Loose>,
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

    /// A step of `dt` s ending at the time `t`: the stems the flow now breaks make logs, and the logs afloat move.
    pub(super) fn step(&mut self, a: &After, (t, dt): (f64, f64)) {
        self.break_trees(a, t);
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
            let stems = tree.count * f.area(c) / cell.land * a.w.cfg.edit_stand;
            self.make(a, (c, g), (stems, t));
        }
    }

    /// The logs the `stems` broken stems of group `g` on sample `c` of the set make at the time `t`.
    fn make(&mut self, a: &After, (c, g): (usize, usize), (stems, t): (f64, f64)) {
        let (f, cell) = (a.field, a.cache.tall(a.field.stems[c]));
        let (tree, k) = (cell.tall[g].0, f.k[c] as usize);
        let mut rng = Rng::new(a.w.seed, a.w.time, ((k as u64) << 6) | g as u64, Purpose::Drift);
        let many = stems.min(LOGS_A_SAMPLE);
        let n = many.floor() + f64::from(rng.f64() < many.fract());
        if n < 1.0 {
            return;
        }
        let each = (stems / n).round().max(1.0) as u32;
        let per = (a.s.across / a.w.map.w) as f64;
        let lean = f.lean[c].map(f64::from);
        let turn = lean[1].atan2(lean[0]) as f32;
        for _ in 0..n as usize {
            let at = [((k % a.s.across) as f64 + rng.f64()) / per, ((k / a.s.across) as f64 + rng.f64()) / per];
            let log = Log { at: [0.0; 2], turn, length: tree.height as f32, width: tree.width as f32, age: 0.0, stems: each };
            let out = Felled { log, cell: cell.cell, kg: each as f64 * tree.walls };
            self.loose.push(Loose { out, at, broke: t, keep: rng.u64() });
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
            if inside && f.index.contains_key(&((to[1] as usize * a.s.across + to[0] as usize) as u32)) {
                l.at = at;
            }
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
