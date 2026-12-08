//! The members that leave (laws.md 3b): of a slot's young that mature in a month a share leaves for cells the dispersal
//! kernel of the seeds draws (`life::lot`), the members that walk to other cells (`hop`), and the liquid its members
//! fetched from a far cell, which is that cell's. All wait in the outbox of their cell (`Outbox`) and land after every
//! chunk ran (`land`), cell by cell in the order of the cells and of what each sent, as the cover's seeds land.

use super::grow::{whole, Grown};
use super::hop::Hops;
use super::lodge::{room, take_slot};
use super::{mm, sub, Fauna, FS, NF, NG, N_WHOLE};
use crate::contract;
use crate::life::{lot, Parts, SPENT};
use crate::rng::{Purpose, Rng};
use crate::World;

/// The lots the maturing young of a slot over `N_WHOLE` leave in, each landing where the kernel draws (`life::lot`); under
/// it each young leaves alone. It sets the noise of where they land, not the mean (as the seeds' lots).
const LOTS: usize = 8;
/// A lot of walkers of a group over `N_WHOLE` is no fewer members than this: a lot of less stays (a rule of the model).
const LOT_LEAST: f64 = 1.0;
/// The bit that keeps the keys of the draws of landing apart from those of the slots' months (`Purpose::Fauna`).
const LANDING: u64 = 1 << 62;
/// The bits of a landing's key that number what one cell sent.
const SENT_BITS: u32 = 20;

/// A lot of members of one group of slot `slot` that left for cell `to`: their starting kind and genes, whether they are
/// young (else adults), their members, their amounts (mol of each part) and their heat, J.
#[derive(Clone, Debug)]
pub(crate) struct Lot {
    to: u32,
    slot: u32,
    root: u32,
    genes: [f32; NG],
    young: bool,
    n: f64,
    mol: [f64; NF],
    pub(super) heat: f64,
}

impl Lot {
    /// Their heat capacity in `chem` for parts of the substances `sub`, J/K.
    pub(super) fn cap(&self, chem: &crate::chem::Chemistry, sub: &[usize; NF]) -> f64 {
        (0..NF).map(|q| self.mol[q] * chem.subs[sub[q]].cp).sum()
    }
    /// The temperature its body keeps on ground at `t` K.
    pub(super) fn tb(&self, t: f64) -> f64 {
        (self.genes[super::KEEP] as f64).max(t)
    }
}

/// A lot that landed alive in a month (`land`): the members that left slot `from_slot` of cell `from` and joined slot
/// `to_slot` of cell `to`, for the tape (`Counters::taker_flows`).
#[derive(Clone, Copy, Debug)]
pub struct TakerFlow {
    pub from: u32,
    pub from_slot: u32,
    pub to: u32,
    pub to_slot: u32,
    pub members: f64,
}

/// The members of prey group `prey_group` (`GROUPS`: slot `prey_group % FS`, the young from `FS` on) of cell `cell` that eater
/// group `eater_group` of the same cell killed in a month, for the tape (`Counters::taker_kills`): the part of each kill that
/// eater took.
#[derive(Clone, Copy, Debug)]
pub struct TakerKill {
    pub cell: u32,
    pub prey_group: u32,
    pub eater_group: u32,
    pub members: f64,
}

/// What a slot of takers of cell `cell` did in its last month, for the tape (`Counters::taker_days`; no law reads it): the
/// speed of its members over the ground while they search and eat, m/s (`Body::walking`), the share of the day they are
/// out eating, searching and handling (`take::scheme`), the drinks a member takes a day of its own cell's liquid and what
/// it fetches (`way::drinks`) and the cell it fetches liquid from (its own where it fetches none).
#[derive(Clone, Copy, Debug)]
pub struct TakerDay {
    pub cell: u32,
    pub slot: u32,
    pub forage: f64,
    pub out: f64,
    pub drinks: f64,
    pub from: u32,
}

/// What a cell's takers sent in their last month, landed after every chunk ran (`land`): the lots that left, and per
/// far cell the key liquid they fetched from it, mol.
#[derive(Clone, Debug, Default)]
pub(crate) struct Outbox {
    pub(super) lots: Vec<Lot>,
    pub(super) drink: Vec<(u32, f64)>,
}

