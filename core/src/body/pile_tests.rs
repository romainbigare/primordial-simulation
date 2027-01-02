//! What records do with the holding at their place (laws.md 3b), within the crate: the shares of a short pile, the weight
//! of a load, what is over, and what goes where as a month lands.

use super::month::{needs, Given, Intake};
use super::pile::{self, over, Move};
use super::place::{gathered, month_of};
use super::tests::record;
use crate::body::{plan, reach, Plan, Visit};
use crate::fauna::{self, group_tests, move_work, Use};
use crate::life::holding::{OPEN, SHUT};
use crate::life::{fresh_kg, holding, Parts, Situated, NP, WET_TISSUE};
use crate::life::{Take, FUEL, MATTER, WALL};
use crate::World;
use std::collections::BTreeMap;

/// The test world with its mesh, which a copy read back does not hold.
pub(super) fn world() -> World {
    let mut w = group_tests::world();
    w.mesh = std::sync::Arc::new(World::mesh_of(&w.map, &w.cfg));
    crate::contract::stands(&mut w);
    crate::month_start(&mut w);
    w
}

/// The cells of dry land of `w`.
pub(super) fn dry(w: &World) -> Vec<usize> {
    (0..w.mesh.cells().n()).filter(|&c| w.life.env[c][1] < 1e-3 && crate::contract::dry_place(w, c, 0.5).is_some()).collect()
}

/// Puts record `id` of `adults` adults at the place `at` of cell `i`.
pub(super) fn put(w: &mut World, i: usize, at: [f64; 2], id: u64, adults: f64) {
    let mut g = record(w, id, adults);
    g.at = at;
    w.life.cells[i].situated.push(g);
}

pub(super) fn middle(w: &World, i: usize) -> [f64; 2] {
    let [west, north, east, south] = w.map.bounds(i);
    [(west + east) / 2.0, (north + south) / 2.0]
}

/// Two records alike that stand at one place, asking more than lies there, get half of each of its sorts each, with its
/// heat and what of it is walled, and one elsewhere gets none.
#[test]
fn a_short_pile_is_shared() {
    let mut w = world();
    let cells = dry(&w);
    // (On a dry cell with liquid to drink, so that neither is short of it.)
    let (i, j) = (cells[1], cells[0]);
    let (at, off) = (middle(&w, i), middle(&w, j));
    put(&mut w, i, at, 1, 1.0);
    put(&mut w, i, at, 2, 1.0);
    put(&mut w, j, off, 3, 1.0);
    w.life.numbered = 3;
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = p.mm(&w.chem);
    let mut mol = [0.0; NP];
    (mol[FUEL], mol[WALL]) = (4.0 / mm[FUEL], 2.0 / mm[WALL]);
    let walled = std::array::from_fn(|q| if q == FUEL { 0.5 * mol[q] } else { 0.0 });
    holding::lay(&mut w, at, mol, walled).expect("a holding");
    let heat = w.life.cells[i].holdings[0].heat;
    crate::month_start(&mut w);
    crate::contract::ways_to_liquid(&mut w);
    let found = reach(&w);
    fauna::sense(&mut w, &found.seen);
    plan(&mut w, found);
    w.in_cell(i, holding::step);
    let takes: &[Take] = &w.life.out.takes;
    assert_eq!(takes.iter().map(|t| (t.id, t.cell)).collect::<Vec<_>>(), [(1, i), (2, i)]);
    let kg = |t: &Take| (0..NP).map(|q| t.took[q] * mm[q]).sum::<f64>();
    assert!((kg(&takes[0]) - 3.0).abs() < 1e-9 && (kg(&takes[1]) - 3.0).abs() < 1e-9, "{takes:?}");
    for q in 0..NP {
        assert!((takes[0].took[q] + takes[1].took[q] - mol[q]).abs() <= 1e-9 * mol[q].max(1.0));
        assert!((takes[0].walled[q] + takes[1].walled[q] - walled[q]).abs() <= 1e-9 * mol[q].max(1.0));
    }
    assert!((takes[0].heat + takes[1].heat - heat).abs() <= 1e-9 * heat);
    assert!(w.life.cells[i].holdings.is_empty(), "a pile eaten whole lies still");
}

