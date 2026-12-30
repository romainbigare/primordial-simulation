//! A month of the takers of each cell of a chunk (laws.md 3b): the slots find what they reach of the cover (`take`),
//! cut their work to the liquid they have (`thirst`) and choose where they walk (`hop`), take one bite of each layer for
//! all, shed the heat their coat cannot pass as vapour, digest what they took and pay their upkeep and their walks
//! (`gut`), and lose the members they could not keep: unpaid, worn out, frozen, and those whose heat stays unshed even at
//! rest (life's causes `SPENT`, `AGE`, `PHASE`, `LACK`); then each slot grows and bears young (`grow`) and sends its
//! walkers and its young on their way (`deliver`). Their remains go to the ground; everything they take and give is booked through the contract and the books
//! of the cell's life (`life::book`), with its heat.

use super::body::{body, Body};
use super::deliver::send;
use super::grow::{grow, Surplus};
use super::gut::{digest, Gut};
use super::hop::{self, Hops};
use super::kill;
use super::lodge::{lodge, merge_alike, Packet};
use super::members::whole;
use super::range::held_by;
use super::satiety;
use super::show;
use super::thirst::{self, Thirst};
use super::{mm, sub, take, way, Fauna, Kind, Members, Rates, FS, GROUPS, KEEP, NF, REPAIR, STORE};
use crate::contract::{self, Moves};
use crate::life::{book, Books, Cell, Chunk, Parts, AGE, LACK, MATTER, NO_ROOT, NP, PHASE, SPENT, WET_TISSUE};
use crate::math::one_minus_exp;
use crate::rng::{Rng, Stream};
use crate::World;
use crate::{mols::Mols, units::DAY};

/// The month of the takers of every cell of chunk `d` that holds any, in the order of its cells.
pub fn step(w: &World, d: &mut Chunk) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    let mut scratch = hop::WalkScratch::default();
    for i in d.cells() {
        if d.at(i).fauna.any() {
            cell(w, d, (&p, &gut), i, &mut scratch);
        }
    }
}

