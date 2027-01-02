//! What records do with the holding at their own place (laws.md 3b): it is their larder, which they know without a search
//! (`larder`), they take their part along when they walk, and what they take over their need they lay down where they end
//! the month. No one owns a holding: it is the pile of all the records at its place. Each of its sorts is shared, taken
//! along and laid by itself.

use super::land::carry;
use super::larder::Larder;
use super::month::{bodies, gut_most, needs, Given, Intake};
use super::plan::adult;
use super::tables::Tables;
use crate::fauna::{self, Body, Gut};
use crate::life::holding::{set_down, too_little, Holding, SORTS};
use crate::life::{breaking, fresh_kg, holding, Grant, Parts, Situated, NP, WET_TISSUE};
use crate::mols::Mols;
use crate::World;
use std::collections::BTreeMap;

/// A take within this share of what lies takes it whole (the sums that find the take are rounded).
const WHOLE: f64 = 1e-9;

/// A place as a key: its bits.
pub(super) fn key(at: [f64; 2]) -> [u64; 2] {
    at.map(f64::to_bits)
}

/// The holding that lies at the place `at`.
fn holding_at(w: &World, at: [f64; 2]) -> Option<&Holding> {
    w.life.cells[w.cell_under(at)].holdings.iter().find(|h| h.lies_at(at))
}

/// Of `lies` kg of each sort, what `room` kg hold, the open first.
fn fill(mut room: f64, lies: [f64; SORTS]) -> [f64; SORTS] {
    lies.map(|kg| {
        let held = kg.min(room.max(0.0));
        room -= held;
        held
    })
}

/// The share of each sort that `take` kg of it are of the `lies` kg that lie.
fn shares(take: [f64; SORTS], lies: [f64; SORTS]) -> [f64; SORTS] {
    std::array::from_fn(|s| if take[s] >= lies[s] * (1.0 - WHOLE) { 1.0 } else { take[s] / lies[s] })
}

/// The kg of a holding the adults of record `g` carry (`Physics::situated_load`, fresh).
fn carries(w: &World, p: &Parts, g: &Situated) -> f64 {
    w.cfg.phys.situated_load * g.adults.living(&fauna::mm(&w.chem, p)) * (1.0 - WET_TISSUE)
}

/// The holding at the place of record `g` of cell `own` as its larder (`lying`).
pub(super) fn larder(w: &World, p: &Parts, tables: &Tables, (own, g): (usize, &Situated)) -> Larder {
    if g.adults.n <= 0.0 || holding_at(w, g.at).is_none() {
        return Larder::default();
    }
    lying(w, p, &tables.gut, &adult(w, p, tables, g, own), g.at)
}

/// The holding at the place `at` as a larder of `adults`: all that lies of each sort, what an adult digests of a kg and
/// how long it chews it. A sort it digests nothing of is no part of it.
pub(super) fn lying(w: &World, p: &Parts, gut: &Gut, adults: &Body, at: [f64; 2]) -> Larder {
    let mut larder = Larder::default();
    let Some(h) = holding_at(w, at) else { return larder };
    let mm = p.mm(&w.chem);
    for (sort, kg) in h.kg_sorts(&mm).into_iter().enumerate().filter(|x| x.1 > 0.0) {
        let (mol, walled) = h.sort(sort);
        let per_kg = |mol: [f64; NP]| mol.map(|a| a / kg);
        let diet = gut.diet_of_a_kg(&w.chem, p, adults, (&per_kg(mol), &per_kg(walled)));
        if diet.0 + diet.1 > 0.0 {
            let mut held = Mols::zero(w.chem.ns());
            (0..NP).for_each(|q| held[p.sub[q]] += mol[q]);
            larder.kg[sort] = kg;
            larder.diet[sort] = diet;
            larder.chew[sort] = breaking(&w.chem, &w.cfg.phys, &held) / kg / adults.chew;
        }
    }
    larder
}

/// A pile as the records at its place find it: the kg of each sort that lie, the kg they ask of each, and their members.
#[derive(Default)]
struct Pile {
    lies: [f64; SORTS],
    asked: [f64; SORTS],
    members: f64,
}

/// The piles of the `records`, each with what they ask of it (`asked`, kg of each sort, in their order).
fn piles(w: &World, p: &Parts, records: &[(usize, &Situated)], asked: &[[f64; SORTS]]) -> BTreeMap<[u64; 2], Pile> {
    let mm = p.mm(&w.chem);
    let mut piles: BTreeMap<[u64; 2], Pile> = BTreeMap::new();
    for (&(_, g), asks) in records.iter().zip(asked) {
        let Some(h) = holding_at(w, g.at) else { continue };
        let pile = piles.entry(key(g.at)).or_default();
        pile.lies = h.kg_sorts(&mm);
        pile.members += g.members();
        (0..SORTS).for_each(|s| pile.asked[s] += asks[s]);
    }
    piles
}

