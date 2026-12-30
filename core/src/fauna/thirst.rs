//! A slot's thirst in a month (laws.md 3b): the key liquid it needs is the larger of the whole flux a free-living body
//! turns over (which holds its vapour at its mean field work) and the vapour that cools it at its work; it has its share of the open liquid its cell offers and the liquid of what it eats. Where
//! that is less than its need its work is cut first (searching, handling and building together), down to where the heat
//! it must shed needs no more liquid than it has: less work makes less heat. Only where at no work at all its need is
//! still unmet do its members die, by the unmet share (`LACK`).

use super::body::Body;
use super::{take, way, GROUPS};
use crate::contract;
use crate::life::{Parts, MATTER, WET_TISSUE};
use crate::units::DAY;
use crate::World;

/// Halvings of the search for the share of work a slot's liquid allows: to a millionth.
const HALVINGS: u32 = 20;

/// What a slot asks and has of liquid over the month, mol: its need at a share of work (`need`), and the liquid of what
/// it eats at full work.
#[derive(Clone, Copy, Default)]
pub(crate) struct Thirst {
    /// Its whole flux, and its vapour at no work and what its vapour grows by at full work
    least: f64,
    rest: f64,
    work: f64,
    /// The liquid of what it eats at full work
    pub(crate) eaten: f64,
}

impl Thirst {
    /// The slot of members `b`, searching `walk` m a s at full work, over `dt` s, with the liquid's heat of
    /// vaporisation `lv` J/mol, eating `eaten` mol of liquid at full work.
    pub(crate) fn of(b: &Body, walk: f64, (dt, lv): (f64, f64), eaten: f64) -> Thirst {
        let all = b.n * dt;
        let rest = b.vapour(walk, 0.0, lv) * all;
        Thirst { least: b.least * all, rest, work: b.vapour(walk, 1.0, lv) * all - rest, eaten }
    }
    /// Its need at the share `work` of its work, mol: its whole flux, or the vapour of the heat its coat does not pass
    /// where that is more (the flux holds the vapour at its mean work, so the two are not added).
    pub(crate) fn need(&self, b: &Body, walk: f64, (dt, lv): (f64, f64), work: f64) -> f64 {
        self.least.max(b.vapour(walk, work, lv) * b.n * dt)
    }
    /// What it asks of its cell at full work, mol: its whole need (the liquid of what it eats is a share of its work,
    /// which a cut would lose).
    pub(crate) fn asks(&self) -> f64 {
        self.least.max(self.rest + self.work)
    }
}

/// The share of work each slot keeps and the share of its members that die of thirst (`work_one`), where `given` mol of
/// its cell's liquid is each slot's.
pub(super) fn work(
    bodies: &[Body; GROUPS],
    thirsts: &[Thirst; GROUPS],
    afoot: &[f64; GROUPS],
    given: &[f64; GROUPS],
    over: (f64, f64),
) -> ([f64; GROUPS], [f64; GROUPS]) {
    let (mut work, mut lack) = ([1.0; GROUPS], [0.0; GROUPS]);
    for x in (0..GROUPS).filter(|&x| bodies[x].n > 0.0) {
        (work[x], lack[x]) = work_one(&bodies[x], &thirsts[x], (afoot[x], given[x]), over);
    }
    (work, lack)
}

/// The share of work members `b` of thirst `s`, searching `walk` m a s at full work, keep over `dt` s where `given` mol of
/// liquid is theirs, and the share of them that die of thirst (`LACK`): the most work at which their need is no more than
/// that and the liquid of what they eat at that work (eaten as their work); at no work, the share of their need unmet.
pub(crate) fn work_one(b: &Body, s: &Thirst, (walk, given): (f64, f64), (dt, lv): (f64, f64)) -> (f64, f64) {
    let short = |f: f64| s.need(b, walk, (dt, lv), f) - given - f * s.eaten;
    if short(1.0) <= 0.0 {
        return (1.0, 0.0);
    }
    let at_rest = s.need(b, walk, (dt, lv), 0.0);
    if short(0.0) > 0.0 {
        return (0.0, short(0.0) / at_rest);
    }
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..HALVINGS {
        let mid = 0.5 * (lo + hi);
        if short(mid) > 0.0 {
            hi = mid
        } else {
            lo = mid
        }
    }
    (lo, 0.0)
}

