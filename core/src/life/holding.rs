//! Holdings (laws.md 3b): matter that is not ground, plant or body, lying at a place on the map. The cell under its
//! place holds it (`Cell::holdings`, in the order of their numbers). No one owns it, no record says who carries it, and
//! it covers and shades nothing. It holds two sorts: what lies open (the fuel and body matter outside cells with walls)
//! and what is shut (all the rest: the walls, what they shut in and the parts that go with them). Who eats of it picks a
//! sort; rot and flames work on the whole. It rots by the rate of Change, as remains lying on the same ground do (`step`); the
//! takers find each sort as they find seeds (`contract::Layer::Holdings`, `take`); a flame burns it (`flame::burn`). The records
//! at its place eat from it, lay on it and take it along (`body::pile`).

use super::{book, Books, Chunk, Parts, Take, FUEL, MATTER, NP};
use crate::chem::{Chemistry, Reaction};
use crate::contract;
use crate::cover::EMPTY_KG;
use crate::store::ROUNDING;
use crate::World;
use serde::{Deserialize, Serialize};

/// Whether `kg` of matter is too little to lie: under `EMPTY_KG`.
pub(crate) fn too_little(kg: f64) -> bool {
    kg < EMPTY_KG
}

/// The sorts a holding holds, by their places (`Holding::sort`): what lies open and what is shut.
pub const SORTS: usize = 2;
pub const OPEN: usize = 0;
pub const SHUT: usize = 1;

/// Matter lying at a place.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Holding {
    /// Its number, one of those the records take (`Life::number`)
    pub id: u64,
    /// Its place on the map, in squares
    pub at: [f64; 2],
    /// What it holds of each of life's parts in each sort, mol
    pub sorts: [[f64; NP]; SORTS],
    /// Its heat, J
    pub heat: f64,
}

impl Holding {
    /// The holding of a take (`life::Take`): `mol` mol of each of life's parts, `walled` of its fuel and body matter
    /// inside cells with walls, and `heat` J. What is walled of the two is shut, no more than there is of them, and so is
    /// all of the other parts.
    pub fn of(id: u64, at: [f64; 2], (mol, walled): ([f64; NP], [f64; NP]), heat: f64) -> Holding {
        let shut = std::array::from_fn(|q| if q == FUEL || q == MATTER { walled[q].min(mol[q]) } else { mol[q] });
        let open = std::array::from_fn(|q| mol[q] - shut[q]);
        Holding { id, at, sorts: [open, shut], heat }
    }
    /// What it holds of each of life's parts, mol: its sorts together.
    pub fn mol(&self) -> [f64; NP] {
        std::array::from_fn(|q| self.sorts[OPEN][q] + self.sorts[SHUT][q])
    }
    /// What of its fuel and body matter lies inside cells with walls, mol (as `life::Take::walled`): what is shut of them.
    pub fn walled(&self) -> [f64; NP] {
        self.sort(SHUT).1
    }
    /// What it holds of the sort `sort`: of each of life's parts, mol, and what of that lies inside cells with walls,
    /// mol.
    pub fn sort(&self, sort: usize) -> ([f64; NP], [f64; NP]) {
        let held = self.sorts[sort];
        let walled = std::array::from_fn(|q| if sort == SHUT && (q == FUEL || q == MATTER) { held[q] } else { 0.0 });
        (held, walled)
    }
    /// Its mass, kg (the parts' molar masses `mm`).
    pub fn kg(&self, mm: &[f64; NP]) -> f64 {
        self.mol().iter().zip(mm).map(|(a, m)| a * m).sum()
    }
    /// Its mass of each sort, kg (`mm` as `kg`).
    pub fn kg_sorts(&self, mm: &[f64; NP]) -> [f64; SORTS] {
        self.sorts.map(|held| held.iter().zip(mm).map(|(a, m)| a * m).sum())
    }
    /// Whether it is too little to lie: under `EMPTY_KG` (parts' molar masses `mm`).
    pub(crate) fn speck(&self, mm: &[f64; NP]) -> bool {
        too_little(self.kg(mm))
    }
    /// Two holdings at one place are one: amounts and heat add, the lower number stays; one not yet numbered (0) gives way.
    pub fn join(a: Holding, b: Holding) -> Holding {
        let (mut low, high) = if a.id.wrapping_sub(1) < b.id.wrapping_sub(1) { (a, b) } else { (b, a) };
        for (held, more) in low.sorts.iter_mut().zip(high.sorts) {
            held.iter_mut().zip(more).for_each(|(a, b)| *a += b);
        }
        low.heat += high.heat;
        low
    }
    /// Whether it lies at the place `at`, to the bit.
    pub(crate) fn lies_at(&self, at: [f64; 2]) -> bool {
        self.at.map(f64::to_bits) == at.map(f64::to_bits)
    }
    /// The share `g` (at most all) of each sort of it taken, as a holding of its own at its place, not numbered: of
    /// life's parts (`p` of `chem`), with the heat that keeps both it and the rest at its temperature.
    pub(crate) fn part(&mut self, (chem, p): (&Chemistry, &Parts), g: [f64; SORTS]) -> Holding {
        let all = chem.heat_cap(&p.sub, &self.mol());
        let sorts: [[f64; NP]; SORTS] = std::array::from_fn(|s| self.sorts[s].map(|a| a * g[s].clamp(0.0, 1.0)));
        for (held, taken) in self.sorts.iter_mut().zip(sorts) {
            held.iter_mut().zip(taken).for_each(|(a, b)| *a -= b);
        }
        let mut part = Holding { id: 0, at: self.at, sorts, heat: 0.0 };
        if all > 0.0 {
            part.heat = self.heat * (chem.heat_cap(&p.sub, &part.mol()) / all);
        }
        self.heat -= part.heat;
        part
    }
    /// Whether it holds nothing: it is gone.
    pub(crate) fn empty(&self) -> bool {
        self.sorts.iter().flatten().all(|&a| a <= 0.0)
    }
}