/// The joules a load costs a way are the sum on paper: a metre costs a body `per_m` for its own mass m, so L kg cost
/// per_m L / m a metre, and the heat of digesting what pays it; twice the load costs twice as much more.
#[test]
fn a_load_costs_the_walk_of_its_weight() {
    let w = world();
    let g = record(&w, 1, 2.0);
    let burn = |carried: f64| {
        let intake = Intake { carried, ..Default::default() };
        needs(&w, &g, &Given { intake, cell: 0, t: 293.0, remains: 0.0, lying: 0.0 }).burn
    };
    let ph = &w.cfg.phys;
    let m = fauna::adult(&g.genes);
    let (load, way) = (20.0, 3000.0);
    let paper = load * way * move_work(ph, m) / m / (1.0 - ph.feeding_heat);
    let (none, one, two) = (burn(0.0), burn(load * way), burn(2.0 * load * way));
    assert!((one - none - paper).abs() < 1e-6 * paper, "{} J, {paper} on paper", one - none);
    assert!((two - none - 2.0 * paper).abs() < 1e-6 * paper);
}

/// What is brought back from another cell is carried over its way, fresh, and the load of a move over the move.
#[test]
fn what_is_brought_back_and_what_goes_along_are_carried() {
    let mut w = world();
    let cells = dry(&w);
    let (i, j) = (cells[0], cells[1]);
    let at = middle(&w, i);
    let p = Parts::of(&w.chem).expect("life's parts");
    let visit = Visit { cell: j as u32, share: 0.5, metres: 700.0, left: 0.0, usable: Use::default() };
    let plan = Plan { id: 1, own: i, at, work: 1.0, visits: vec![visit], walked: 500.0, to: Some(at), load: 8.0, along: [0.0; 2] };
    w.life.gather.plans.push(plan);
    let mut took = [0.0; NP];
    took[MATTER] = 100.0;
    let none = [0.0; NP];
    w.life.out.takes.push(Take { id: 1, cell: j, took, walled: none, heat: 0.0, searching: 0.0, cover_kg: 0.0, prey_kg: 0.0 });
    let moves = BTreeMap::from([(1, Move { to: at, load: 8.0, along: [0.0; 2] })]);
    let carried = gathered(&mut w, &moves)[&1].carried;
    let paper = 100.0 * p.mm(&w.chem)[MATTER] / (1.0 - WET_TISSUE) * 700.0 + 8.0 * 500.0;
    assert!((carried - paper).abs() < 1e-9 * paper, "{carried} kg m, {paper} on paper");
}

/// A record's takes sum to the same bits in whatever order the chunks wrote them: by cell.
#[test]
fn the_order_the_takes_arrive_in_changes_nothing() {
    let w = world();
    let cells = dry(&w);
    let (a, b, own) = (cells[0], cells[1], cells[2]);
    let at = middle(&w, own);
    let sum = |order: [(usize, f64); 3]| {
        let mut w = w.clone();
        let visit = |c: usize| Visit { cell: c as u32, share: 0.5, metres: 700.0, left: 0.0, usable: Use::default() };
        let visits = vec![visit(a), visit(b)];
        w.life.gather.plans.push(Plan { id: 1, own, at, work: 1.0, visits, walked: 0.0, to: None, load: 0.0, along: [0.0; 2] });
        for (cell, mol) in order {
            let mut took = [0.0; NP];
            took[MATTER] = mol;
            let walled = [0.0; NP];
            w.life.out.takes.push(Take { id: 1, cell, took, walled, heat: 0.0, searching: 0.0, cover_kg: 0.0, prey_kg: 0.0 });
        }
        gathered(&mut w, &BTreeMap::new())[&1].took[MATTER].to_bits()
    };
    assert_eq!(sum([(own, 0.1), (a, 0.2), (b, 0.3)]), sum([(a, 0.2), (b, 0.3), (own, 0.1)]));
}

