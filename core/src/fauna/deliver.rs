//! The members that leave (laws.md 3b): of a slot's young that mature in a month a share leaves its range for good
//! (`disperse`), the members that walk to other cells (`hop`), and the liquid its members
//! fetched from a far cell, which is that cell's. All wait in the outbox of their cell (`Outbox`) and land after every
//! chunk ran (`deliver`), cell by cell in the order of the cells and of what each sent, as the cover's seeds land.

use super::grow::{whole, Grown};
use super::hop::Hops;
use super::lodge::{room, take_slot};
use super::{mm, sub, Fauna, FS, NF, NG, N_WHOLE};
use crate::contract;
use crate::life::{moved_to, Parts, SPENT};
use crate::math::dec;
use crate::rng::{Rng, Stream};
use crate::{Physics, World};

/// The lots the departing young of a slot go in where they are `N_WHOLE` or more, each landing where its own jump
/// takes it. It sets the noise of where they land, not the mean (as the seeds' lots).
const LOTS: usize = 8;
/// A lot of walkers of a group over `N_WHOLE` is no fewer members than this: a lot of less stays (a rule of the model).
const LOT_LEAST: f64 = 1.0;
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
        chem.heat_cap(sub, &self.mol)
    }
    /// The temperature its body keeps on ground at `t` K.
    pub(super) fn tb(&self, t: f64) -> f64 {
        (self.genes[super::KEEP] as f64).max(t)
    }
}

/// A lot that landed alive in a month (`deliver`): the members that left slot `from_slot` of cell `from` and joined slot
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

/// What a cell's takers sent in their last month, landed after every chunk ran (`deliver`): the lots that left, and per
/// far cell the key liquid they fetched from it, mol.
#[derive(Clone, Debug, Default)]
pub(crate) struct Outbox {
    pub(super) lots: Vec<Lot>,
    pub(super) drink: Vec<(u32, f64)>,
}

/// The young of slot `x` of `f` in cell `i` that mature this month, `n` members holding `moved` mol of each part, just
/// joined to its adults: those that leave (`leave_lots`), each lot from a point of its own (`leave_to`), leave the
/// adults for the outbox; the rest stay. All draws are from `r`.
pub(super) fn disperse(w: &World, (f, x, i): (&mut Fauna, usize, usize), (n, moved): (f64, &[f64; NF]), r: &mut Rng) {
    if n <= 0.0 {
        return;
    }
    let (lots, each, chance) = leave_lots(w.cfg.phys.leave_share, n);
    let share = each / n;
    for _ in 0..lots {
        if r.f64() >= chance {
            continue;
        }
        let Some(j) = leave_to(w, i, f.genes[x][super::ROAM], r).filter(|&j| j != i) else { continue };
        let mol: [f64; NF] = std::array::from_fn(|q| moved[q] * share);
        f.n[x] -= each;
        (0..NF).for_each(|q| f.mol[x][q] -= mol[q]);
        f.out.lots.push(Lot { to: j as u32, slot: x as u32, root: f.root[x], genes: f.genes[x], young: false, n: each, mol, heat: 0.0 });
    }
}

/// The lots that `n` maturing young leave in, where each leaves with the chance `leave_share`: the lots, the members
/// of each and the chance it goes. Under `N_WHOLE` each young draws for itself; else the share `leave_share` of them goes
/// for sure, in `LOTS` lots.
pub fn leave_lots(leave_share: f64, n: f64) -> (usize, f64, f64) {
    if n < N_WHOLE {
        let lots = n.ceil();
        (lots as usize, n / lots, leave_share)
    } else {
        (LOTS, n * leave_share / LOTS as f64, 1.0)
    }
}

/// The offset a young of a kind whose `ROAM` gene is `roam` jumps as it leaves, m east and south: an even direction,
/// a distance drawn from an exponential whose median is `leave_widths` times the width of its range, √π 10^`roam` m
/// (the side of a square as large as the disc of its month's wandering).
pub fn leave_jump(ph: &Physics, roam: f32, r: &mut Rng) -> [f64; 2] {
    let median = ph.leave_widths * std::f64::consts::PI.sqrt() * dec(roam);
    let far = -(1.0 - r.f64()).ln() * median / std::f64::consts::LN_2;
    let (sin, cos) = (r.f64() * std::f64::consts::TAU).sin_cos();
    [far * cos, far * sin]
}