/// The month of the takers of cell `i` of chunk `d`: what they take at the work their liquid allows (`liquids`) and the
/// walks they pay for (`hop::walks`, with the walks to liquid in `Liquids::way`), one bite of each layer for all, their
/// vapour, then each slot's groups' digestion and deaths (`settle`), its growth and births (`grow`), the members it
/// sends away (`send`), and the books.
fn cell(w: &World, d: &mut Chunk, (p, gut): (&Parts, &Gut), i: usize, scratch: &mut hop::WalkScratch) {
    let (chem, dt, t) = (&w.chem, w.cfg.calendar().month as f64, contract::place(w, i).t);
    let (area, lv, days) = (contract::land(w, i), chem.subs[p.liquid].lv, dt / DAY);
    let (mm, rates) = (mm(chem, p), Rates::animals(&w.cfg.phys));
    contract::open(w, d, i);
    // What lies on its ground, kg a m², and each member's share of the cell's: each sits in its own heap.
    let (remains, members) = (contract::remains(w, d, i), d.at(i).fauna.groups.iter().map(|m| m.n).sum::<f64>());
    let share = remains * area / members.max(1.0);
    let mut bodies = bodies_of(w, p, (&d.at(i).fauna, rates), &mm, t, (gut.per_wall(), remains, share));
    // A cell with no land offers no ground to search: its takers find nothing there and starve by the law of upkeep.
    let layers = if area > 0.0 { take::layers(w, i, d.at(i), take::hunts(&d.at(i).fauna)) } else { Vec::new() };
    let reach = take::reachable(w, i, gut, &layers, &bodies);
    let most = {
        let f = &d.at(i).fauna;
        std::array::from_fn(|g| satiety::most(w, (p, gut), &kind_of(f, rates, g % FS), (&f.groups[g], &bodies[g], g >= FS)))
    };
    let found = contract::liquid(w, d, i);
    let eaters = take::eaters(&bodies, (&reach.share, &reach.kill), &most);
    let forage = reach.forage();
    let mut table = take::Table::new(eaters, &forage, area);
    let at_full = table.solve(days, &[1.0; GROUPS]);
    let mut plan = liquids(w, p, (i, &bodies), &layers, &found, &at_full);
    let (holding, hops) = hops_of(w, (i, d.at(i)), &bodies, (&mm, rates), scratch);
    // Their hops about the cells are paid as the walk to the liquid is: the work of every member over the distance it walks.
    let mut hopped: [f64; GROUPS] = std::array::from_fn(|g| bodies[g].n * hops[g % FS][g / FS].walked);
    (0..GROUPS).for_each(|g| plan.way[g] += hopped[g] * bodies[g].per_m);
    // Where no slot's work is cut the take is the one `liquids` found at full work (the same bodies, layers and days).
    let (taken, searching, eating) = if plan.work == [1.0; GROUPS] { at_full } else { table.solve(days, &plan.work) };
    let afoot: [f64; GROUPS] = std::array::from_fn(|g| bodies[g].walking * searching[g] / DAY);
    show::days(w, p, d, i, &bodies, (&plan.work, &plan.drink, &plan.drunk), &eating);
    let (mut took, mut walled, mut heat) = take::bite(w, d, (i, p), &layers, &taken);
    let mut meals = super::meal::options(w, i, &bodies, &reach, &taken, &took);
    // The prey they killed: its members leave, and what is left of their month is that of the members that live.
    let alive = {
        let (f, _, counts) = d.fauna_with(i);
        kill::kills(w, i, f, (&layers, &taken), (&mut took, &mut walled, &mut heat), counts, &mut meals)
    };
    for g in 0..GROUPS {
        bodies[g].n *= alive[g];
        plan.way[g] *= alive[g];
        plan.drink[g].1 *= alive[g];
        hopped[g] *= alive[g];
    }
    heat_of_feeding(w, (p, gut), &mut bodies, (&took, &walled));
    // The vapour they shed leaves the cell's liquid (the open liquid, what ran over it, what they ate and fetched join it
    // there), then the soft solid; the liquid their guts split walls with leaves it too.
    let shed: f64 = (0..GROUPS).map(|g| bodies[g].vapour(afoot[g], plan.work[g], lv) * bodies[g].n * dt * (1.0 - plan.lack[g])).sum();
    let ground = found.open + found.pores;
    let drunk = shed.min(ground);
    let paid = contract::vapour(w, d, i, [drunk, (shed - drunk).min(found.soft)]);
    let mut b: Books<0> = Books::new(contract::air(w, d, i), []);
    // What a group killed to the last member took after its kill (the prey it killed in the order of the kills) lies on the ground.
    for g in (0..GROUPS).filter(|&g| bodies[g].n <= 0.0) {
        took[g].iter().enumerate().for_each(|(k, m)| b.dead[k] += m);
    }
    let (f, moves, counts) = d.fauna_with(i);
    counts.takers_moved[1] += (0..GROUPS).map(|g| hopped[g] * bodies[g].m).sum::<f64>();
    let e = f.heat() + heat.iter().sum::<f64>() - paid;
    let mut liquid = ground - drunk;
    let (filled, year): (Vec<usize>, f32) = (f.held().collect(), w.cfg.months_per_year as f32);
    let mut packets = Vec::new();
    for x in filled {
        meals[x].root = f.root[x];
        // One stream of draws per slot and month, drawn in a fixed order: deaths of its adults, of its young, its
        // maturing, its young that leave, its births, the cells its members walk to, the mutation of its newborns.
        let mut r = Rng::taker(w.seed, w.month(), Stream::Month, (i * FS + x) as u64);
        let mut surplus = Surplus { gained: [0.0; 2], matter: 0.0, holding: holding[x] };
        let mut kept = [None, None];
        for (c, g) in [x, FS + x].into_iter().enumerate().filter(|&(_, g)| bodies[g].n > 0.0) {
            let body = &bodies[g];
            let row = &mut meals[g];
            row.members = body.n;
            row.work = plan.work[g];
            row.feeding = if body.busy > 0.0 { eating[g] / body.busy } else { 0.0 };
            row.reserve = f.groups[g].mol[STORE] * gut.fuel();
            row.due = body.heat(afoot[g], plan.work[g]) * body.n * dt + plan.way[g];
            let part = std::array::from_fn(|q| took[g][p.sub[q]]);
            let result = digest(chem, (p, gut), &mut f.groups[g], (part, &walled[g], body.gut * body.n * dt, &mut liquid), row.due, &mut b);
            row.digested = result.balance + row.due;
            row.shut = result.shut;
            kept[c] = Some(result);
        }
        // Both groups digest before either loses members.
        let mut balance = 0.0;
        for (c, result) in kept.into_iter().enumerate() {
            let Some(result) = result else { continue };
            let g = x + c * FS;
            let died = settle(w, p, &kind_of(f, rates, x), (&mut f.groups[g], &bodies[g]), (result.unpaid, plan.lack[g]), (&mut r, &mut b));
            meals[g].unpaid = result.unpaid * meals[g].due;
            meals[g].deaths.iter_mut().zip(died).for_each(|(a, d)| *a += d);
            counts.takers_died.iter_mut().zip(died).for_each(|(a, d)| *a += d);
            (surplus.gained[c], surplus.matter, balance) = (result.gained, surplus.matter + result.matter, balance + result.balance);
        }
        let grown = grow(w, (p, gut), (f, x, i, rates, (&bodies[x], &bodies[FS + x])), &surplus, (&mut r, &mut b, &mut liquid));
        (meals[x].births, meals[x].matured) = (grown.newborns.n, grown.matured);
        counts.takers_moved[0] += send(f, x, &hops[x], &grown, &mut r);
        f.tidy(x, |q, m| b.dead[sub(p)[q]] += m);
        [x, FS + x].into_iter().for_each(|g| f.groups[g].rounded(&mut counts.rounded[0]));
        if f.root[x] != NO_ROOT {
            f.net[x] += ((balance / f.living(&mm, x).max(1e-300)) as f32 - f.net[x]) / year;
        }
        if grown.newborns.n > 0.0 {
            packets.push((Packet { x, newborns: grown.newborns }, r));
        }
    }
    counts.taker_meals.extend(
        meals
            .into_iter()
            .filter(|row| row.members > 0.0 || row.deaths[crate::life::TAKEN as usize] > 0.0 || row.births + row.matured > 0.0),
    );
    lodge_newborns(w, (p, &mm), f, packets, (&mut b, &mut counts.takers_died[SPENT as usize]));
    // The liquid fetched from far cells is theirs (`deliver`).
    f.out
        .drink
        .extend((0..GROUPS).filter(|&g| plan.drink[g].0 != i && plan.drink[g].1 > 0.0).map(|g| (plan.drink[g].0 as u32, plan.drink[g].1)));
    ends_heat(w, p, f, moves, (i, t), (e, &b));
}