/// The young of slot `x` of `f` in cell `i` that matured this month, `n` members holding `moved` mol of each part in its
/// adults: in lots (one a member under `N_WHOLE`, else `LOTS`), each drawn from `r` by the kernel (`life::lot`); the lots
/// that land in another cell leave its adults for the outbox.
pub(super) fn disperse(w: &World, (f, x, i): (&mut Fauna, usize, usize), (n, moved): (f64, &[f64; NF]), r: &mut Rng) {
    if n <= 0.0 {
        return;
    }
    let lots = if n < N_WHOLE { n as usize } else { LOTS };
    let share = 1.0 / lots as f64;
    for _ in 0..lots {
        let Some(j) = lot(w, i, r).filter(|&j| j != i) else { continue };
        let mol: [f64; NF] = std::array::from_fn(|q| moved[q] * share);
        f.n[x] -= n * share;
        (0..NF).for_each(|q| f.mol[x][q] -= mol[q]);
        f.out.lots.push(Lot { to: j as u32, slot: x as u32, root: f.root[x], genes: f.genes[x], young: false, n: n * share, mol, heat: 0.0 });
    }
}

/// The members of slot `x` of `f` that walk to other cells in the month by `hops` (of its adults, of its young): of each group the share its `hops` give
/// each cell, but the newborns of the month (`grown`), who stay where they were born. A group under `N_WHOLE` members
/// is whole: each member draws its cell from `r`, in the order of its group (adults, then young) and of the cells; a
/// real count sends its share, in lots of at least `LOT_LEAST` members, the rest staying. Each lot carries its share of the
/// group's amounts and leaves for the outbox. A group that falls under `N_WHOLE` becomes whole (`whole`). Returns the
/// members sent.
pub(super) fn send(f: &mut Fauna, x: usize, hops: &[Hops; 2], grown: &Grown, r: &mut Rng) -> f64 {
    let mut sent = 0.0;
    for g in [x, FS + x] {
        let hops = &hops[g / FS];
        let young = g >= FS;
        let (born, held, stored) = if young { (grown.born, grown.held, grown.stored) } else { (0.0, 0.0, 0.0) };
        let n = f.n[g] - born;
        if n <= 0.0 || hops.to.is_empty() {
            continue;
        }
        let ready = |q: usize, mol: f64| match q {
            super::BODY if young => mol - held,
            super::STORE if young => mol - stored,
            _ => mol,
        };
        let base: [f64; NF] = std::array::from_fn(|q| ready(q, f.mol[g][q]).max(0.0));
        let counted = f.n[g] < N_WHOLE;
        let members: Vec<f64> = if counted { whole_draws(n, hops, r) } else { hops.to.iter().map(|&(_, s)| n * s).collect() };
        for (&(to, _), m) in hops.to.iter().zip(members) {
            if m <= 0.0 || (!counted && m < LOT_LEAST) {
                continue;
            }
            let mol: [f64; NF] = std::array::from_fn(|q| base[q] * m / n);
            f.n[g] -= m;
            (0..NF).for_each(|q| f.mol[g][q] -= mol[q]);
            f.out.lots.push(Lot { to, slot: x as u32, root: f.root[x], genes: f.genes[x], young, n: m, mol, heat: 0.0 });
            sent += m;
        }
        f.n[g] = whole(f.n[g], r);
    }
    sent
}

/// Where each of `n` whole members of a group ends (`send`): each draws one uniform and takes the cell whose share it
/// falls in, or stays; the members that end in each of the cells of `hops`.
fn whole_draws(n: f64, hops: &Hops, r: &mut Rng) -> Vec<f64> {
    let mut at = vec![0.0; hops.to.len()];
    for _ in 0..n as usize {
        let (mut u, mut cell) = (r.f64(), None);
        for (k, &(_, s)) in hops.to.iter().enumerate() {
            if u < s {
                cell = Some(k);
                break;
            }
            u -= s;
        }
        if let Some(k) = cell {
            at[k] += 1.0;
        }
    }
    at
}