/// The share of what they ask that each of eaters asking `asked` mol in all gets of `open` mol of liquid: all of it where
/// there is enough for all.
pub(crate) fn share(asked: f64, open: f64) -> f64 {
    if asked > open {
        open / asked
    } else {
        1.0
    }
}

/// Each slot's share of `open` mol of its cell's liquid: what it asks (`Thirst::asks`) by `share`.
pub(super) fn shares(thirsts: &[Thirst; GROUPS], open: f64) -> [f64; GROUPS] {
    let f = share(thirsts.iter().map(Thirst::asks).sum(), open);
    std::array::from_fn(|x| thirsts[x].asks() * f)
}

/// What the slots of a cell do for liquid in the month: the share of their work each keeps, the share of its members
/// that die of thirst, the work of their ways, J (to the liquid, and about the cells, `hop`), the cell each fetched
/// liquid from and the mol, and the mol each drank (what `show` makes its drinks a day of).
pub(super) struct Liquids {
    pub(super) work: [f64; GROUPS],
    pub(super) lack: [f64; GROUPS],
    pub(super) way: [f64; GROUPS],
    pub(super) drink: [(usize, f64); GROUPS],
    pub(super) drunk: [f64; GROUPS],
}

/// The plan of the slots `bodies` of cell `i` for liquid: what they would take of `layers` at full work and the
/// liquid of it (`WET_TISSUE` of the living mass of the body matter), their need at that work (`Thirst`), their shares of
/// the open liquid `found`, what they fetch by the way to the nearest open liquid of the rest (`way::fetch`), the work
/// each keeps (`work`), and what they drink: their need beyond the liquid of what
/// they eat, no more than their share and what they fetch, which is all of it where their work is cut.
pub(super) fn liquids(
    w: &World,
    p: &Parts,
    (i, bodies): (usize, &[Body; GROUPS]),
    layers: &[take::Found],
    found: &contract::Liquid,
    at_full: &take::Solved,
) -> Liquids {
    let (chem, dt) = (&w.chem, w.cfg.calendar().month as f64);
    let (lv, liquid_mm, days) = (chem.subs[p.liquid].lv, chem.subs[p.liquid].molar_mass, dt / DAY);
    let (full, searching) = (&at_full.0, &at_full.1);
    let matter = chem.subs[p.sub[MATTER]].molar_mass;
    let wet: Vec<f64> =
        layers.iter().map(|f| f.shown.parts[MATTER] * matter / f.shown.kg * WET_TISSUE / (1.0 - WET_TISSUE) / liquid_mm).collect();
    let afoot: [f64; GROUPS] = std::array::from_fn(|x| bodies[x].walking * searching[x] / DAY);
    let thirsts: [Thirst; GROUPS] =
        std::array::from_fn(|x| Thirst::of(&bodies[x], afoot[x], (dt, lv), full[x].iter().zip(&wet).map(|(k, l)| k * l).sum()));
    let mut given = shares(&thirsts, found.open + found.running + found.soft);
    let (mut work_of_way, mut drink, mut drunk) = ([0.0; GROUPS], [(i, 0.0); GROUPS], [0.0; GROUPS]);
    for x in (0..GROUPS).filter(|&x| bodies[x].n > 0.0) {
        let (b, short) = (&bodies[x], (thirsts[x].asks() - given[x] - thirsts[x].eaten).max(0.0));
        let (way, from) = contract::to_liquid(w, i, short);
        let got = way::fetch((b.n, b.m, b.speed, b.per_m), (short, liquid_mm, days), way, w.cfg.phys.dry_most);
        (given[x], work_of_way[x], drink[x]) = (given[x] + got.mol, got.work, (from, got.mol));
        drunk[x] = given[x].min((thirsts[x].asks() - thirsts[x].eaten).max(0.0));
    }
    let (work, lack) = work(bodies, &thirsts, &afoot, &given, (dt, lv));
    Liquids { work, lack, way: work_of_way, drink, drunk }
}