/// The kind of slot `x` of `f`, of the rates of the takers of the cells.
fn kind_of(f: &Fauna, rates: Rates, x: usize) -> Kind {
    Kind { genes: f.genes[x], root: f.root[x], rates }
}

/// The body of a member of each group of `f` on ground at `t` K (`body`), of its slot's kind (`kind_of`).
fn bodies_of(w: &World, p: &Parts, (f, rates): (&Fauna, Rates), mm: &[f64; NF], t: f64, ground: (f64, f64, f64)) -> [Body; GROUPS] {
    std::array::from_fn(|g| body(w, p, &kind_of(f, rates, g % FS), (&f.groups[g], mm), t, ground))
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

/// What each group digests heats its members (`Body::feed`), of what it `took` (mol of each substance) and the share of
/// it `walled` inside cells with walls.
fn heat_of_feeding(
    w: &World,
    (p, gut): (&Parts, &Gut),
    bodies: &mut [Body; GROUPS],
    (took, walled): (&[Mols; GROUPS], &[[f64; NP]; GROUPS]),
) {
    for (g, b) in bodies.iter_mut().enumerate().filter(|(_, b)| b.n > 0.0) {
        let part: [f64; NP] = std::array::from_fn(|q| took[g][p.sub[q]]);
        b.feed(w, (p, gut), (&part, &walled[g]));
    }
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

/// The walks of the slots of cell `i` (its life `cell`): the share of each slot's adults that hold a range (`range`; the
/// rest, floaters, bear none and walk away first), and per slot the walks of its adults and of its young (`hop::walks`).
fn hops_of(
    w: &World,
    (i, cell): (usize, &Cell),
    bodies: &[Body; GROUPS],
    (mm, rates): (&[f64; NF], Rates),
    scratch: &mut hop::WalkScratch,
) -> ([f64; FS], [[Hops; 2]; FS]) {
    let (f, area) = (&cell.fauna, contract::land(w, i));
    let holding: [f64; FS] =
        std::array::from_fn(|x| if f.root[x] == NO_ROOT { 1.0 } else { held_by(f, x, w.life.sense.occupied(i, f.root[x])) });
    let hops = std::array::from_fn(|x| {
        let body = if bodies[x].n > 0.0 { &bodies[x] } else { &bodies[FS + x] };
        if f.root[x] == NO_ROOT || body.n <= 0.0 || area <= 0.0 {
            return [Hops::default(), Hops::default()];
        }
        let at = (
            (&f.genes[x], f.root[x]),
            (body, f.living(mm, x) / area, satiety::fullness(rates.store_most, mm, &[f.groups[x], f.groups[FS + x]])),
        );
        let ranged = hop::walks(w, i, at.0, at.1, false, scratch);
        let adults = if holding[x] < 1.0 {
            ranged.with_floaters(&hop::walks(w, i, at.0, at.1, true, scratch), 1.0 - holding[x])
        } else {
            ranged.clone()
        };
        [adults, ranged]
    });
    (holding, hops)
}

/// What the slots of cell `i` do for liquid in the month: the share of their work each keeps, the share of its members
/// that die of thirst, the work of their ways, J (to the liquid, and about the cells, `hop`), the cell each fetched
/// liquid from and the mol, and the mol each drank (what `show` makes its drinks a day of).
struct Liquids {
    work: [f64; GROUPS],
    lack: [f64; GROUPS],
    way: [f64; GROUPS],
    drink: [(usize, f64); GROUPS],
    drunk: [f64; GROUPS],
}

/// The plan of the slots `bodies` of cell `i` for liquid: what they would take of `layers` at full work and the
/// liquid of it (`WET_TISSUE` of the living mass of the body matter), their need at that work (`Thirst`), their shares of
/// the open liquid `found`, what they fetch by the way to the nearest open liquid of the rest (`way::fetch`), the work
/// each keeps (`thirst::work`), and what they drink: their need beyond the liquid of what
/// they eat, no more than their share and what they fetch, which is all of it where their work is cut.
fn liquids(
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
    let mut given = thirst::shares(&thirsts, found.open + found.running + found.soft);
    let (mut work_of_way, mut drink, mut drunk) = ([0.0; GROUPS], [(i, 0.0); GROUPS], [0.0; GROUPS]);
    for x in (0..GROUPS).filter(|&x| bodies[x].n > 0.0) {
        let (b, short) = (&bodies[x], (thirsts[x].asks() - given[x] - thirsts[x].eaten).max(0.0));
        let (way, from) = contract::to_liquid(w, i, short);
        let got = way::fetch((b.n, b.m, b.speed, b.per_m), (short, liquid_mm, days), way, w.cfg.phys.dry_most);
        (given[x], work_of_way[x], drink[x]) = (given[x] + got.mol, got.work, (from, got.mol));
        drunk[x] = given[x].min((thirsts[x].asks() - thirsts[x].eaten).max(0.0));
    }
    let (work, lack) = thirst::work(bodies, &thirsts, &afoot, &given, (dt, lv));
    Liquids { work, lack, way: work_of_way, drink, drunk }
}

/// The members lost to unpaid upkeep, wear, frost and thirst of `members`, of kind `kind`, each as `b`, drawn from `r`.
pub(crate) fn settle(
    w: &World,
    p: &Parts,
    kind: &Kind,
    (members, b): (&mut Members, &Body),
    (unpaid, lack): (f64, f64),
    (r, books): (&mut Rng, &mut Books<0>),
) -> [f64; crate::life::DEATHS] {
    let (chem, ph, dt) = (&w.chem, &w.cfg.phys, w.cfg.calendar().month as f64);
    let sub = sub(p);
    let frozen = ph.frozen((chem.subs[p.liquid].melt, ph.harden), b.tb, b.pace.min(1.0));
    let worn = one_minus_exp(b.wear(ph, kind.genes[REPAIR], dt));
    let causes = [(unpaid, SPENT), (worn, AGE), (frozen, PHASE), (lack, LACK)];
    let dead = die(members, (&sub, kind.rates.whole), causes.map(|c| c.0), r, books);
    // The dead shared by the causes as they combine, each on what the one before left.
    let (mut left, mut by) = (1.0, [0.0; crate::life::DEATHS]);
    let all = 1.0 - causes.iter().map(|c| 1.0 - c.0.clamp(0.0, 1.0)).product::<f64>();
    for (share, cause) in causes {
        by[cause as usize] = if all > 0.0 { dead * share.clamp(0.0, 1.0) * left / all } else { 0.0 };
        left *= 1.0 - share.clamp(0.0, 1.0);
    }
    by
}

/// The `members` (their parts the substances `sub`) die by the shares `causes`, each on what the one before left (as the
/// cover's causes combine); their share of the body matter and store goes to the cell's remains (`Books::dead`). Below
/// `limit` members (`Rates::whole`) the count is whole: the dead are a binomial draw from `r`, and a count that falls below
/// `N_WHOLE` becomes whole by a draw that keeps its mean (it is never rounded up as a rule). Returns the dead.
fn die(members: &mut Members, (sub, limit): (&[usize; NF], f64), causes: [f64; 4], r: &mut Rng, b: &mut Books<0>) -> f64 {
    let n = members.n;
    let left: f64 = causes.iter().map(|c| 1.0 - c.clamp(0.0, 1.0)).product();
    let dead = if n < limit { r.binomial(n as u32, 1.0 - left) as f64 } else { n * (1.0 - left) };
    let after = whole(n - dead, r);
    let gone = members.take(dead);
    for (m, &k) in gone.mol.iter().zip(sub) {
        b.dead[k] += m;
    }
    members.n = after;
    dead
}
