//! The month of each slot of a cell's takers after the bite (laws.md 3b): its groups digest, die, grow, bear and send
//! members away, each slot in a stream of draws of its own, and the cell's month is closed.

use super::body::Body;
use super::deliver::send;
use super::grow::{grow, Grown, Surplus};
use super::gut::{digest, Gut};
use super::lodge::{lodge, merge_alike, Packet};
use super::month::{settle, Bite, Work};
use super::{sub, Fauna, Rates, FS, GROUPS, KEEP, NF, STORE};
use crate::contract::Moves;
use crate::life::{book, Books, Chunk, Parts, NO_ROOT, SPENT};
use crate::rng::{Rng, Stream};
use crate::world::Counters;
use crate::World;

/// The cell and what the slots of its takers live by in the month.
#[derive(Clone, Copy)]
pub(super) struct Month<'a> {
    pub(super) i: usize,
    pub(super) mm: &'a [f64; NF],
    pub(super) rates: Rates,
    pub(super) bodies: &'a [Body; GROUPS],
    pub(super) work: &'a Work,
    pub(super) bite: &'a Bite,
    pub(super) afoot: &'a [f64; GROUPS],
}

/// What the slots of a cell share as they live: the liquid left for their guts, mol, and the cell's books.
pub(super) struct Ground<'a> {
    pub(super) liquid: f64,
    pub(super) b: &'a mut Books<0>,
}

/// The month of slot `x`, in one stream of draws of its own drawn in a fixed order: deaths of its adults, of its young,
/// its maturing, its young that leave, its births, the cells its members walk to, the mutation of its newborns. Returns
/// what it grew and the stream, for the lodging of its newborns.
pub(super) fn live_slot(
    w: &World,
    (p, gut): (&Parts, &Gut),
    (f, counts, meals): (&mut Fauna, &mut Counters, &mut [super::Meal; GROUPS]),
    x: usize,
    month: &Month,
    ground: &mut Ground,
) -> (Grown, Rng) {
    let (chem, dt, year) = (&w.chem, w.cfg.calendar().month as f64, w.cfg.months_per_year as f32);
    let Month { i, mm, rates, bodies, work, bite, afoot } = *month;
    meals[x].root = f.root[x];
    let mut r = Rng::taker(w.seed, w.month(), Stream::Month, (i * FS + x) as u64);
    let mut surplus = Surplus { gained: [0.0; 2], matter: 0.0, holding: work.holding[x] };
    let mut kept = [None, None];
    for (c, g) in [x, FS + x].into_iter().enumerate().filter(|&(_, g)| bodies[g].n > 0.0) {
        let body = &bodies[g];
        let row = &mut meals[g];
        row.members = body.n;
        row.work = work.plan.work[g];
        row.feeding = if body.busy > 0.0 { work.eating[g] / body.busy } else { 0.0 };
        row.reserve = f.groups[g].mol[STORE] * gut.fuel();
        row.due = body.heat(afoot[g], work.plan.work[g]) * body.n * dt + work.plan.way[g];
        let part = std::array::from_fn(|q| bite.took[g][p.sub[q]]);
        let eaten = (part, &bite.walled[g], body.gut * body.n * dt, &mut ground.liquid);
        let result = digest(chem, (p, gut), &mut f.groups[g], eaten, row.due, ground.b);
        row.digested = result.balance + row.due;
        row.shut = result.shut;
        kept[c] = Some(result);
    }
    // Both groups digest before either loses members.
    let mut balance = 0.0;
    for (c, result) in kept.into_iter().enumerate() {
        let Some(result) = result else { continue };
        let g = x + c * FS;
        let kind = f.kind(x, rates);
        let died = settle(w, p, &kind, (&mut f.groups[g], &bodies[g]), (result.unpaid, work.plan.lack[g]), (&mut r, ground.b));
        meals[g].unpaid = result.unpaid * meals[g].due;
        meals[g].deaths.iter_mut().zip(died).for_each(|(a, d)| *a += d);
        counts.takers_died.iter_mut().zip(died).for_each(|(a, d)| *a += d);
        (surplus.gained[c], surplus.matter, balance) = (result.gained, surplus.matter + result.matter, balance + result.balance);
    }
    let pair = (&bodies[x], &bodies[FS + x]);
    let grown = grow(w, (p, gut), (f, x, i, rates, pair), &surplus, (&mut r, ground.b, &mut ground.liquid));
    (meals[x].births, meals[x].matured) = (grown.newborns.n, grown.matured);
    counts.takers_moved[0] += send(f, x, &work.hops[x], &grown, &mut r);
    f.tidy(x, |q, m| ground.b.dead[sub(p)[q]] += m);
    [x, FS + x].into_iter().for_each(|g| f.groups[g].rounded(&mut counts.rounded[0]));
    if f.root[x] != NO_ROOT {
        f.net[x] += ((balance / f.living(mm, x).max(1e-300)) as f32 - f.net[x]) / year;
    }
    (grown, r)
}

