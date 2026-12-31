//! Holdings (laws.md 3b): matter that is not ground, plant or body, lying at a place on the map. The cell under its
//! place holds it (`Cell::holdings`, in the order of their numbers). No one owns it, no record says who carries it, and
//! it covers and shades nothing. It rots by the rate of Change, as remains lying on the same ground do (`step`); the
//! takers find it as they find seeds (`contract::Layer::Holdings`, `take`); a flame burns it (`flame::burn`).

use super::{book, Books, Chunk, Parts, NP};
use crate::chem::{Chemistry, Reaction};
use crate::contract;
use crate::cover::EMPTY_KG;
use crate::World;
use serde::{Deserialize, Serialize};

/// Matter lying at a place.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Holding {
    /// Its number, one of those the records take (`Life::number`)
    pub id: u64,
    /// Its place on the map, in squares
    pub at: [f64; 2],
    /// What it holds of each of life's parts, mol
    pub mol: [f64; NP],
    /// What of `mol` lies inside cells with walls, mol (as `life::Take::walled`)
    pub walled: [f64; NP],
    /// Its heat, J
    pub heat: f64,
}

impl Holding {
    /// Its mass, kg (the parts' molar masses `mm`).
    pub fn kg(&self, mm: &[f64; NP]) -> f64 {
        self.mol.iter().zip(mm).map(|(a, m)| a * m).sum()
    }
    /// Two holdings at one place are one: amounts and heat add, the lower number stays.
    pub fn join(a: Holding, b: Holding) -> Holding {
        let (mut low, high) = if a.id < b.id { (a, b) } else { (b, a) };
        for q in 0..NP {
            low.mol[q] += high.mol[q];
            low.walled[q] += high.walled[q];
        }
        low.heat += high.heat;
        low
    }
    /// Whether it lies at the place `at`, to the bit.
    fn lies_at(&self, at: [f64; 2]) -> bool {
        self.at.map(f64::to_bits) == at.map(f64::to_bits)
    }
}

/// Lay `mol` mol of each of life's parts, `walled` of them inside cells with walls, at the place `at` (squares), at its
/// ground's temperature: an edit booked from the outside node (`contract::placed`). It joins a holding that lies there.
/// Returns the number of the holding that lies there; none where the chemistry has no life, the place is off the map,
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
    let new = Holding { id, at, mol, walled, heat };
    let held = &mut w.life.cells[i].holdings;
    match there {
        Some(x) => held[x] = Holding::join(held[x].clone(), new),
        None => held.push(new),
    }
    contract::placed(w, i, (0..NP).map(|q| (p.sub[q], mol[q])), heat);
    Some(id)
}

/// The share `g` (at most all) of each of the holdings `held` taken: what is taken of each of life's parts, mol, what of
/// it lay inside cells with walls, mol, and the heat that goes with it, J. A holding left empty is gone.
pub(crate) fn take(held: &mut Vec<Holding>, g: f64) -> ([f64; NP], [f64; NP], f64) {
    let g = g.clamp(0.0, 1.0);
    let (mut mol, mut walled, mut heat) = ([0.0; NP], [0.0; NP], 0.0);
    for h in held.iter_mut() {
        for q in 0..NP {
            let (x, inside) = (h.mol[q] * g, h.walled[q] * g);
            (h.mol[q], mol[q]) = (h.mol[q] - x, mol[q] + x);
            (h.walled[q], walled[q]) = (h.walled[q] - inside, walled[q] + inside);
        }
        let x = h.heat * g;
        (h.heat, heat) = (h.heat - x, heat + x);
    }
    held.retain(|h| h.mol.iter().any(|&a| a > 0.0));
    (mol, walled, heat)
}

/// The month of the holdings of every cell of chunk `d`, in the order of its cells (`rot`).
pub fn step(w: &World, d: &mut Chunk) {
    let Some(p) = Parts::of(&w.chem) else { return };
    for i in d.cells() {
        if !d.at(i).holdings.is_empty() {
            rot(w, d, &p, i);
        }
    }
}

/// The holdings of cell `i` of chunk `d` rot for the month, one after the other, at its ground's temperature and as
/// moist and aired as its ground is to its decomposers (`change::decomposers`; they lie on its land, out of the liquid
/// that stands on it, so no film covers them); one under `EMPTY_KG` goes to the ground whole. Gases go to the air, the
/// rest and the heat of reaction to the ground (`book`), and each ends at the ground's temperature.
fn rot(w: &World, d: &mut Chunk, p: &Parts, i: usize) {
    let (chem, mm, t) = (&w.chem, p.mm(&w.chem), w.t_ground_last(i));
    let (_, moist, aired) = crate::change::decomposers(w, &w.scratch.view(), i);
    contract::open(w, d, i);
    let mut b: Books<0> = Books::new(contract::air(w, d, i), []);
    let (held, moves) = d.holdings_with(i);
    let before: f64 = held.iter().map(|h| h.heat).sum();
    for h in held.iter_mut() {
        decay(w, p, (t, moist, aired), h, &mut b);
        if h.kg(&mm) < EMPTY_KG {
            for q in 0..NP {
                b.dead[p.sub[q]] += std::mem::take(&mut h.mol[q]);
            }
            h.walled = [0.0; NP];
        }
    }
    held.retain(|h| h.mol.iter().any(|&a| a > 0.0));
    held.iter_mut().for_each(|h| h.heat = chem.heat_cap(&p.sub, &h.mol) * t);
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

/// Holding `h` rots for a month at `t` K, `moist` and `aired`: each reaction that takes one of its parts (`rots`) runs on
/// what the one before left of that solid, at the rate of Change (`change::rate`) and the extent of its law
/// (`change::gone`), no more than the gas the cell's share of its air offers (`Books::room`). What lies inside cells
/// with walls falls in the same share as its part.
fn decay(w: &World, p: &Parts, (t, moist, aired): (f64, f64, f64), h: &mut Holding, b: &mut Books<0>) {
    let (chem, mm, dt) = (&w.chem, p.mm(&w.chem), w.cfg.calendar().month as f64);
    let was = h.mol;
    for (rx, q, n) in rots(chem, p) {
        let (lim, kg) = (h.mol[q] / n, h.kg(&mm));
        if lim <= 0.0 {
            continue;
        }
        let offered = |k: usize| (b.air[k] - b.ext[k]).max(0.0);
        let gases: f64 = (0..chem.ns()).filter(|&k| b.air[k].is_finite()).map(offered).sum();
        let own = |k: usize| p.sub.iter().position(|&s| s == k).map(|q| h.mol[q]);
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
        b.run(chem, &p.sub, &mut h.mol, rx, x);
        h.mol[q] = h.mol[q].max(0.0);
    }
    for q in (0..NP).filter(|&q| was[q] > 0.0) {
        h.walled[q] *= h.mol[q] / was[q];
    }
}
