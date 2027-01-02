//! A record's month (laws.md 3b), from what it was given: each body finds what it must burn, the pot is shared by the
//! days each is left with, each body digests its part with its own gut, the bodies die by what they could not pay and by
//! wear and frost, and then all grow from one pot: the young, those that are grown joining the adults or leaving, the
//! unborn and the newborns, and the stores.

use super::care;
use super::grow::{bury, grow};
use super::pot::shares;
use crate::contract;
use crate::fauna::{self, way, Body, Growth, Gut, Kind, Members, Thirst, Use, NF, STORE};
use crate::life::{Books, Parts, Situated, DEATHS, FUEL, MATTER, NP, WET_TISSUE};
use crate::rng::{Rng, Stream};
use crate::units::DAY;
use crate::World;

/// What a record took from the cells in a month. The matter is already out of the cells and in no node: the record's month
/// takes it in.
#[derive(Clone, Copy, Debug, Default)]
pub struct Intake {
    /// What it took, mol of each of life's parts, and of that what lies inside cells with walls; the heat that came with it, J
    pub took: [f64; NP],
    pub walled: [f64; NP],
    pub heat: f64,
    /// The time its adults are out searching a day, s, and how far each walked beyond that in the month, m
    pub hours: f64,
    pub walked: f64,
    /// How far each member walked as the record moved, m
    pub moved: f64,
    /// What its adults carried, kg fresh times m: what they brought back from other cells over its way, and what went
    /// along on a move over the move
    pub carried: f64,
    /// The cover and the prey it ate, kg (for the tape; no law reads them)
    pub cover_kg: f64,
    pub prey_kg: f64,
}

/// What a record was given for a month, and where it stands.
#[derive(Clone, Copy, Debug)]
pub struct Given {
    pub intake: Intake,
    /// The cell it stands in
    pub cell: usize,
    /// The temperature of its ground, K, the remains lying on it, kg a m², and each member's share of them, kg
    pub t: f64,
    pub remains: f64,
    pub lying: f64,
}

/// What a record must take in a month and the most it could use, J of what is digested.
#[derive(Clone, Copy, Debug, Default)]
pub struct Need {
    /// What its bodies must burn, with the heat of digesting it
    pub burn: f64,
    /// The most they could use (`satiety`): burnt, built and stored
    pub usable: Use,
    /// The work of all of them walking a metre, J
    pub per_m: f64,
    /// What of `burn` is the adults'
    pub adults: f64,
}

/// What happened in a record's month, for its caller to book and to tell.
#[derive(Debug, Default)]
pub struct Lived {
    /// Newborns, members
    pub born: u32,
    /// The months of birth of the young that grew up, and of those that died
    pub grown: Vec<u64>,
    pub lost: Vec<u64>,
    /// Members that died, by cause (`life::DEATHS`)
    pub died: [f64; DEATHS],
    /// Grown young that left, each a record with its number not yet given (`Situated::name`)
    pub left: Vec<Situated>,
    /// What rounding left below zero and was set to zero, mol
    pub rounded: f64,
    /// What its bodies digested and what they had to burn, J
    pub digested: f64,
    pub due: f64,
    /// The month of birth of each young that had a share of deaths, and those shares by cause
    pub young_died: Vec<(u64, [f64; DEATHS])>,
    /// The liquid its bodies fetched from far cells: the cell, mol
    pub fetch: Vec<(usize, f64)>,
}

/// One body of a record as its month works on it: the members it is (the adults, or one young), what each is, the metres
/// a second it walks in the mean over the day, the work of its other walking in the month, J, and the share of its work
/// its liquid allows.
pub(super) struct One {
    pub(super) body: Body,
    walk: f64,
    way: f64,
    work: f64,
}

impl One {
    /// What its members burn in the month, J.
    fn due(&self, dt: f64) -> f64 {
        self.body.heat(self.walk, self.work) * self.body.n * dt + self.way
    }
}

/// The bodies of record `g`, of kind `kind`: its adults, then each young. An adult walks while it searches for `hours` a
/// day and `walked` m beyond that; a young walks its own day's range; all walk `moved` m as the record moves.
pub(super) fn bodies(w: &World, p: &Parts, kind: &Kind, g: &Situated, given: &Given) -> Vec<One> {
    let (mm, gut) = (fauna::mm(&w.chem, p), Gut::of(&w.chem, p, &w.cfg.phys));
    let ground = (gut.per_wall(), given.remains, given.lying);
    let of = |m: &Members| fauna::body(w, p, kind, (m, &mm), given.t, ground);
    let adults = of(&g.adults);
    let walk = adults.walking * given.intake.hours / DAY;
    // A load costs the walk of its weight: `per_m` for a body's own mass, so for L kg per_m L / m more a metre.
    let load = if adults.m > 0.0 { given.intake.carried * adults.per_m / adults.m } else { 0.0 };
    let way = adults.n * (given.intake.walked + given.intake.moved) * adults.per_m + load;
    let young = g.young.iter().map(|y| {
        let body = of(&y.held);
        One { body, walk: body.walking * body.busy / DAY, way: body.n * given.intake.moved * body.per_m, work: 1.0 }
    });
    std::iter::once(One { body: adults, walk, way, work: 1.0 }).chain(young).collect()
}