/// A record of two adults that walks to another cell, its pile lying at its place, and takes many times what it needs of
/// that cell: what it lays down and what it must burn, with `situated` kg fresh carried a kg of adult. Returns the world
/// as the month lands, the kg fresh lying at the old place and at the new, and what its bodies had to burn, J.
fn walked_with_over(situated: f64, load: f64) -> (World, [f64; 2], f64) {
    let mut w = world();
    w.cfg.phys.situated_load = situated;
    let cells = dry(&w);
    let (i, j) = (cells[0], cells[1]);
    let (at, to) = (middle(&w, i), middle(&w, j));
    put(&mut w, i, at, 1, 2.0);
    w.life.numbered = 1;
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = p.mm(&w.chem);
    let mut mol = [0.0; NP];
    mol[WALL] = 4.0 / mm[WALL];
    holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
    crate::month_start(&mut w);
    crate::contract::ways_to_liquid(&mut w);
    let mut took = [0.0; NP];
    (took[FUEL], took[MATTER]) = (300.0 / mm[FUEL], 100.0 / mm[MATTER]);
    let amounts: Vec<(usize, f64)> = [FUEL, MATTER].map(|q| (p.sub[q], took[q])).to_vec();
    let heat = w.chem.heat_cap(&[p.sub[FUEL], p.sub[MATTER]], &[took[FUEL], took[MATTER]]) * 290.0;
    crate::contract::placed(&mut w, i, amounts, heat);
    let walk = Plan {
        id: 1,
        own: i,
        at,
        work: 1.0,
        visits: Vec::new(),
        walked: 500.0,
        to: Some(to),
        load,
        along: [0.0, load * (1.0 - WET_TISSUE)],
    };
    w.life.gather.plans.push(walk);
    w.life.out.takes.push(Take { id: 1, cell: i, took, walled: [0.0; NP], heat, searching: 0.0, cover_kg: 0.0, prey_kg: 0.0 });
    month_of(&mut w);
    assert_eq!(w.life.cells[j].situated.len(), 1, "the record stands at its new place");
    let lies = |c: usize, x: [f64; 2]| w.life.cells[c].holdings.iter().filter(|h| h.lies_at(x)).map(|h| fresh_kg(h.kg(&mm))).sum();
    let lying = [lies(i, at), lies(j, to)];
    let due = w.counts.record_meals[0].due;
    (w, lying, due)
}

/// What a record that walks takes over its need goes with it as far as its adults carry beside their load, and the rest of
/// it stays where it was; what goes on costs the walk of its weight.
#[test]
fn what_is_over_goes_where_the_record_ends_the_month() {
    let w = world();
    let g: Situated = record(&w, 1, 2.0);
    let adults = g.adults.living(&fauna::mm(&w.chem, &Parts::of(&w.chem).expect("life's parts")));
    let (pile, load) = (fresh_kg(4.0), 3.0);
    // (Carrying nothing beside the load, all of it stays.)
    let (_, [stays, went], due) = walked_with_over(load / adults, load);
    assert!((went - load).abs() < 1e-9, "{went} kg at the new place");
    let over = stays - (pile - load);
    assert!(over > 40.0, "{over} kg over");
    // (With room for 20 kg beside the load.)
    let (_, [kept, on], carrying) = walked_with_over((load + 20.0) / adults, load);
    assert!((on - load - 20.0).abs() < 1e-9, "{on} kg at the new place");
    assert!((kept - (stays - 20.0)).abs() < 1e-9, "{kept} kg at the old place of {stays}");
    let per_kg_m = move_work(&w.cfg.phys, fauna::adult(&g.genes)) / fauna::adult(&g.genes);
    let paper = 20.0 * 500.0 * per_kg_m;
    assert!((carrying - due - paper).abs() < 1e-6 * paper, "{} J more, {paper} on paper", carrying - due);
    // (With room for all, none of it is left behind.)
    let (_, [left, all], _) = walked_with_over(1e9, load);
    assert!((left - (pile - load)).abs() < 1e-9 && (all - load - over).abs() < 1e-9, "{left} and {all} kg");
}