/// What of the pile at its place falls to a record: the kg of each sort it may eat, what it would take along on a walk,
/// kg of each sort, and that load's fresh mass, kg.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Part {
    pub(super) eats: [f64; SORTS],
    pub(super) takes: [f64; SORTS],
    pub(super) load: f64,
}

/// The part of each of the `records` of the pile at its place, by what their first plans eat of it (`asked`, kg of each
/// sort). Of a sort each may eat what it asks; where the asks are over what lies, each gets a part by what it asked
/// (`fauna::share`), and of what no one asks, its part by members. What it takes along on a walk is its part by members of
/// the pile, the open first, no more than its adults carry (`carries`).
pub(super) fn parts(w: &World, p: &Parts, records: &[(usize, &Situated)], asked: &[[f64; SORTS]]) -> Vec<Part> {
    let piles = piles(w, p, records, asked);
    let part = |(&(_, g), asks): (&(usize, &Situated), &[f64; SORTS])| {
        let Some(pile) = piles.get(&key(g.at)) else { return Part::default() };
        let of = g.members() / pile.members;
        let eats =
            std::array::from_fn(|s| asks[s] * fauna::share(pile.asked[s], pile.lies[s]) + (pile.lies[s] - pile.asked[s]).max(0.0) * of);
        let takes = fill(carries(w, p, g), pile.lies.map(|kg| kg * of));
        Part { eats, takes, load: fresh_kg(takes.iter().sum()) }
    };
    records.iter().zip(asked).map(part).collect()
}

/// What each of the `records` is given of the pile at its place, by what its plan eats of it (`eats`, kg of each sort): by
/// cell, in the order of the records.
pub(super) fn grants(w: &World, p: &Parts, records: &[(usize, &Situated)], eats: &[[f64; SORTS]]) -> Vec<Vec<Grant>> {
    let piles = piles(w, p, records, eats);
    let mut given: BTreeMap<[u64; 2], [f64; SORTS]> = BTreeMap::new();
    let mut grants: Vec<Vec<Grant>> = std::iter::repeat_with(Vec::new).take(w.mesh.cells().n()).collect();
    for (&(own, g), &eats) in records.iter().zip(eats) {
        let Some(pile) = piles.get(&key(g.at)).filter(|_| eats.iter().any(|&kg| kg > 0.0)) else { continue };
        let gone = given.entry(key(g.at)).or_default();
        let share = std::array::from_fn(|s| {
            let left = pile.lies[s] - gone[s];
            if left > 0.0 {
                (eats[s] / left).min(1.0)
            } else {
                0.0
            }
        });
        (0..SORTS).for_each(|s| gone[s] += eats[s]);
        grants[own].push(Grant { id: g.id, at: g.at, share });
    }
    grants
}

/// The share of each sort of what record `g` was `given` that holds more than fills its needs (`Use::full_in` of
/// `Need::usable` on what its guts digest of it): the open sort fills them first, the shut what is still needed.
pub(super) fn over(w: &World, g: &Situated, given: &Given) -> [f64; SORTS] {
    let Some(p) = Parts::of(&w.chem) else { return [0.0; SORTS] };
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    let ones = bodies(w, &p, &g.kind(&w.cfg.phys), g, given);
    let (all, most) = (held(&given.intake, g.at), gut_most(w, &ones));
    let mut needed = needs(w, g, given).usable;
    std::array::from_fn(|sort| {
        let (mol, walled) = all.sort(sort);
        let diet = gut.diet_of(&w.chem, &p, (&mol, &walled), most);
        let keep = needed.full_in(diet).min(1.0);
        needed = needed.after(diet, keep);
        1.0 - keep
    })
}

/// What was taken (`intake`) as matter at the place `at`, not numbered (`Holding::of`).
fn held(intake: &Intake, at: [f64; 2]) -> Holding {
    Holding::of(0, at, (intake.took, intake.walled), intake.heat)
}