/// What record `g` must take in a month of what it is `given` (its place and its walks; not what it took) and the most it
/// could use.
pub fn needs(w: &World, g: &Situated, given: &Given) -> Need {
    let Some(p) = Parts::of(&w.chem) else { return Need::default() };
    let (gut, kind, dt) = (Gut::of(&w.chem, &p, &w.cfg.phys), g.kind(&w.cfg.phys), w.cfg.calendar().month as f64);
    let held = std::iter::once((&g.adults, false)).chain(g.young.iter().map(|y| (&y.held, true)));
    let mut need = Need::default();
    for (one, (m, young)) in bodies(w, &p, &kind, g, given).iter().zip(held) {
        need.per_m += one.body.n * one.body.per_m;
        need.burn += one.due(dt) / (1.0 - w.cfg.phys.feeding_heat);
        need.adults += if young { 0.0 } else { one.due(dt) / (1.0 - w.cfg.phys.feeding_heat) };
        need.usable += fauna::usable(w, (&p, &gut), &kind, (m, &one.body, young)).scaled(one.body.n * dt / DAY);
    }
    need
}

/// The most the guts of the bodies `ones` split of what they are given, mol (a month's).
pub(super) fn gut_most(w: &World, ones: &[One]) -> f64 {
    let dt = w.cfg.calendar().month as f64;
    ones.iter().map(|o| o.body.gut * o.body.n * dt).sum()
}

/// The energy the guts of the bodies `ones` digest of what was taken (`intake`), J.
pub(super) fn digestible(w: &World, p: &Parts, gut: &Gut, ones: &[One], intake: &Intake) -> f64 {
    gut.digestible(&w.chem, p, (&intake.took, &intake.walled), gut_most(w, ones))
}

/// What each body of record `g` (its bodies `ones`) must burn in the month and holds in store, both as the energy of
/// what would pay it, J.
pub(super) fn burden(w: &World, gut: &Gut, ones: &[One], g: &Situated) -> (Vec<f64>, Vec<f64>) {
    let dt = w.cfg.calendar().month as f64;
    let net = 1.0 - w.cfg.phys.feeding_heat;
    let need = ones.iter().map(|o| o.due(dt) / net).collect();
    let held = std::iter::once(&g.adults).chain(g.young.iter().map(|y| &y.held));
    (need, held.map(|m| m.mol[STORE] * gut.fuel() / net).collect())
}

/// The part of the pot each body gets, mol of each of life's parts: of what the record `took`, by its share of the energy
/// its guts digest of it (`shares`, of what each must take and holds, by what each weighs, `care::weights`). The
/// last that gets any takes what is left, so nothing is lost. None where nothing of it can be digested.
fn parts(w: &World, p: &Parts, gut: &Gut, ones: &[One], g: &Situated, given: &Given) -> Option<Vec<[f64; NP]>> {
    let total = digestible(w, p, gut, ones, &given.intake);
    if total <= 0.0 {
        return None;
    }
    let (need, store) = burden(w, gut, ones, g);
    let f = shares(&need, &store, &care::weights(g, g).collect::<Vec<_>>(), total);
    let sum: f64 = f.iter().sum();
    let last = f.iter().rposition(|&x| x > 0.0)?;
    let mut left = given.intake.took;
    let out = f.iter().enumerate().map(|(i, &x)| {
        let part: [f64; NP] = if i == last { left } else { std::array::from_fn(|q| given.intake.took[q] * (x / sum)) };
        (0..NP).for_each(|q| left[q] -= part[q]);
        part
    });
    Some(out.collect())
}

/// A record's bodies as its month begins: each with what it walks, what it gets of the pot and what it asks of liquid.
pub struct Ready {
    ones: Vec<One>,
    /// Each body's part of the pot (none where nothing of it can be digested) and its thirst
    pot: Option<Vec<[f64; NP]>>,
    thirsts: Vec<Thirst>,
}

