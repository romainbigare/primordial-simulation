//! A record's month (laws.md 3b), from what it was given: each body finds what it must burn, the pot is shared by the
//! days each is left with, each body digests its part with its own gut, the bodies die by what they could not pay and by
//! wear and frost, and then all grow from one pot: the young, those that are grown joining the adults or leaving, the
//! unborn and the newborns, and the stores.

use super::pot::shares;
use crate::fauna::{self, Body, Growth, Gut, Kind, Members, NF, STORE};
use crate::life::{Books, Parts, Situated, Young, DEATHS, FUEL, MATTER, NP};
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
}

/// What a record was given for a month, and where it stands.
#[derive(Clone, Copy, Debug)]
pub struct Given {
    pub intake: Intake,
    /// The key liquid the ground holds for its guts to split walls with, mol
    pub liquid: f64,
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
    pub most: f64,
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
}

/// One body of a record as its month works on it: the members it is (the adults, or one young), what each is, the metres
/// a second it walks in the mean over the day, and the work of its other walking in the month, J.
struct One {
    body: Body,
    walk: f64,
    way: f64,
}

impl One {
    /// What its members burn in the month, J.
    fn due(&self, dt: f64) -> f64 {
        self.body.heat(self.walk, 1.0) * self.body.n * dt + self.way
    }
}

/// The bodies of record `g`, of kind `kind`: its adults, then each young. An adult walks while it searches for `hours` a
/// day and `walked` m beyond that; a young walks its own day's range.
fn bodies(w: &World, p: &Parts, kind: &Kind, g: &Situated, given: &Given) -> Vec<One> {
    let (mm, gut) = (fauna::mm(&w.chem, p), Gut::of(&w.chem, p, &w.cfg.phys));
    let ground = (gut.per_wall(), given.remains, given.lying);
    let of = |m: &Members| fauna::body(w, p, kind, (m, &mm), given.t, ground);
    let adults = of(&g.adults);
    let walk = adults.walking * given.intake.hours / DAY;
    let way = adults.n * given.intake.walked * adults.per_m;
    let young = g.young.iter().map(|y| {
        let body = of(&y.held);
        One { body, walk: body.walking * body.busy / DAY, way: 0.0 }
    });
    std::iter::once(One { body: adults, walk, way }).chain(young).collect()
}

/// What record `g` must take in a month of what it is `given` (its place and its walks; not what it took) and the most it
/// could use.
pub fn needs(w: &World, g: &Situated, given: &Given) -> Need {
    let Some(p) = Parts::of(&w.chem) else { return Need::default() };
    let (gut, kind, dt) = (Gut::of(&w.chem, &p, &w.cfg.phys), g.kind(&w.cfg.phys), w.cfg.calendar().month as f64);
    let held = std::iter::once((&g.adults, false)).chain(g.young.iter().map(|y| (&y.held, true)));
    let mut need = Need::default();
    for (one, (m, young)) in bodies(w, &p, &kind, g, given).iter().zip(held) {
        need.burn += one.due(dt) / (1.0 - w.cfg.phys.feeding_heat);
        need.most += fauna::most(w, (&p, &gut), &kind, (m, &one.body, young)) * one.body.n * dt / DAY;
    }
    need
}

