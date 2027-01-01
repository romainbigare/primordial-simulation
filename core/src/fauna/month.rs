//! A month of the takers of each cell of a chunk (laws.md 3b): the slots find what they reach of the cover (`take`),
//! cut their work to the liquid they have (`thirst`) and choose where they walk (`hop`), take one bite of each layer for
//! all, shed the heat their coat cannot pass as vapour, digest what they took and pay their upkeep and their walks
//! (`gut`), and lose the members they could not keep: unpaid, worn out, frozen, and those whose heat stays unshed even at
//! rest (life's causes `SPENT`, `AGE`, `PHASE`, `LACK`); then each slot grows and bears young (`grow`) and sends its
//! walkers and its young on their way (`deliver`). Their remains go to the ground; everything they take and give is booked through the contract and the books
//! of the cell's life (`life::book`), with its heat.

use super::body::{body, Body};
use super::gut::Gut;
use super::hop::{self, Hops};
use super::kill;
use super::lodge::Packet;
use super::members::whole;
use super::range::held_by;
use super::satiety;
use super::show;
use super::slots::{close, live_slot, Ground, Month};
use super::thirst;
use super::{mm, sub, take, Fauna, Kind, Members, Rates, Use, Visitor, FS, GROUPS, NF, REPAIR};
use crate::contract;
use crate::life::{Books, Cell, Chunk, Outbox, Parts, Take, AGE, LACK, NO_ROOT, NP, PHASE, SPENT};
use crate::math::one_minus_exp;
use crate::rng::Rng;
use crate::World;
use crate::{mols::Mols, units::DAY};

/// The month of the takers of every cell of chunk `d` that holds any, in the order of its cells.
pub fn step(w: &World, d: &mut Chunk) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    let mut scratch = hop::WalkScratch::default();
    for i in d.cells() {
        if d.at(i).fauna.any() || !w.life.gather.visitors(i).is_empty() {
            cell(w, d, (&p, &gut), i, &mut scratch);
        }
    }
}

/// The month of the takers of cell `i` of chunk `d`, in its stages: what the cell offers its eaters (`board`), what each
/// takes at the work its liquid allows (`take_of`), the bite and the kills (`eat`), what the takers shed (`shed`), then
/// each slot's groups live by what they took (`live_slot`) and the cell is closed (`close`). The records that come to
/// gather (`visit`) eat of the same scheme after the groups; what they took leaves with them (`Chunk::out`).
fn cell(w: &World, d: &mut Chunk, (p, gut): (&Parts, &Gut), i: usize, scratch: &mut hop::WalkScratch) {
    let (dt, mm, rates) = (w.cfg.calendar().month as f64, mm(&w.chem, p), Rates::animals(&w.cfg.phys));
    let t = contract::place(w, i).t;
    contract::open(w, d, i);
    let mut board = board(w, d, (p, gut), i);
    let mut work = take_of(w, d, (p, gut), i, &board, scratch);
    let (bite, alive) = eat(w, d, (p, gut), i, &board, &work);
    // What is left of their month is that of the members that live.
    for g in 0..GROUPS {
        board.bodies[g].n *= alive[g];
        work.plan.way[g] *= alive[g];
        work.plan.drink[g].1 *= alive[g];
        work.hopped[g] *= alive[g];
    }
    heat_of_feeding(w, (p, gut), &mut board.bodies, (&bite.took, &bite.walled));
    let afoot = work.afoot(&board);
    let (liquid, paid) = shed(w, d, p, (i, dt), (&board, &work, &afoot));
    let mut b: Books<0> = Books::new(contract::air(w, d, i), []);
    // What the killed had taken lies on the ground, with what a group killed to the last member took after its kill (the
    // prey it killed in the order of the kills).
    bite.left.iter().enumerate().for_each(|(k, m)| b.dead[k] += m);
    for g in (0..GROUPS).filter(|&g| board.bodies[g].n <= 0.0) {
        bite.took[g].iter().enumerate().for_each(|(k, m)| b.dead[k] += m);
    }
    let (f, _, counts) = d.fauna_with(i);
    counts.takers_moved[1] += (0..GROUPS).map(|g| work.hopped[g] * board.bodies[g].m).sum::<f64>();
    let e = f.heat() + bite.heat[..GROUPS].iter().sum::<f64>() - paid;
    let (filled, mut packets) = (f.held().collect::<Vec<usize>>(), Vec::new());
    let mut ground = Ground { liquid, b: &mut b };
    let mut meals = bite.meals;
    for x in filled {
        let month = Month { i, mm: &mm, rates, bodies: &board.bodies, work: &work, bite: &bite, afoot: &afoot };
        let (grown, r) = live_slot(w, (p, gut), (f, counts, &mut meals), x, &month, &mut ground);
        if grown.newborns.n > 0.0 {
            packets.push((Packet { x, newborns: grown.newborns }, r));
        }
    }
    close(w, d, (p, &mm), (i, t), (meals, packets, e), (&work, &mut b));
}