/// `new` set down among the holdings `held` of its cell: it joins the one that lies at its place, else lies beside them;
/// the list stays in the order of the numbers, those not yet numbered at its end.
pub(crate) fn set_down(held: &mut Vec<Holding>, new: Holding) {
    let new = match held.iter().position(|h| h.lies_at(new.at)) {
        Some(k) => Holding::join(held.remove(k), new),
        None => new,
    };
    let k = if new.id == 0 { held.len() } else { held.partition_point(|h| h.id != 0 && h.id < new.id) };
    held.insert(k, new);
}

/// Every holding not yet numbered takes its number, in the order of the cells and their lists.
pub(crate) fn name(w: &mut World) {
    let mut numbered = w.life.numbered;
    for h in w.life.cells.iter_mut().flat_map(|c| &mut c.holdings).filter(|h| h.id == 0) {
        numbered += 1;
        h.id = numbered;
    }
    w.life.numbered = numbered;
}

/// Lay `mol` mol of each of life's parts, `walled` of its fuel and body matter inside cells with walls, at the place `at`
/// (squares), at its ground's temperature: an edit booked from the outside node (`contract::placed`). It joins a holding
/// that lies there. Returns the number of the holding that lies there; none where the chemistry has no life, the place is off the map,
/// there is nothing, or an amount is below 0, not finite, or less than what of it is walled.
pub fn lay(w: &mut World, at: [f64; 2], mol: [f64; NP], walled: [f64; NP]) -> Option<u64> {
    let p = Parts::of(&w.chem)?;
    let inside = |v: f64, most: usize| v >= 0.0 && v < most as f64;
    let sound = (0..NP).all(|q| mol[q].is_finite() && walled[q] >= 0.0 && walled[q] <= mol[q]);
    if !sound || !mol.iter().any(|&a| a > 0.0) || !inside(at[0], w.map.w) || !inside(at[1], w.map.h) {
        return None;
    }
    let i = w.cell_under(at);
    let heat = w.chem.heat_cap(&p.sub, &mol) * contract::place(w, i).t;
    let there = w.life.cells[i].holdings.iter().position(|h| h.lies_at(at));
    let id = match there {
        Some(x) => w.life.cells[i].holdings[x].id,
        None => w.life.number(),
    };
    set_down(&mut w.life.cells[i].holdings, Holding::of(id, at, (mol, walled), heat));
    contract::placed(w, i, (0..NP).map(|q| (p.sub[q], mol[q])), heat);
    Some(id)
}

/// The share `g` of the sort `sort` of each of the holdings `held` taken (`Holding::part`), the sums of what is taken. A
/// holding left empty is gone.
pub(crate) fn take(held: &mut Vec<Holding>, parts: (&Chemistry, &Parts), sort: usize, g: f64) -> ([f64; NP], [f64; NP], f64) {
    let (mut mol, mut walled, mut heat) = ([0.0; NP], [0.0; NP], 0.0);
    let mut shares = [0.0; SORTS];
    shares[sort] = g;
    for h in held.iter_mut() {
        let part = h.part(parts, shares);
        let (m, inside) = (part.mol(), part.walled());
        for q in 0..NP {
            (mol[q], walled[q]) = (mol[q] + m[q], walled[q] + inside[q]);
        }
        heat += part.heat;
    }
    held.retain(|h| !h.empty());
    (mol, walled, heat)
}

/// The month of the holdings of every cell of chunk `d`, in the order of its cells: what the records at their places are
/// given leaves them (`give`), then they rot (`rot`).
pub fn step(w: &World, d: &mut Chunk) {
    let Some(p) = Parts::of(&w.chem) else { return };
    for i in d.cells() {
        give(w, d, &p, i);
        if !d.at(i).holdings.is_empty() {
            rot(w, d, &p, i);
        }
    }
}

/// The records of cell `i` of chunk `d` get what their plans ask of the holdings at their places (`life::Grant`), as a
/// take from their own cell (`life::Take`).
fn give(w: &World, d: &mut Chunk, p: &Parts, i: usize) {
    for grant in w.life.gather.grants(i) {
        let held = d.holdings(i);
        let Some(k) = held.iter().position(|h| h.lies_at(grant.at)) else { continue };
        let part = held[k].part((&w.chem, p), grant.share);
        if held[k].empty() {
            held.remove(k);
        }
        let (took, walled) = (part.mol(), part.walled());
        d.out.takes.push(Take { id: grant.id, cell: i, took, walled, heat: part.heat, searching: 0.0, cover_kg: 0.0, prey_kg: 0.0 });
    }
}