/// Of a sort each may eat what it asks; where the asks are over what lies each gets a part by what it asked, and of what
/// no one asks its part by members. Who walks takes its part by members, the open first, as far as its adults carry.
#[test]
fn each_has_its_part_of_each_sort_of_a_pile() {
    let mut w = world();
    let cells = dry(&w);
    let at = middle(&w, cells[0]);
    put(&mut w, cells[0], at, 1, 1.0);
    put(&mut w, cells[0], at, 2, 3.0);
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = p.mm(&w.chem);
    let mut mol = [0.0; NP];
    (mol[FUEL], mol[WALL]) = (6.0 / mm[FUEL], 4.0 / mm[WALL]);
    holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
    let records = plan::records(&w);
    // (6 kg asked for 4 and 8: 2 and 4.)
    let short = pile::parts(&w, &p, &records, &[[4.0, 0.0], [8.0, 0.0]]);
    assert!((short[0].eats[OPEN] - 2.0).abs() < 1e-9 && (short[1].eats[OPEN] - 4.0).abs() < 1e-9, "{short:?}");
    let parts = pile::parts(&w, &p, &records, &[[2.0, 2.0], [3.0, 0.0]]);
    let near = |a: [f64; 2], b: [f64; 2]| (a[0] - b[0]).abs() < 1e-9 && (a[1] - b[1]).abs() < 1e-9;
    assert!(near(parts[0].eats, [2.25, 2.5]) && near(parts[1].eats, [3.75, 1.5]), "{parts:?}");
    assert!(near(parts[0].takes, [1.5, 1.0]) && near(parts[1].takes, [4.5, 3.0]), "{parts:?}");
    w.cfg.phys.situated_load = 2.0 / records[0].1.adults.living(&fauna::mm(&w.chem, &p));
    let carried = pile::parts(&w, &p, &plan::records(&w), &[[0.0; 2]; 2]);
    let most = 2.0 * (1.0 - WET_TISSUE);
    assert!(near(carried[0].takes, [most.min(1.5), (most - 1.5).clamp(0.0, 1.0)]), "{carried:?}");
    assert!((carried[0].load - 2.0).abs() < 1e-9);
}

/// A take rich in fuel that fills the energy need and more is not over while its body matter still fills that need.
#[test]
fn nothing_taken_is_over_while_it_still_fills_a_need() {
    let w = world();
    let mut g = record(&w, 1, 2.0);
    // (With full stores, so that the energy need is within what a gut takes up.)
    g.adults.mol[fauna::STORE] *= 10.0;
    let p = Parts::of(&w.chem).expect("life's parts");
    let gut = fauna::Gut::of(&w.chem, &p, &w.cfg.phys);
    let mut given = Given { intake: Intake::default(), cell: 0, t: 293.0, remains: 0.0, lying: 0.0 };
    let usable = needs(&w, &g, &given).usable;
    let one = |q: usize| {
        let mut took = [0.0; NP];
        took[q] = 1.0;
        gut.diet_of(&w.chem, &p, (&took, &[0.0; NP]), f64::INFINITY)
    };
    let (fuel, matter) = (one(FUEL).0, one(MATTER).1);
    // (More fuel than the energy need, and of body matter the share `of` of its need.)
    let mut over_at = |of: f64| {
        (given.intake.took[FUEL], given.intake.took[MATTER]) = (1.2 * usable.energy / fuel, of * usable.matter / matter);
        assert!(needs(&w, &g, &given).usable.most > 1.2 * usable.energy + of * usable.matter, "the gut is full");
        over(&w, &g, &given)
    };
    assert_eq!(over_at(0.5)[OPEN], 0.0);
    assert!(over_at(1.5)[OPEN] > 0.0);
}

/// Of what a record took, the open fills its needs first and of the shut only what is still needed is kept.
#[test]
fn the_open_of_what_is_taken_is_kept_first() {
    let w = world();
    let mut g = record(&w, 1, 2.0);
    g.adults.mol[fauna::STORE] *= 10.0;
    let p = Parts::of(&w.chem).expect("life's parts");
    let gut = fauna::Gut::of(&w.chem, &p, &w.cfg.phys);
    let mut given = Given { intake: Intake::default(), cell: 0, t: 293.0, remains: 0.0, lying: 0.0 };
    let usable = needs(&w, &g, &given).usable;
    let one = |q: usize| {
        let mut took = [0.0; NP];
        took[q] = 1.0;
        gut.diet_of(&w.chem, &p, (&took, &[0.0; NP]), f64::INFINITY).0 + gut.diet_of(&w.chem, &p, (&took, &[0.0; NP]), f64::INFINITY).1
    };
    // (Open fuel and body matter for all it needs, and beside them as much shut away in walls it cannot all open.)
    let intake = &mut given.intake;
    (intake.took[FUEL], intake.took[MATTER]) = (2.0 * usable.energy / one(FUEL), 2.0 * usable.matter / one(MATTER));
    (intake.walled[FUEL], intake.walled[MATTER]) = (0.5 * intake.took[FUEL], 0.5 * intake.took[MATTER]);
    let keep = over(&w, &g, &given);
    assert!(keep[OPEN] < 1e-9, "{keep:?}: the open is all needed");
    assert!(keep[SHUT] > 1.0 - 1e-9, "{keep:?}: the shut is over");
}