/// What a cell offers its eaters in a month: the body of a member of each group of its takers, the records that came to
/// it, its layers and what each eater reaches of them, what a member of each can use in a day, and its liquid.
struct Board<'a> {
    bodies: [Body; GROUPS],
    guests: &'a [Visitor],
    layers: Vec<take::Found>,
    all: Vec<Body>,
    reach: take::Reach,
    usable: Vec<Use>,
    found: contract::Liquid,
}

fn board<'a>(w: &'a World, d: &Chunk, (p, gut): (&Parts, &Gut), i: usize) -> Board<'a> {
    let (chem, t, area) = (&w.chem, contract::place(w, i).t, contract::land(w, i));
    let (mm, rates) = (mm(chem, p), Rates::animals(&w.cfg.phys));
    // What lies on its ground, kg a m², and each member's share of the cell's: each sits in its own heap.
    let (remains, members) = (contract::remains(w, d, i), d.at(i).fauna.groups.iter().map(|m| m.n).sum::<f64>());
    let share = remains * area / members.max(1.0);
    let bodies = bodies_of(w, p, (&d.at(i).fauna, rates), &mm, t, (gut.per_wall(), remains, share));
    // A cell with no land offers no ground to search: its takers find nothing there and starve by the law of upkeep.
    let guests = w.life.gather.visitors(i);
    let hunting = take::hunts(&d.at(i).fauna) || guests.iter().any(|g| g.body.grip > 0.0);
    let layers = if area > 0.0 { take::layers(w, i, d.at(i), hunting) } else { Vec::new() };
    let snow = contract::place(w, i).snow;
    let fodder: Vec<take::Fodder> = layers.iter().map(|f| f.fodder(gut, snow)).collect();
    // The eaters of the cell: the groups of its takers, then the records that came to it.
    let all: Vec<Body> = bodies.iter().copied().chain(guests.iter().map(|g| g.body)).collect();
    let reach = take::reachable(w, gut, &fodder, &all);
    let usable: Vec<Use> = {
        let f = &d.at(i).fauna;
        let own = (0..GROUPS).map(|g| satiety::usable(w, (p, gut), &f.kind(g % FS, rates), (&f.groups[g], &bodies[g], g >= FS)));
        own.chain(guests.iter().map(|g| g.usable)).collect()
    };
    let found = contract::liquid(w, d, i);
    Board { bodies, guests, layers, all, reach, usable, found }
}

/// What the eaters do in the month: the kg each takes of each layer, its searching time and its time out eating, the
/// groups' plan for liquid, the walks of the slots and the members holding a range, and the distance each group hops, m.
pub(super) struct Work {
    pub(super) taken: Vec<Vec<f64>>,
    pub(super) searching: Vec<f64>,
    pub(super) eating: Vec<f64>,
    pub(super) plan: thirst::Liquids,
    pub(super) holding: [f64; FS],
    pub(super) hops: [[Hops; 2]; FS],
    pub(super) hopped: [f64; GROUPS],
}

fn take_of(w: &World, d: &Chunk, (p, _): (&Parts, &Gut), i: usize, board: &Board, scratch: &mut hop::WalkScratch) -> Work {
    let (days, area) = (w.cfg.calendar().month as f64 / DAY, contract::land(w, i));
    let (mm, rates) = (mm(&w.chem, p), Rates::animals(&w.cfg.phys));
    let eaters = take::eaters(&board.all, (&board.reach.share, &board.reach.kill), &board.usable);
    let forage = board.reach.forage();
    let mut table = take::Table::new(eaters, &forage, area);
    let at_full = table.solve(days, &vec![1.0; board.all.len()]);
    let mut plan = thirst::liquids(w, p, (i, &board.bodies), &board.layers, &board.found, &at_full);
    let (holding, hops) = hops_of(w, (i, d.at(i)), &board.bodies, (&mm, rates), scratch);
    // Their hops about the cells are paid as the walk to the liquid is: the work of every member over the distance it walks.
    let hopped: [f64; GROUPS] = std::array::from_fn(|g| board.bodies[g].n * hops[g % FS][g / FS].walked);
    (0..GROUPS).for_each(|g| plan.way[g] += hopped[g] * board.bodies[g].per_m);
    // Where no slot's work is cut the take is the one `liquids` found at full work (the same bodies, layers and days).
    let (taken, searching, eating) = if plan.work == [1.0; GROUPS] {
        at_full
    } else {
        let work: Vec<f64> = plan.work.iter().copied().chain(board.guests.iter().map(|_| 1.0)).collect();
        table.solve(days, &work)
    };
    Work { taken, searching, eating, plan, holding, hops, hopped }
}

