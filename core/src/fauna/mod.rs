//! The takers: animals as a field (laws.md 3b). Each ground cell holds up to `FS` kinds of takers, each a slot of
//! members of one kind in two groups, its adults and its young: their real counts, the amounts of the fuel they store,
//! their body matter and their prenatal matter (`life::Parts`), the slot's heat and a small vector of genes, as plain
//! arrays per cell (`Fauna`). Once a month, right after the cover's month on the same cell, each group takes, pays its
//! upkeep and keeps its body's heat (`month`), and its members die by what they could not pay, by wear, by frost and by
//! thirst; then each slot's surplus grows its young and its adults' unborn, its young mature by their mass, and its
//! adults bear whole newborns (`grow`). A taker reads the land and moves matter only through the
//! contract (`contract`); its books are the life of the cell's (`life::book`).

mod bearing;
mod body;
mod day;
mod deliver;
#[cfg(test)]
pub(crate) mod group_tests;
mod grow;
mod gut;
mod harm;
mod hop;
mod introduce;
mod kill;
mod kind;
mod lodge;
mod meal;
mod members;
mod month;
mod range;
pub(crate) mod recell;
mod satiety;
mod sense;
mod show;
mod slots;
pub mod take;
mod thirst;
mod visit;
pub mod way;

pub use body::{
    day_range, field_activity, flight, gallop, height, kept_work, length, move_work, shell, swim, tissue, walk_speed, BAND, WORK_T,
};
pub use deliver::{deliver, leave_jump, leave_lots, leave_to, TakerFlow, TakerKill};
pub use harm::{slay, slay_named, Blow, Dead, Lost, TakerSlain};
pub use introduce::introduce;
pub use kind::{Kind, Rates};
pub use meal::Meal;
pub use members::Members;
pub use month::step;
// The laws of a body's month, for the situated bodies (`crate::body`).
pub(crate) use body::{body, Body};
pub use day::Use;
pub(crate) use day::{against, Diet};
pub(crate) use grow::Growth;
pub(crate) use gut::{digest, Gut};
pub(crate) use hop::within;
pub(crate) use month::settle;
pub(crate) use satiety::usable;
pub use sense::{sense, Sense};
pub use show::{stride, Stride, TakerDay};
pub(crate) use thirst::{share, work_one, Thirst};
pub(crate) use visit::{layer_kg, lone, lone_take, Got, Lone, Visitor};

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
/// The parts of a taker in `Members::mol`: stored fuel, body matter and prenatal matter.
pub const NF: usize = 3;
pub const STORE: usize = 0;
pub const BODY: usize = 1;
/// Paid matter in developing offspring.
pub const PRENATAL: usize = 2;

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
    /// Per group (`GROUPS`): its members and what they hold
    pub groups: [Members; GROUPS],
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
            groups: [Members::default(); GROUPS],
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
    /// The living mass of slot `x`, its adults and its young, kg.
    pub fn living(&self, mm: &[f64; NF], x: usize) -> f64 {
        self.groups[x].living(mm) + self.groups[FS + x].living(mm)
    }
    /// The members of slot `x`, its adults and its young.
    pub fn members(&self, x: usize) -> f64 {
        self.groups[x].n + self.groups[FS + x].n
    }
    /// The heat capacity of slot `x`, its adults and its young, J/K.
    pub fn cap(&self, chem: &Chemistry, sub: &[usize; NF], x: usize) -> f64 {
        [x, FS + x].iter().map(|&g| self.groups[g].cap(chem, sub)).sum()
    }
    /// Its amounts of each part, group by group (mol).
    pub fn all_mol(&self) -> impl Iterator<Item = &[f64; NF]> + '_ {
        self.groups.iter().map(|g| &g.mol)
    }
    /// Its heat, J.
    pub fn heat(&self) -> f64 {
        self.e.iter().sum()
    }
    /// `killed` members (at most all) of group `g` (its parts the substances `sub`) leave it: each takes its share of
    /// the group's amounts and of its slot's heat, in proportion to the heat capacity it holds. Returns their amounts
    /// of each part, mol, and their heat, J.
    pub(crate) fn remove(&mut self, chem: &Chemistry, sub: &[usize; NF], g: usize, killed: f64) -> ([f64; NF], f64) {
        let x = g % FS;
        let slot_cap = self.cap(chem, sub, x);
        let gone = self.groups[g].take(killed);
        let warmth = if slot_cap > 0.0 { self.e[x] * gone.cap(chem, sub) / slot_cap } else { 0.0 };
        self.e[x] -= warmth;
        (gone.mol, warmth)
    }
    /// With no members to carry them, what the group holds becomes remains.
    pub(crate) fn tidy(&mut self, x: usize, mut gone: impl FnMut(usize, f64)) {
        for g in [x, FS + x] {
            if self.groups[g].n <= 0.0 {
                self.groups[g].empty(&mut gone);
            }
        }
        if self.members(x) <= 0.0 {
            self.root[x] = NO_ROOT;
        }
    }
    /// What the members of slot `x` are to the laws of a body, at rates `rates` (`Rates::animals`).
    pub fn kind(&self, x: usize, rates: Rates) -> Kind {
        Kind { genes: self.genes[x], root: self.root[x], rates }
    }
    /// The adults and the young of slot `x`.
    fn slot_mut(&mut self, x: usize) -> (&mut Members, &mut Members) {
        let (adults, young) = self.groups.split_at_mut(FS);
        (&mut adults[x], &mut young[x])
    }
}

/// The substances of a taker's parts among life's parts.
pub fn sub(p: &Parts) -> [usize; NF] {
    [p.sub[FUEL], p.sub[MATTER], p.sub[MATTER]]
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