impl Ready {
    /// The liquid its bodies ask of their cell, mol.
    pub fn asks(&self) -> f64 {
        self.thirsts.iter().map(Thirst::asks).sum()
    }
}

/// The bodies of record `g` at the start of its month, with what it was `given`.
pub fn prepare(w: &World, g: &Situated, given: &Given) -> Ready {
    let Some(p) = Parts::of(&w.chem) else { return Ready { ones: Vec::new(), pot: None, thirsts: Vec::new() } };
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    let ones = bodies(w, &p, &g.kind(&w.cfg.phys), g, given);
    let pot = parts(w, &p, &gut, &ones, g, given);
    let (chem, dt) = (&w.chem, w.cfg.calendar().month as f64);
    let (lv, liquid_mm, matter) = (chem.subs[p.liquid].lv, chem.subs[p.liquid].molar_mass, chem.subs[p.sub[MATTER]].molar_mass);
    let wet = matter * WET_TISSUE / (1.0 - WET_TISSUE) / liquid_mm;
    let thirsts = ones
        .iter()
        .enumerate()
        .map(|(i, o)| Thirst::of(&o.body, o.walk, (dt, lv), pot.as_ref().map_or(0.0, |x| x[i][MATTER] * wet)))
        .collect();
    Ready { ones, pot, thirsts }
}

/// Each body has the share `share` of what it asks of its cell's liquid and fetches what it can of the rest from the
/// nearest open liquid (`way::fetch`), and keeps the work that allows (`fauna::work_one`): the way's work joins what it
/// burns. Returns the share of each that dies of thirst.
fn drink(w: &World, p: &Parts, ready: &mut Ready, (cell, share): (usize, f64), out: &mut Lived) -> Vec<f64> {
    let (chem, dt) = (&w.chem, w.cfg.calendar().month as f64);
    let (lv, liquid_mm, days) = (chem.subs[p.liquid].lv, chem.subs[p.liquid].molar_mass, dt / DAY);
    let mut lack = vec![0.0; ready.ones.len()];
    for ((one, thirst), lack) in ready.ones.iter_mut().zip(&ready.thirsts).zip(&mut lack) {
        let b = one.body;
        if b.n <= 0.0 {
            continue;
        }
        let mut given = thirst.asks() * share;
        let short = (thirst.asks() - given - thirst.eaten).max(0.0);
        let (far, from) = contract::to_liquid(w, cell, short);
        let got = way::fetch((b.n, b.m, b.speed, b.per_m), (short, liquid_mm, days), far, w.cfg.phys.dry_most);
        (given, one.way) = (given + got.mol, one.way + got.work);
        if from != cell && got.mol > 0.0 {
            out.fetch.push((from, got.mol));
        }
        (one.work, *lack) = fauna::work_one(&b, thirst, (one.walk, given), (dt, lv));
    }
    lack
}

/// Each body digests its part of the pot and pays its upkeep, then each loses what it could not keep or drink (`lack`).
/// Returns per body the fuel its store gained, mol, and the body matter all took and did not burn, mol.
fn feed(
    w: &World,
    (p, gut): (&Parts, &Gut),
    (ready, lack): (&mut Ready, &[f64]),
    g: &mut Situated,
    (given, liquid): (&Given, &mut f64),
    (out, r, b): (&mut Lived, &mut Rng, &mut Books<0>),
) -> (Vec<f64>, f64) {
    let dt = w.cfg.calendar().month as f64;
    let kind = g.kind(&w.cfg.phys);
    if ready.pot.is_none() {
        (0..NP).for_each(|q| b.dead[p.sub[q]] += given.intake.took[q]);
    }
    let (mut gained, mut unpaid, mut spared) = (Vec::new(), Vec::new(), 0.0);
    let held = std::iter::once(&mut g.adults).chain(g.young.iter_mut().map(|y| &mut y.held));
    for (i, (one, m)) in ready.ones.iter_mut().zip(held).enumerate() {
        if one.body.n <= 0.0 {
            gained.push(0.0);
            unpaid.push(0.0);
            continue;
        }
        let took = ready.pot.as_ref().map_or([0.0; NP], |x| x[i]);
        let most = one.body.gut * one.body.n * dt;
        let due = one.due(dt);
        let got = fauna::digest(&w.chem, (p, gut), m, (took, &walled(given, &took), most, liquid), due, b);
        (out.digested, out.due) = (out.digested + got.balance + due, out.due + due);
        gained.push(got.gained);
        unpaid.push(got.unpaid);
        spared += got.matter;
    }
    // All digest before any loses members.
    let born: Vec<u64> = g.young.iter().map(|y| y.born).collect();
    let held = std::iter::once(&mut g.adults).chain(g.young.iter_mut().map(|y| &mut y.held));
    for (i, ((one, m), unpaid)) in ready.ones.iter().zip(held).zip(unpaid).enumerate() {
        if one.body.n > 0.0 {
            let died = fauna::settle(w, p, &kind, (m, &one.body), (unpaid, lack[i]), (r, b));
            out.died.iter_mut().zip(died).for_each(|(a, d)| *a += d);
            if i > 0 && died.iter().any(|&d| d > 0.0) {
                out.young_died.push((born[i - 1], died));
            }
        }
    }
    (gained, spared)
}