/// What the eaters got by their bites and kills: the mol of each substance, the part of it inside cells with walls, the
/// heat with it, and the groups' rows of the month.
pub(super) struct Bite {
    pub(super) took: Vec<Mols>,
    pub(super) walled: Vec<[f64; NP]>,
    pub(super) heat: Vec<f64>,
    pub(super) meals: [super::Meal; GROUPS],
    /// What the killed had taken, mol of each substance: no eater gets it
    pub(super) left: Mols,
}

impl Work {
    /// The distance each group searches a day, m.
    fn afoot(&self, board: &Board) -> [f64; GROUPS] {
        std::array::from_fn(|g| board.bodies[g].walking * self.searching[g] / DAY)
    }
}

/// One bite of each layer for all, then the prey killed; the records' takes leave with them. Returns with it the share
/// of each group that lives.
fn eat(w: &World, d: &mut Chunk, (p, _): (&Parts, &Gut), i: usize, board: &Board, work: &Work) -> (Bite, [f64; GROUPS]) {
    let bodies = &board.bodies;
    show::days(w, p, d, i, bodies, (&work.plan.work, &work.plan.drink, &work.plan.drunk), &work.eating);
    let (mut took, mut walled, mut heat) = take::bite(w, d, i, &board.layers, &work.taken);
    let mut meals = super::meal::options(w, i, bodies, &board.reach, &work.taken, &took);
    // What each eater took of the cover, kg; and of prey, the kill's to add.
    let cover: Vec<f64> = took.iter().map(|m| m.iter().zip(&w.chem.subs).map(|(m, s)| m * s.molar_mass).sum()).collect();
    let mut ate = vec![0.0; board.all.len()];
    // The prey they killed: its members leave, and what is left of their month is that of the members that live.
    let (alive, left) = {
        let (f, _, counts) = d.fauna_with(i);
        kill::kills(w, i, f, (&board.layers, &work.taken), (&mut took, &mut walled, &mut heat), counts, (&mut meals, &mut ate))
    };
    let took_of = |e: usize| (std::array::from_fn(|q| took[e][p.sub[q]]), walled[e], heat[e], cover[e], ate[e]);
    send_away(&mut d.out, (i, board.guests), &work.searching, took_of);
    (Bite { took, walled, heat, meals, left }, alive)
}

/// The vapour the groups shed leaves the cell's liquid (the open liquid, what ran over it, what they ate and fetched join
/// it there), then the soft solid. Returns the liquid left there for their guts to split walls with, mol, and the heat the
/// vapour took, J.
fn shed(w: &World, d: &mut Chunk, p: &Parts, (i, dt): (usize, f64), (board, work, afoot): (&Board, &Work, &[f64; GROUPS])) -> (f64, f64) {
    let lv = w.chem.subs[p.liquid].lv;
    let shed: f64 = (0..GROUPS)
        .map(|g| board.bodies[g].vapour(afoot[g], work.plan.work[g], lv) * board.bodies[g].n * dt * (1.0 - work.plan.lack[g]))
        .sum();
    let ground = board.found.open + board.found.pores;
    let drunk = shed.min(ground);
    let paid = contract::vapour(w, d, i, [drunk, (shed - drunk).min(board.found.soft)]);
    (ground - drunk, paid)
}

/// The body of a member of each group of `f` on ground at `t` K (`body`), of its slot's kind (`Fauna::kind`).
fn bodies_of(w: &World, p: &Parts, (f, rates): (&Fauna, Rates), mm: &[f64; NF], t: f64, ground: (f64, f64, f64)) -> [Body; GROUPS] {
    std::array::from_fn(|g| body(w, p, &f.kind(g % FS, rates), (&f.groups[g], mm), t, ground))
}

/// What each group digests heats its members (`Body::feed`), of what it `took` (mol of each substance) and the share of
/// it `walled` inside cells with walls.
fn heat_of_feeding(w: &World, (p, gut): (&Parts, &Gut), bodies: &mut [Body; GROUPS], (took, walled): (&[Mols], &[[f64; NP]])) {
    for (g, b) in bodies.iter_mut().enumerate().filter(|(_, b)| b.n > 0.0) {
        let part: [f64; NP] = std::array::from_fn(|q| took[g][p.sub[q]]);
        b.feed(w, (p, gut), (&part, &walled[g]));
    }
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

/// What the records that came to cell `i` took leaves with them: of each `guest` its take, what of it lies inside walls,
/// its heat, its cover and prey (`took_of`, by its place among the eaters) and the time its adults were out searching.
fn send_away(
    out: &mut Outbox,
    (i, guests): (usize, &[Visitor]),
    searching: &[f64],
    took_of: impl Fn(usize) -> ([f64; NP], [f64; NP], f64, f64, f64),
) {
    for (k, g) in guests.iter().enumerate() {
        let e = GROUPS + k;
        let (took, walled, heat, cover_kg, prey_kg) = took_of(e);
        out.takes.push(Take { id: g.id, cell: i, took, walled, heat, searching: g.share * searching[e], cover_kg, prey_kg });
    }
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