/// The part of the pot each body gets, mol of each of life's parts: of what the record `took`, by its share of the energy
/// its guts digest of it (`shares`, of what each must take, its store counted as the energy of what would pay it). The
/// last that gets any takes what is left, so nothing is lost. None where nothing of it can be digested.
fn parts(w: &World, p: &Parts, gut: &Gut, ones: &[One], g: &Situated, given: &Given) -> Option<Vec<[f64; NP]>> {
    let dt = w.cfg.calendar().month as f64;
    let net = 1.0 - w.cfg.phys.feeding_heat;
    let most: f64 = ones.iter().map(|o| o.body.gut * o.body.n * dt).sum();
    let total = gut.digestible(&w.chem, p, (&given.intake.took, &given.intake.walled), most);
    if total <= 0.0 {
        return None;
    }
    let need: Vec<f64> = ones.iter().map(|o| o.due(dt) / net).collect();
    let held = std::iter::once(&g.adults).chain(g.young.iter().map(|y| &y.held));
    let store: Vec<f64> = held.map(|m| m.mol[STORE] * gut.fuel() / net).collect();
    let f = shares(&need, &store, total);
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

/// Each body digests its part of the pot and pays its upkeep, then each loses what it could not keep. Returns per body
/// the fuel its store gained, mol, and the body matter all took and did not burn, mol.
fn feed(
    w: &World,
    (p, gut): (&Parts, &Gut),
    ones: &mut [One],
    g: &mut Situated,
    (given, liquid): (&Given, &mut f64),
    (out, r, b): (&mut Lived, &mut Rng, &mut Books<0>),
) -> (Vec<f64>, f64) {
    let dt = w.cfg.calendar().month as f64;
    let kind = g.kind(&w.cfg.phys);
    let pot = parts(w, p, gut, ones, g, given);
    if pot.is_none() {
        (0..NP).for_each(|q| b.dead[p.sub[q]] += given.intake.took[q]);
    }
    let (mut gained, mut unpaid, mut spared) = (Vec::new(), Vec::new(), 0.0);
    let held = std::iter::once(&mut g.adults).chain(g.young.iter_mut().map(|y| &mut y.held));
    for (i, (one, m)) in ones.iter_mut().zip(held).enumerate() {
        if one.body.n <= 0.0 {
            gained.push(0.0);
            unpaid.push(0.0);
            continue;
        }
        let took = pot.as_ref().map_or([0.0; NP], |x| x[i]);
        let walled: [f64; NP] = std::array::from_fn(|q| {
            if (q == FUEL || q == MATTER) && given.intake.took[q] > 0.0 {
                given.intake.walled[q] * (took[q] / given.intake.took[q])
            } else {
                0.0
            }
        });
        one.body.feed(w, (p, gut), (&took, &walled));
        let most = one.body.gut * one.body.n * dt;
        let got = fauna::digest(&w.chem, (p, gut), m, (took, &walled, most, liquid), one.due(dt), b);
        gained.push(got.gained);
        unpaid.push(got.unpaid);
        spared += got.matter;
    }
    // All digest before any loses members.
    let held = std::iter::once(&mut g.adults).chain(g.young.iter_mut().map(|y| &mut y.held));
    for ((one, m), unpaid) in ones.iter().zip(held).zip(unpaid) {
        if one.body.n > 0.0 {
            let died = fauna::settle(w, p, &kind, (m, &one.body), (unpaid, 0.0), (r, b));
            out.died.iter_mut().zip(died).for_each(|(a, d)| *a += d);
        }
    }
    (gained, spared)
}

/// The dead are no longer held: what a body with no members holds goes to the remains, and the young that died leave the
/// list (their months of birth in `lost`), with their bodies, fuel gains and `ones`.
fn bury(p: &Parts, g: &mut Situated, (ones, gained): (&mut Vec<One>, &mut Vec<f64>), out: &mut Lived, b: &mut Books<0>) {
    let sub = fauna::sub(p);
    if g.adults.n <= 0.0 {
        g.adults.empty(|q, m| b.dead[sub[q]] += m);
    }
    for k in (0..g.young.len()).rev() {
        if g.young[k].held.n <= 0.0 {
            g.young[k].held.empty(|q, m| b.dead[sub[q]] += m);
            out.lost.push(g.young.remove(k).born);
            ones.remove(k + 1);
            gained.remove(k + 1);
        }
    }
}

/// The record grows from one pot (`Growth`): each body puts aside of its surplus, the young grow by what the pot gives
/// each, those grown join the adults or, by the chance `Physics::leave_share`, leave; the adults build their unborn and
/// bear; what is left fills the stores of all by the same part.
fn grow(
    w: &World,
    growth: &Growth,
    g: &mut Situated,
    (ones, gained, spared): (&[One], &[f64], f64),
    liquid: &mut f64,
    (out, r, b): (&mut Lived, &mut Rng, &mut Books<0>),
) {
    let mut pot = growth.pot(spared);
    growth.put_aside(&mut g.adults, gained[0], &mut pot);
    g.young.iter_mut().zip(&gained[1..]).for_each(|(y, &gained)| growth.put_aside(&mut y.held, gained, &mut pot));
    let mut wanted: f64 = g.young.iter().zip(&ones[1..]).map(|(y, one)| growth.wants(&y.held, &one.body)).sum();
    for (y, one) in g.young.iter_mut().zip(&ones[1..]) {
        let Some(before) = growth.raise(&mut y.held, &one.body, &mut wanted, &mut pot, b) else { continue };
        let grown = growth.mature(&mut y.held, before, r);
        if grown.n <= 0.0 {
            continue;
        }
        out.grown.push(y.born);
        if r.f64() < w.cfg.phys.leave_share {
            let (from, root, genes, at) = (g.id, g.root, g.genes, g.at);
            out.left.push(Situated { id: 0, from, line: 0, root, genes, adults: grown, young: Vec::new(), heat: 0.0, at });
        } else {
            g.adults.add(&grown);
        }
    }
    g.young.retain(|y| y.held.n > 0.0);
    let mut newborns = growth.bear(&mut g.adults, (&ones[0].body, 1.0), &mut pot, b);
    out.born = newborns.n as u32;
    let born = w.month();
    for _ in 0..out.born {
        g.young.push(Young { held: newborns.take(1.0), born });
    }
    let mut all: Vec<&mut Members> = std::iter::once(&mut g.adults).chain(g.young.iter_mut().map(|y| &mut y.held)).collect();
    growth.put_back(&mut [&mut all[..]], pot, liquid, r, b);
}

/// The month of record `g` with what it was `given`, its reactions booked in `b`; its draws are of its own stream of the
/// month (`Stream::Situated`, keyed by its number, never by its place). It moves no heat: the caller books what the
/// record takes and gives with the ground, the heat of it and of those that left coming to their `Situated::warmth`, and
/// shares what they then hold among them (`share_heat`); so the dead's heat goes to the ground.
pub fn month(w: &World, g: &mut Situated, given: &Given, b: &mut Books<0>) -> Lived {
    let mut out = Lived::default();
    let r = &mut Rng::taker(w.seed, w.month(), Stream::Situated, g.id);
    let Some(p) = Parts::of(&w.chem) else { return out };
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    let kind = g.kind(&w.cfg.phys);
    let mut ones = bodies(w, &p, &kind, g, given);
    // The liquid the ground holds for its guts, what digesting takes of it gone for the growing.
    let mut liquid = given.liquid;
    let (mut gained, spared) = feed(w, (&p, &gut), &mut ones, g, (given, &mut liquid), (&mut out, r, b));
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
