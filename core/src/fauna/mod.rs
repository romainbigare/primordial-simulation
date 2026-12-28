//! The takers: animals as a field (laws.md 3b). Each ground cell holds up to `FS` kinds of takers, each a slot of
//! members of one kind in two groups, its adults and its young: their real counts, the amounts of the fuel they store
//! and their body matter (`life::Parts`), the slot's heat and a small vector of genes, as plain arrays per cell
//! (`Fauna`). Once a month, right after the cover's month on the same cell, each group takes, pays its upkeep and keeps
//! its body's heat (`month`), and its members die by what they could not pay, by wear, by frost and by thirst; then each
//! slot's surplus grows its young, its young that reach an adult's mass join its adults, and its adults bear young
//! (`grow`). A taker reads the land and moves matter only through the
//! contract (`contract`); its books are the life of the cell's (`life::book`).

mod body;
mod deliver;
mod grow;
mod gut;
mod harm;
mod hop;
mod introduce;
mod kill;
mod lodge;
mod month;
mod range;
pub(crate) mod recell;
mod satiety;
mod sense;
mod show;
pub mod take;
mod thirst;
pub mod way;

pub use body::{
    day_range, field_activity, flight, gallop, height, kept_work, length, move_work, shell, swim, tissue, walk_speed, BAND, WORK_T,
};
pub use deliver::{deliver, leave_jump, leave_lots, leave_to, TakerFlow, TakerKill};
pub use harm::{slay, Blow, Dead, TakerSlain, Toll};
pub use introduce::introduce;
pub use month::step;
pub use sense::{sense, Sense};
pub use show::{stride, Stride, TakerDay};

use crate::chem::Chemistry;
use crate::life::{Parts, FUEL, MATTER, NO_ROOT};
use serde::{Deserialize, Serialize};

/// The parts of life's month the takers' time is told by (`Counters::taker_ns`): what they see of the cells and the
/// ways to liquid (`sense`), their month on the chunks' tasks (`step`, the sum of the tasks' times), and the landing of
/// what they sent (`deliver`).
pub const TIMED: [&str; 3] = ["sense", "step", "deliver"];
/// The places of the parts in `TIMED`.
pub(crate) const SENSE_TIME: usize = 0;
pub(crate) const STEP_TIME: usize = 1;
pub(crate) const DELIVER_TIME: usize = 2;
/// Kinds of takers a cell holds at most.
pub const FS: usize = 8;
/// The groups of members of a cell's takers: of each slot its adults (group x), then its young (group `FS` + x).
pub const GROUPS: usize = 2 * FS;
/// The parts of a taker, by their place in `Fauna::mol`: the fuel it stores and its body matter (life's `FUEL` and
/// `MATTER`).
pub const NF: usize = 2;
pub const STORE: usize = 0;
pub const BODY: usize = 1;

// The genes of a kind of takers.
/// Living mass of an adult, log10 kg
pub const MASS: usize = 0;
/// Mass of a newborn, which feeds itself at once (a weaned young; its mother pays its growth from nothing), log10 share of the adult's
pub const CHILD: usize = 1;
/// Share of the month's surplus put into young
pub const YOUNG: usize = 2;
/// Capacity of the gut to split walls into fuel, log10 mol per kg living per s at `t_cat`
pub const ENZYME: usize = 3;
/// Middle of the band of heights it searches, log10 m
pub const REACH: usize = 4;
/// Body temperature it keeps by burning where its ground is colder, K
pub const KEEP: usize = 5;
/// Insulation of its coat, a share of `Physics::r_coat`
pub const COAT: usize = 6;
/// Repair, log10: its wear life is 10^REPAIR times the rate of living's (laws.md 3)
pub const REPAIR: usize = 7;
/// Spread of where its members' wandering takes them in a month, log10 m: how far it can range (the standard deviation of a Gaussian)
pub const ROAM: usize = 8;
/// Weight of the forage it can reach in a cell (its ln) in choosing where to walk
pub const FORAGE: usize = 9;
/// Weight of the takers' living mass per m² of a cell (its ln) in choosing where to walk
pub const CROWD: usize = 10;
/// Weight of a cell's ground temperature, in 10 K, in choosing where to walk
pub const WARM: usize = 11;
/// Weight added to the worth of the cell a member began the month in, at every hop (its ln): a member's memory of its range
pub const FAITH: usize = 12;
/// Strength: the heaviest prey a member subdues, a multiple of its own mass, paid in its upkeep; at or below 0 a member
/// has none (it kills none and pays none), so the walk of its steps is unbiased around 0
pub const STRENGTH: usize = 13;
/// Weight of the danger of a cell (the mass there of the takers that could take a member, its ln, taken away) in choosing where to walk (0: it ignores it)
pub const FEAR: usize = 14;
pub const NG: usize = 15;
/// The range of the `CHILD` gene, log10 of the share of its adult's mass a young holds when it feeds itself: 17 to 40% (the
/// mass real young are weaned at, from memory).
const WEANED: (f32, f32) = (-0.77, -0.4);
/// Mutation step (times `Physics::mut_size`) and range of each gene.
pub const RANGE: [(f32, f32, f32); NG] = [
    (0.05, -1.5, 3.5),
    (0.05, WEANED.0, WEANED.1),
    (0.05, 0.0, 1.0),
    (0.2, -12.0, -5.0),
    (0.05, -2.0, 1.0),
    (1.0, 250.0, 315.0),
    (0.05, 0.0, 2.0),
    (0.2, -3.0, 3.0),
    (0.05, 0.0, 4.5),
    (0.05, -2.0, 4.0),
    (0.05, -4.0, 2.0),
    (0.05, -2.0, 2.0),
    (0.05, 0.0, 8.0),
    (0.05, -1.0, 3.0),
    (0.05, -2.0, 4.0),
];