/// Of what lies inside cells with walls of what the record was `given`, the part in the share `took` of the pot.
fn walled(given: &Given, took: &[f64; NP]) -> [f64; NP] {
    std::array::from_fn(|q| {
        if (q == FUEL || q == MATTER) && given.intake.took[q] > 0.0 {
            given.intake.walled[q] * (took[q] / given.intake.took[q])
        } else {
            0.0
        }
    })
}

/// The heat of digesting its part of the pot heats each body (`Body::feed`), and the vapour its bodies then shed at
/// their work, mol.
fn warm(w: &World, (p, gut): (&Parts, &Gut), ready: &mut Ready, lack: &[f64], given: &Given) -> f64 {
    let (lv, dt) = (w.chem.subs[p.liquid].lv, w.cfg.calendar().month as f64);
    let mut shed = 0.0;
    for (i, one) in ready.ones.iter_mut().enumerate().filter(|(_, o)| o.body.n > 0.0) {
        let took = ready.pot.as_ref().map_or([0.0; NP], |x| x[i]);
        one.body.feed(w, (p, gut), (&took, &walled(given, &took)));
        shed += one.body.vapour(one.walk, one.work, lv) * one.body.n * dt * (1.0 - lack[i]);
    }
    shed
}

/// The month of record `g`, its bodies `ready` (`prepare`) with what it was `given`, its reactions booked in `b`; its
/// draws are of its own stream of the month (`Stream::Situated`, keyed by its number, never by its place). Its bodies
/// have the share `share` of the liquid they ask of their cell and fetch of the rest (`drink`); `vapour` is told what they
/// shed, mol, takes it from the ground, and says the liquid left there for their guts, mol. The month moves no heat: the
/// caller books what the record takes and gives with the ground, the heat of it and of those that left coming to their
/// `Situated::warmth` less what the vapour took, and shares what they then hold among them (`share_heat`); so the dead's
/// heat goes to the ground.
pub fn month(
    w: &World,
    g: &mut Situated,
    given: &Given,
    mut ready: Ready,
    share: f64,
    vapour: impl FnOnce(f64) -> f64,
    b: &mut Books<0>,
) -> Lived {
    let mut out = Lived::default();
    let r = &mut Rng::taker(w.seed, w.month(), Stream::Situated, g.id);
    let Some(p) = Parts::of(&w.chem) else { return out };
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    let kind = g.kind(&w.cfg.phys);
    let lack = drink(w, &p, &mut ready, (given.cell, share), &mut out);
    let shed = warm(w, (&p, &gut), &mut ready, &lack, given);
    // The liquid the ground holds for its guts, what digesting takes of it gone for the growing.
    let mut liquid = vapour(shed);
    let (mut gained, spared) = feed(w, (&p, &gut), (&mut ready, &lack), g, (given, &mut liquid), (&mut out, r, b));
    let mut ones = ready.ones;
    bury(&p, g, (&mut ones, &mut gained), &mut out, b);
    let growth = Growth::of(w, (&p, &gut), kind);
    grow(w, &growth, g, (&ones, &gained, spared), &mut liquid, (&mut out, r, b));
    let held = std::iter::once(&mut g.adults).chain(g.young.iter_mut().map(|y| &mut y.held));
    held.for_each(|m| m.rounded(&mut out.rounded));
    out
}

/// The heat `held` J of record `g` and of the records that left it, on ground at `t` K, shared among them by their
/// `Situated::warmth`.
pub fn share_heat(w: &World, g: &mut Situated, left: &mut [Situated], t: f64, held: f64) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let sub: [usize; NF] = fauna::sub(&p);
    let warmth = |x: &Situated| x.warmth(&w.chem, &sub, t);
    let all: f64 = warmth(g) + left.iter().map(warmth).sum::<f64>();
    let share = if all > 0.0 { held / all } else { 0.0 };
    g.heat = warmth(g) * share;
    left.iter_mut().for_each(|x| x.heat = warmth(x) * share);
}