/// The cell's month is closed: the groups' rows are kept, the newborns (`packets`) lodge, the liquid fetched from far
/// cells is theirs (`deliver`), and the slots' heat of the `e` J the cell holds comes to their members' temperature.
pub(super) fn close(
    w: &World,
    d: &mut Chunk,
    (p, mm): (&Parts, &[f64; NF]),
    (i, t): (usize, f64),
    (meals, packets, e): ([super::Meal; GROUPS], Vec<(Packet, Rng)>, f64),
    (work, b): (&Work, &mut Books<0>),
) {
    let (f, moves, counts) = d.fauna_with(i);
    counts.taker_meals.extend(
        meals
            .into_iter()
            .filter(|row| row.members > 0.0 || row.deaths[crate::life::TAKEN as usize] > 0.0 || row.births + row.matured > 0.0),
    );
    lodge_newborns(w, (p, mm), f, packets, (b, &mut counts.takers_died[SPENT as usize]));
    let drink = &work.plan.drink;
    f.out.drink.extend((0..GROUPS).filter(|&g| drink[g].0 != i && drink[g].1 > 0.0).map(|g| (drink[g].0 as u32, drink[g].1)));
    ends_heat(w, p, f, moves, (i, t), (e, b));
}

/// Each slot's heat, and the young that leave, end at their members' temperature; what the burning released beyond it goes
/// to the ground (`life::book`): cell `i` of ground temperature `t` holds `e` J in all, the books are `b`.
fn ends_heat(w: &World, p: &Parts, f: &mut Fauna, moves: &mut Moves, (i, t): (usize, f64), (e, b): (f64, &Books<0>)) {
    let chem = &w.chem;
    let target: [f64; FS] = std::array::from_fn(|x| f.cap(chem, &sub(p), x) * (f.genes[x][KEEP] as f64).max(t));
    let leaving: Vec<f64> = f.out.lots.iter().map(|y| y.cap(chem, &sub(p)) * y.tb(t)).collect();
    let all: f64 = target.iter().sum::<f64>() + leaving.iter().sum::<f64>();
    let left = book(w, moves, (i, t), (e, 0.0), all, b);
    let share = if all > 0.0 { left / all } else { 0.0 };
    f.e = target.map(|x| x * share);
    f.out.lots.iter_mut().zip(leaving).for_each(|(y, h)| y.heat = h * share);
}

/// The newborns lodge in the order of their slots (`packets`: each with the stream of draws of its slot), then slots alike
/// in every gene join.
fn lodge_newborns(
    w: &World,
    (p, mm): (&Parts, &[f64; NF]),
    f: &mut Fauna,
    packets: Vec<(Packet, Rng)>,
    (b, died): (&mut Books<0>, &mut f64),
) {
    let waiting: Vec<usize> = packets.iter().map(|q| q.0.x).collect();
    for (k, (packet, mut r)) in packets.into_iter().enumerate() {
        lodge(w, (f, &packet), (&sub(p), mm), (&mut r, b, died), &waiting[k + 1..]);
    }
    merge_alike(w, f, mm);
}