/// Below this many members a slot's count is whole and changes by draws: the relative noise of a count of 64 is an
/// eighth, which a mean would hide (a rule of the model).
pub const N_WHOLE: f64 = 64.0;

/// The takers of one ground cell, in `FS` slots, each of two groups of members: its adults and its young.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Fauna {
    /// Per group (`GROUPS`): its members, a real count (whole below `N_WHOLE`)
    pub n: [f64; GROUPS],
    /// Per group: mol of each part (`STORE`, `BODY`)
    pub mol: [[f64; NF]; GROUPS],
    /// Per slot: its heat, J (its members at their own temperature)
    pub e: [f64; FS],
    /// Per slot: its genes, and the starting kind it descends from (a label for the tape; `NO_ROOT` when empty)
    pub genes: [[f32; NG]; FS],
    pub root: [u32; FS],
    /// Per slot: its balance over about its last year, J per kg living a month: what it digested less its upkeep
    /// (`gut::Digested`), a running mean over a year's months; below zero it is in deficit and gives way to newborns that
    /// find no room (`lodge`)
    pub net: [f32; FS],
    /// What its takers sent in their last month, landed after every chunk ran (`deliver`); not saved
    #[serde(skip)]
    pub(crate) out: deliver::Outbox,
}

impl Default for Fauna {
    /// No takers.
    fn default() -> Fauna {
        Fauna {
            n: [0.0; GROUPS],
            mol: [[0.0; NF]; GROUPS],
            e: [0.0; FS],
            genes: [[0.0; NG]; FS],
            root: [NO_ROOT; FS],
            net: [0.0; FS],
            out: deliver::Outbox::default(),
        }
    }
}