/// The cell that a departing young from a point drawn evenly over cell `i` comes to (`leave_jump`; maybe `i` itself);
/// none where that point is off the map or on no land, so it stays.
pub fn leave_to(w: &World, i: usize, roam: f32, r: &mut Rng) -> Option<usize> {
    let from = [r.f64(), r.f64()];
    moved_to(w, i, from, leave_jump(&w.cfg.phys, roam, r)).filter(|&j| contract::land(w, j) > 0.0)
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
        let (born, born_body, stored) = if young { (grown.born, grown.born_body, grown.stored) } else { (0.0, 0.0, 0.0) };
        let n = f.n[g] - born;
        if n <= 0.0 || hops.to.is_empty() {
            continue;
        }
        let ready = |q: usize, mol: f64| match q {
            super::BODY if young => mol - born_body,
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

/// What a lot did on arriving (`arrive`), for the books the world keeps in the order of the lots (`deliver`).
enum Event {
    /// Members that died for want of room: counted (`Counters::takers_died`)
    Died(f64),
    /// What died in cell `.0`: its amounts of each part (mol) and its heat, J, go to the ground as remains (`contract::died_at`)
    Buried(usize, [f64; NF], f64),
    /// The lot landed alive (`Counters::taker_flows`)
    Landed(TakerFlow),
}

/// A lot on its way to its cell, `seq`th of the month's lots in the order of the cells that sent them and of what each sent;
/// it was the `k`th lot of cell `from`.
struct Arrival {
    seq: usize,
    from: u32,
    k: u32,
    lot: Lot,
}

/// The work of one chunk of cells in `land_by_chunk`: its first cell, its cells, the lots that go to them, and what each
/// did (by the lot's number).
struct Landing<'a> {
    first: usize,
    cells: &'a mut [crate::life::Cell],
    lots: Vec<Arrival>,
    done: Vec<(usize, Vec<Event>)>,
}

/// After every chunk ran: what each cell's takers sent (`Outbox`) lands. The lots are numbered in the order of the cells
/// that sent them and of what each sent; those that go to the cells of one chunk land on that chunk's takers, the chunks
/// side by side on the pool (`par::each_init`), each lot after the lots before it that go to the chunk. A lot that
/// reaches land joins the slot `room` gives it there (a slot in deficit it takes dies as remains), in its group, with its
/// heat, its count whole under `N_WHOLE` by a keyed draw; a lot that reaches no land, or finds no room, dies there, its
/// matter and heat to its ground (`contract::died_at`). What the world books of them (the counts, the flows, the remains)
/// is done after, in the order of the lots, so no sum depends on the chunks or the threads. The potential energy of what
/// moved is booked (`contract::travelled`). Then the liquid fetched is taken from the far cells (`contract::fetched`). The
/// lots that landed are counted for the tape (`Counters::taker_flows`), those of this month only.
pub fn deliver(w: &mut World) {
    w.counts.taker_flows.clear();
    let Some(p) = Parts::of(&w.chem) else { return };
    let (sub, mm) = (sub(&p), mm(&w.chem, &p));
    let n = w.life.cells.len();
    let (mut sent, mut asks, mut arrivals) = (vec![[0.0; 2]; n], Vec::new(), Vec::new());
    for from in 0..n {
        let out = std::mem::take(&mut w.life.cells[from].fauna.out);
        asks.extend(out.drink.iter().map(|&(j, mol)| (j as usize, from, mol)));
        for (k, lot) in out.lots.into_iter().enumerate() {
            let kg: f64 = (0..NF).map(|q| lot.mol[q] * mm[q]).sum();
            (sent[from][0], sent[lot.to as usize][1]) = (sent[from][0] + kg, sent[lot.to as usize][1] + kg);
            arrivals.push(Arrival { seq: arrivals.len(), from: from as u32, k: k as u32, lot });
        }
    }
    let events = land_by_chunk(w, &mm, arrivals);
    for event in events {
        match event {
            Event::Died(dead) => w.counts.takers_died[SPENT as usize] += dead,
            Event::Buried(to, mol, heat) => contract::died_at(w, to, (0..NF).map(|q| (sub[q], mol[q])), heat),
            Event::Landed(flow) => w.counts.taker_flows.push(flow),
        }
    }
    contract::travelled(w, sent.into_iter().enumerate().filter(|x| x.1 != [0.0; 2]));
    contract::fetched(w, &asks);
}

/// The lots `arrivals` land on the takers of the chunks of cells they go to, each chunk on its own task with its cells
/// taken out of the world (as `life::run` does); what each did, as events, in the order of the lots.
fn land_by_chunk(w: &mut World, mm: &[f64; NF], arrivals: Vec<Arrival>) -> Vec<Event> {
    if arrivals.is_empty() {
        return Vec::new();
    }
    let bounds = crate::life::bounds(w);
    let mut cells = std::mem::take(&mut w.life.cells);
    let mut tasks: Vec<Landing> = Vec::with_capacity(bounds.len() - 1);
    let mut rest = &mut cells[..];
    for k in 0..bounds.len() - 1 {
        let (mine, after) = rest.split_at_mut(bounds[k + 1] - bounds[k]);
        tasks.push(Landing { first: bounds[k], cells: mine, lots: Vec::new(), done: Vec::new() });
        rest = after;
    }
    let load = arrivals.len();
    for a in arrivals {
        let chunk = bounds.partition_point(|&first| first <= a.lot.to as usize) - 1;
        tasks[chunk].lots.push(a);
    }
    let world = &*w;
    crate::par::each_init(
        &mut tasks,
        load,
        || (),
        |_, Landing { first, cells, lots, done }| {
            for a in std::mem::take(lots) {
                let to = a.lot.to as usize;
                let mut r = Rng::taker(world.seed, world.month(), Stream::Landing, (a.from as u64) << SENT_BITS | a.k as u64);
                let mut events = Vec::new();
                let landed = if contract::land(world, to) > 0.0 {
                    arrive(world.cfg.phys.alike, mm, &mut cells[to - *first].fauna, (to, &a.lot), &mut r, &mut events)
                } else {
                    Err(a.lot.n)
                };
                match landed {
                    Ok(Some(slot)) => events.push(Event::Landed(TakerFlow {
                        from: a.from,
                        from_slot: a.lot.slot,
                        to: a.lot.to,
                        to_slot: slot as u32,
                        members: a.lot.n,
                    })),
                    Ok(None) => {}
                    Err(dead) => events.extend([Event::Died(dead), Event::Buried(to, a.lot.mol, a.lot.heat)]),
                }
                done.push((a.seq, events));
            }
        },
    );
    let mut all: Vec<(usize, Vec<Event>)> = tasks.into_iter().flat_map(|t| t.done).collect();
    w.life.cells = cells;
    all.sort_by_key(|x| x.0);
    all.into_iter().flat_map(|x| x.1).collect()
}

/// Lot `b` arrives in cell `to` (its takers `f`): it joins its group of the slot `room` gives, a slot in deficit it
/// takes dying as remains (`Event::Buried`, its heat with it). Returns the slot it joined, or the members that die for
/// want of room. A draw that leaves the slot empty buries its matter and heat and returns no landing.
fn arrive(
    alike: f32,
    mm: &[f64; NF],
    f: &mut Fauna,
    (to, b): (usize, &Lot),
    r: &mut Rng,
    events: &mut Vec<Event>,
) -> Result<Option<usize>, f64> {
    let (Some((y, founds)), evicted) = room(alike, f, (&b.genes, b.root), &[]) else { return Err(b.n) };
    let lost = if evicted.n > 0.0 || evicted.mol != [0.0; NF] { std::mem::take(&mut f.e[y]) } else { 0.0 };
    let g = if b.young { FS + y } else { y };
    f.n[g] = whole(f.n[g] + b.n, r);
    (0..NF).for_each(|q| f.mol[g][q] += b.mol[q]);
    f.e[y] += b.heat;
    let (kg, living) = (crate::life::living_kg(b.mol[super::BODY], mm[super::BODY]), f.living(mm, y));
    take_slot(f, y, (&b.genes, b.root), founds, (kg, living));
    if evicted.n > 0.0 {
        events.push(Event::Died(evicted.n));
    }
    if evicted.mol != [0.0; NF] {
        events.push(Event::Buried(to, evicted.mol, lost));
    }
    if f.members(y) <= 0.0 {
        let mut remains = [0.0; NF];
        f.tidy(y, |q, mol| remains[q] += mol);
        let heat = std::mem::take(&mut f.e[y]);
        events.push(Event::Buried(to, remains, heat));
        Ok(None)
    } else {
        Ok(Some(y))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fractional_arrivals_keep_their_mean_and_books() {
        const DRAWS: u64 = 40_000;
        let mut members = 0.0;
        let mut empty = 0;
        for seed in 0..DRAWS {
            let mut f = Fauna::default();
            let lot = Lot { to: 0, slot: 0, root: 0, genes: [0.0; NG], young: false, n: 0.25, mol: [2.0, 3.0], heat: 7.0 };
            let mut rng = Rng::taker(seed, 1, Stream::Landing, 0);
            let mut events = Vec::new();
            let landed = arrive(1.0, &[1.0; NF], &mut f, (0, &lot), &mut rng, &mut events).unwrap();
            members += f.n[0];
            let (mut buried, mut heat) = ([0.0; NF], 0.0);
            for event in events {
                match event {
                    Event::Buried(_, mol, e) => {
                        for q in 0..NF {
                            buried[q] += mol[q];
                        }
                        heat += e;
                    }
                    _ => panic!("unexpected event"),
                }
            }
            for q in 0..NF {
                assert_eq!(f.mol[0][q] + buried[q], lot.mol[q]);
            }
            assert_eq!(f.e[0] + heat, lot.heat);
            if landed.is_none() {
                empty += 1;
                assert_eq!(f.members(0), 0.0);
                assert_eq!(f.mol[0], [0.0; NF]);
                assert_eq!(f.e[0], 0.0);
            } else {
                assert_eq!(f.members(0), 1.0);
            }
        }
        assert!(empty > 0 && empty < DRAWS);
        assert!((members / DRAWS as f64 - 0.25).abs() < 0.01);
    }
}