/// After every chunk ran: what each cell's takers sent (`Outbox`) lands, cell by cell in the order of the cells and of
/// what it sent. A lot that reaches land joins the slot `room` gives it there (a slot in deficit it takes dies as
/// remains), in its group, with its heat, its count whole under `N_WHOLE` by a keyed draw; a lot that reaches no land, or
/// finds no room, dies there, its matter and heat to its ground (`contract::died_at`). The potential energy of what moved
/// is booked (`contract::travelled`). Then the liquid fetched is taken from the far cells (`contract::fetched`). The lots
/// that landed are counted for the tape (`Counters::taker_flows`), those of this month only.
pub fn land(w: &mut World) {
    w.counts.taker_flows.clear();
    let Some(p) = Parts::of(&w.chem) else { return };
    let (sub, mm) = (sub(&p), mm(&w.chem, &p));
    let n = w.life.cells.len();
    let (mut sent, mut asks) = (vec![[0.0; 2]; n], Vec::new());
    for from in 0..n {
        let out = std::mem::take(&mut w.life.cells[from].fauna.out);
        asks.extend(out.drink.iter().map(|&(j, mol)| (j as usize, from, mol)));
        for (k, b) in out.lots.into_iter().enumerate() {
            let to = b.to as usize;
            let kg: f64 = (0..NF).map(|q| b.mol[q] * mm[q]).sum();
            (sent[from][0], sent[to][1]) = (sent[from][0] + kg, sent[to][1] + kg);
            let mut r = Rng::new(w.seed, w.month(), LANDING | (from as u64) << SENT_BITS | k as u64, Purpose::Fauna);
            let landed = if contract::land(w, to) > 0.0 { arrive(w, to, &b, &mut r) } else { Err(b.n) };
            match landed {
                Ok(slot) => w.counts.taker_flows.push(TakerFlow { from: from as u32, from_slot: b.slot, to: b.to, to_slot: slot as u32, members: b.n }),
                Err(dead) => {
                    w.counts.takers_died[SPENT as usize] += dead;
                    contract::died_at(w, to, (0..NF).map(|q| (sub[q], b.mol[q])), b.heat);
                }
            }
        }
    }
    contract::travelled(w, sent.into_iter().enumerate().filter(|x| x.1 != [0.0; 2]));
    contract::fetched(w, &asks);
}

/// Lot `b` arrives in cell `to` (its takers `f`): it joins its group of the slot `room` gives, a slot in deficit it
/// takes dying as remains (`contract::died_at`, its heat with it). Returns the slot it joined, or the members that die for
/// want of room.
fn arrive(w: &mut World, to: usize, b: &Lot, r: &mut Rng) -> Result<usize, f64> {
    let p = Parts::of(&w.chem).ok_or(b.n)?;
    let (sub, mm) = (sub(&p), mm(&w.chem, &p));
    let alike = w.cfg.phys.alike;
    let f = &mut w.life.cells[to].fauna;
    let (Some((y, founds)), evicted) = room(alike, f, (&b.genes, b.root), &[]) else { return Err(b.n) };
    let lost = if evicted.n > 0.0 || evicted.mol != [0.0; NF] { std::mem::take(&mut f.e[y]) } else { 0.0 };
    let g = if b.young { FS + y } else { y };
    f.n[g] = whole(f.n[g] + b.n, r);
    (0..NF).for_each(|q| f.mol[g][q] += b.mol[q]);
    f.e[y] += b.heat;
    let (kg, living) = (b.mol[super::BODY] * mm[super::BODY] / (1.0 - crate::life::WET_TISSUE), f.living(&mm, y));
    take_slot(f, y, (&b.genes, b.root), founds, (kg, living));
    if evicted.n > 0.0 {
        w.counts.takers_died[SPENT as usize] += evicted.n;
    }
    if evicted.mol != [0.0; NF] {
        contract::died_at(w, to, (0..NF).map(|q| (sub[q], evicted.mol[q])), lost);
    }
    Ok(y)
}