impl Fauna {
    /// Whether it holds any takers.
    pub fn any(&self) -> bool {
        self.root.iter().any(|&r| r != NO_ROOT)
    }
    /// Its slots that hold takers.
    pub fn held(&self) -> impl Iterator<Item = usize> + '_ {
        (0..FS).filter(|&x| self.root[x] != NO_ROOT)
    }
    /// The living mass of group `g`, kg: its body matter with the liquid of living tissue (`life::WET_TISSUE`).
    pub fn living_of(&self, mm: &[f64; NF], g: usize) -> f64 {
        crate::life::living_kg(self.mol[g][BODY], mm[BODY])
    }
    /// The living mass of slot `x`, its adults and its young, kg.
    pub fn living(&self, mm: &[f64; NF], x: usize) -> f64 {
        self.living_of(mm, x) + self.living_of(mm, FS + x)
    }
    /// The members of slot `x`, its adults and its young.
    pub fn members(&self, x: usize) -> f64 {
        self.n[x] + self.n[FS + x]
    }
    /// The living mass of a member of group `g`, kg (none for a group of no members).
    pub fn member_mass(&self, mm: &[f64; NF], g: usize) -> f64 {
        if self.n[g] > 0.0 {
            self.living_of(mm, g) / self.n[g]
        } else {
            0.0
        }
    }
    /// The heat capacity of slot `x`, its adults and its young, J/K.
    pub fn cap(&self, chem: &Chemistry, sub: &[usize; NF], x: usize) -> f64 {
        [x, FS + x].iter().map(|&g| chem.heat_cap(sub, &self.mol[g])).sum()
    }
    /// Its amounts of each part, group by group (mol).
    pub fn all_mol(&self) -> impl Iterator<Item = &[f64; NF]> + '_ {
        self.mol.iter()
    }
    /// Its heat, J.
    pub fn heat(&self) -> f64 {
        self.e.iter().sum()
    }
    /// `killed` members (at most all) of group `g` (its parts the substances `sub`) leave it: each takes its share of
    /// the group's amounts and of its slot's heat, in proportion to the heat capacity it holds. Returns their amounts
    /// of each part, mol, and their heat, J.
    pub(crate) fn remove(&mut self, chem: &Chemistry, sub: &[usize; NF], g: usize, killed: f64) -> ([f64; NF], f64) {
        let (x, k) = (g % FS, killed / self.n[g]);
        let slot_cap = self.cap(chem, sub, x);
        let mol: [f64; NF] = std::array::from_fn(|q| self.mol[g][q] * k);
        let part_cap = chem.heat_cap(sub, &mol);
        let warmth = if slot_cap > 0.0 { self.e[x] * part_cap / slot_cap } else { 0.0 };
        self.n[g] -= killed;
        (0..NF).for_each(|q| self.mol[g][q] -= mol[q]);
        self.e[x] -= warmth;
        (mol, warmth)
    }
    /// Slot `x` after members left it or died: a group of no members gives its amounts to the slot's other group
    /// (matter built into newborns none of whom was drawn stays in their mother); a slot of no members is empty, and all
    /// it held is given, part by part (the part's place, mol), to `gone` (the remains).
    pub(crate) fn tidy(&mut self, x: usize, mut gone: impl FnMut(usize, f64)) {
        for (from, to) in [(FS + x, x), (x, FS + x)] {
            if self.n[from] <= 0.0 && self.n[to] > 0.0 {
                for q in 0..NF {
                    (self.mol[to][q], self.mol[from][q]) = (self.mol[to][q] + self.mol[from][q], 0.0);
                }
            }
        }
        if self.members(x) <= 0.0 {
            for g in [x, FS + x] {
                (0..NF).for_each(|q| gone(q, self.mol[g][q]));
                (self.n[g], self.mol[g]) = (0.0, [0.0; NF]);
            }
            self.root[x] = NO_ROOT;
        }
    }
}

/// The substances of a taker's parts (`STORE`, `BODY`) among life's parts.
pub fn sub(p: &Parts) -> [usize; NF] {
    [p.sub[FUEL], p.sub[MATTER]]
}

/// The molar mass of a taker's parts, kg/mol.
pub fn mm(chem: &Chemistry, p: &Parts) -> [f64; NF] {
    sub(p).map(|k| chem.subs[k].molar_mass)
}

/// How far apart two gene vectors of takers are, in steps: the largest gap of a gene over its step (`RANGE`).
pub fn distance(a: &[f32; NG], b: &[f32; NG]) -> f32 {
    (0..NG).map(|g| (a[g] - b[g]).abs() / RANGE[g].0).fold(0.0, f32::max)
}

/// The living mass of an adult of genes `g`, kg (its `MASS` gene).
pub fn adult(g: &[f32; NG]) -> f64 {
    crate::math::dec(g[MASS])
}

/// The living mass of the takers of each ground cell, kg.
pub fn kg_per_cell(w: &crate::World) -> Vec<f64> {
    let n = w.mesh.cells().n();
    let Some(p) = Parts::of(&w.chem) else { return vec![0.0; n] };
    let mm = mm(&w.chem, &p);
    (0..n).map(|i| w.life.cell_at(i).fauna.held().map(|x| w.life.cell_at(i).fauna.living(&mm, x)).sum::<f64>()).collect()
}

/// The living mass of the takers of each ground cell per km² of its land, kg (`contract::lands`; none where it holds
/// none or has no land).
pub fn per_km2(w: &crate::World) -> Vec<f64> {
    let (n, land) = (w.mesh.cells().n(), crate::contract::lands(w));
    let Some(p) = Parts::of(&w.chem) else { return vec![0.0; n] };
    let mm = mm(&w.chem, &p);
    let kg = |i: usize| w.life.cell_at(i).fauna.held().map(|x| w.life.cell_at(i).fauna.living(&mm, x)).sum::<f64>();
    (0..n).map(|i| if land[i] > 0.0 { kg(i) / land[i] * 1e6 } else { 0.0 }).collect()
}

/// The takers of the world by starting kind (index: the root), in the order of the cells and their slots: members and
/// living mass, kg.
pub fn sums(w: &crate::World) -> Vec<[f64; 2]> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    let mm = mm(&w.chem, &p);
    let mut out: Vec<[f64; 2]> = Vec::new();
    for f in w.life.cells.iter().map(|c| &c.fauna) {
        for x in f.held() {
            let r = f.root[x] as usize;
            if r >= out.len() {
                out.resize(r + 1, [0.0; 2]);
            }
            out[r] = [out[r][0] + f.members(x), out[r][1] + f.living(&mm, x)];
        }
    }
    out
}