/// Takes from what record `g` was `given` what holds more than its bodies can use (`over`), with its share of the
/// heat and of what is walled, and returns it to be laid at the place it stands, not yet numbered; none where that is too
/// little to lie.
pub(super) fn lay_over(w: &World, p: &Parts, g: &Situated, given: &mut Given) -> Option<Holding> {
    let (over, mm) = (over(w, g, given), p.mm(&w.chem));
    let mut kept = held(&given.intake, g.at);
    let all = kept.kg(&mm);
    let new = kept.part((&w.chem, p), over);
    if new.speck(&mm) {
        return None;
    }
    let intake = &mut given.intake;
    (intake.took, intake.walled, intake.heat) = (kept.mol(), kept.walled(), kept.heat);
    // (What it ate is what it kept.)
    let share = new.kg(&mm) / all;
    (intake.cover_kg, intake.prey_kg) = (intake.cover_kg * (1.0 - share), intake.prey_kg * (1.0 - share));
    Some(new)
}

/// Of what record `g` lays down (`laid`), the part its adults take on to where its walk `walk` ends: what they carry
/// beside the load they take along (`Move::load`), the open first. The work of carrying it there joins what the record
/// was given (`Intake::carried`). `laid` keeps the rest.
pub(super) fn carry_on(w: &World, p: &Parts, g: &Situated, walk: &Move, laid: &mut Holding, intake: &mut Intake) -> Holding {
    let mm = p.mm(&w.chem);
    let lies = laid.kg_sorts(&mm);
    let room = carries(w, p, g) - walk.load * (1.0 - WET_TISSUE);
    let on = Holding { at: walk.to, ..laid.part((&w.chem, p), shares(fill(room, lies), lies)) };
    intake.carried += fresh_kg(on.kg(&mm)) * intake.moved;
    on
}

/// A record's walk of the month: the place it ends at, the load it carries there, kg fresh, and what of that load it has
/// not eaten, kg of each sort of the holding it left.
#[derive(Clone, Copy, Debug)]
pub(super) struct Move {
    pub(super) to: [f64; 2],
    pub(super) load: f64,
    pub(super) along: [f64; SORTS],
}

/// The walks the month's plans made, by the records' numbers: what of its load goes on is what its plan found, or less
/// where less is left at its place after the month's eating and rot and the loads of the records before it.
pub(super) fn moves(w: &World) -> BTreeMap<u64, Move> {
    let Some(p) = Parts::of(&w.chem) else { return BTreeMap::new() };
    let mm = p.mm(&w.chem);
    let mut taken: BTreeMap<[u64; 2], [f64; SORTS]> = BTreeMap::new();
    let mut moves = BTreeMap::new();
    for plan in w.life.plans() {
        let Some(to) = plan.to else { continue };
        let lies = holding_at(w, plan.at).map_or([0.0; SORTS], |h| h.kg_sorts(&mm));
        let gone = taken.entry(key(plan.at)).or_default();
        let along = std::array::from_fn(|s| plan.along[s].min((lies[s] - gone[s]).max(0.0)));
        (0..SORTS).for_each(|s| gone[s] += along[s]);
        moves.insert(plan.id, Move { to, load: plan.load, along });
    }
    moves
}

/// The holdings of the landing. The loads `loads` (from the place, to the place, kg of each sort), in order, go along:
/// all are taken from where they lie, a holding taken whole keeping its number. Then they are set down at their new
/// places, and after them what the records laid down (`laid`: the cell it comes from, and the holding), in the order of
/// the cells. Those not yet numbered take their numbers, and what goes to another cell is booked in `sent`.
pub(super) fn set_down_all(
    w: &mut World,
    p: &Parts,
    loads: &[([f64; 2], [f64; 2], [f64; SORTS])],
    laid: Vec<(usize, Holding)>,
    sent: &mut BTreeMap<usize, [f64; 2]>,
) {
    let mm = p.mm(&w.chem);
    let mut carried = Vec::new();
    for &(from, to, along) in loads {
        let cell = w.cell_under(from);
        let held = &mut w.life.cells[cell].holdings;
        let Some(k) = held.iter().position(|h| h.lies_at(from)) else { continue };
        // (What is too little to lie stays: the rounding of a load eaten whole.)
        if too_little(along.iter().sum()) {
            continue;
        }
        let lies = held[k].kg_sorts(&mm);
        let part = held[k].part((&w.chem, p), shares(along, lies));
        let id = if held[k].empty() { held.remove(k).id } else { 0 };
        carried.push((cell, Holding { id, at: to, ..part }));
    }
    for (from, new) in carried.into_iter().chain(laid) {
        let cell = w.cell_under(new.at);
        carry(sent, (from, cell), new.kg(&mm));
        set_down(&mut w.life.cells[cell].holdings, new);
    }
    holding::name(w);
}