/// The holdings of cell `i` of chunk `d`: one under `EMPTY_KG` goes to the ground whole, and the others rot for the
/// month, one after the other, at its ground's temperature and as moist and aired as its ground is to its decomposers
/// (`change::decomposers`; they lie on its land, out of the liquid that stands on it, so no film covers them). Gases go
/// to the air, the rest and the heat of reaction to the ground (`book`), and each ends at the ground's temperature.
fn rot(w: &World, d: &mut Chunk, p: &Parts, i: usize) {
    let (chem, mm, t) = (&w.chem, p.mm(&w.chem), w.t_ground_last(i));
    let (_, moist, aired) = crate::change::decomposers(w, &w.scratch.view(), i);
    contract::open(w, d, i);
    let mut b: Books<0> = Books::new(contract::air(w, d, i), []);
    let (held, moves) = d.holdings_with(i);
    let before: f64 = held.iter().map(|h| h.heat).sum();
    for h in held.iter_mut() {
        if h.speck(&mm) {
            let mol = h.mol();
            (0..NP).for_each(|q| b.dead[p.sub[q]] += mol[q]);
            h.sorts = [[0.0; NP]; SORTS];
        } else {
            decay(w, p, (t, moist, aired), h, &mut b);
        }
    }
    held.retain(|h| !h.empty());
    held.iter_mut().for_each(|h| h.heat = chem.heat_cap(&p.sub, &h.mol()) * t);
    let target = held.iter().map(|h| h.heat).sum();
    book(w, moves, (i, t), (before, 0.0), target, &b);
}

/// The reactions, light's aside, that take one of life's parts `p` and otherwise only gases of the air, each with that part's place and
/// how many of it a reaction unit takes.
fn rots<'a>(chem: &'a Chemistry, p: &'a Parts) -> impl Iterator<Item = (&'a Reaction, usize, f64)> {
    chem.reactions.iter().filter(|rx| !rx.light).filter_map(move |rx| {
        let place = |k: u16| p.sub.iter().position(|&s| s == k as usize);
        let mut parts = rx.inputs.iter().filter_map(|&(k, n)| place(k).map(|q| (q, n as f64)));
        let (q, n) = parts.next()?;
        let air = rx.inputs.iter().all(|&(k, _)| place(k).is_some() || chem.gas_at_surface(k as usize));
        (air && parts.next().is_none()).then_some((rx, q, n))
    })
}

/// Holding `h`, no speck, rots for a month at `t` K, `moist` and `aired`: each reaction that takes one of its parts (`rots`) runs on
/// what the one before left of that solid, at the rate of Change (`change::rate`) and the extent of its law
/// (`change::gone`), no more than the gas the cell's share of its air offers (`Books::room`). It runs on the whole; each
/// sort of a part then changes by the share the part does, and what there is of a part that was not there lies open, but
/// for walls and curbs.
fn decay(w: &World, p: &Parts, (t, moist, aired): (f64, f64, f64), h: &mut Holding, b: &mut Books<0>) {
    let (chem, mm, dt) = (&w.chem, p.mm(&w.chem), w.cfg.calendar().month as f64);
    let was = h.mol();
    let (mut mol, all) = (was, was.iter().sum::<f64>());
    for (rx, q, n) in rots(chem, p) {
        let (lim, kg) = (mol[q] / n, mol.iter().zip(&mm).map(|(a, m)| a * m).sum::<f64>());
        if lim <= 0.0 {
            continue;
        }
        let offered = |k: usize| (b.air[k] - b.ext[k]).max(0.0);
        let gases: f64 = (0..chem.ns()).filter(|&k| b.air[k].is_finite()).map(offered).sum();
        let own = |k: usize| p.sub.iter().position(|&s| s == k).map(|q| mol[q]);
        let r = crate::change::rate(
            rx,
            lim,
            (t, moist),
            |k| own(k).unwrap_or_else(|| offered(k)),
            |k| own(k).unwrap_or(gases),
            |k| own(k).map_or(0.0, |a| a / kg),
        );
        let r = r * crate::change::breathing(rx, |k| chem.gas_at_surface(k), aired);
        let x = (lim * crate::change::gone(r * dt, 0.0)).min(b.room(&p.sub, rx));
        b.run(chem, &p.sub, &mut mol, rx, x);
        assert!(-mol[q] <= ROUNDING * all, "the rot overdrew a part by {:e} of {all:e} mol", -mol[q]);
        mol[q] = mol[q].max(0.0);
    }
    for q in 0..NP {
        if was[q] > 0.0 {
            h.sorts.iter_mut().for_each(|held| held[q] *= mol[q] / was[q]);
        } else {
            h.sorts[if q == FUEL || q == MATTER { OPEN } else { SHUT }][q] = mol[q];
        }
    }
}
