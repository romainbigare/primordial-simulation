//! What records do with a holding (laws.md 3b): one fed over its need lays the rest at its place and eats it the next
//! month, and one that walks takes it along.

use crate::{feed_by, genes, holdings, loaded, middle, next_month, place, place_as, records};
use pcore::body;
use pcore::contract::{self, Layer};
use pcore::edit::{Act, Edit};
use pcore::fauna;
use pcore::life::holding::{self, OPEN, SHUT, SORTS};
use pcore::life::{Parts, FUEL, MATTER, NP, SPLIT_CURB, WALL};
use pcore::space::cells::Rule;
use pcore::World;
use worldgen::testkit::{self, living_on, Books};

/// The mass of every holding of the world, kg.
fn lying(w: &World) -> f64 {
    let mm = Parts::of(&w.chem).expect("life's parts").mm(&w.chem);
    holdings::all(w).iter().map(|h| h.kg(&mm)).sum()
}

#[test]
fn a_record_fed_over_its_need_lays_the_rest_and_eats_it_the_next_month() {
    let mut w = testkit::small_world();
    let i = testkit::inland(&w);
    testkit::cover(&mut w, i, 0.5);
    let at = middle(&w, i);
    place(&mut w, at, 2, 0);
    let books = Books::now(&w);
    next_month(&mut w);
    let intakes = feed_by(&mut w, 6.0);
    body::live(&mut w, &intakes);
    books.assert_kept(&w, 1e-9);
    let lies = holdings::all(&w);
    assert!(lies.len() == 1 && lies[0].at == at && lies[0].id > 0, "{lies:?}");
    // (The same world with its pile gone.)
    let mut none = w.clone();
    let all = lying(&none);
    (0..SORTS).for_each(|s| {
        none.in_cell(i, |w, d| contract::take(w, d, i, Layer::Holdings(s), 2.0 * all));
    });
    assert!(holdings::all(&none).is_empty());
    let searched = |w: &mut World| {
        pcore::step(w);
        assert_eq!(pcore::check::broken(w), None);
        w.counts.record_meals[0].hours
    };
    let (with, without) = (searched(&mut w), searched(&mut none));
    assert!(with < without, "{with} s a day out with a pile, {without} without");
    assert!(lying(&w) < 0.9 * all, "{} kg lie of {all}", lying(&w));
    books.assert_kept(&w, 1e-9);
}

/// Beside cover to gather, a record with a pile of much wall and little open matter eats the open, goes out, and digests
/// more than with no pile: the walls, which bring less an hour than going out, are left.
#[test]
fn a_record_leaves_the_tough_of_its_pile_and_goes_out() {
    let mut w = testkit::small_world();
    // (It sees the cells as they are, and stays where its place is the best.)
    w.cfg.phys.misjudge = 0.0;
    let i = testkit::inland(&w);
    testkit::cover(&mut w, i, 0.5);
    let at = middle(&w, i);
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = p.mm(&w.chem);
    let (mut mol, mut walled) = ([0.0; NP], [0.0; NP]);
    (mol[FUEL], mol[MATTER], mol[WALL]) = (22.0 / mm[FUEL], 11.0 / mm[MATTER], 6000.0 / mm[WALL]);
    (walled[FUEL], walled[MATTER]) = (mol[FUEL] - 2.0 / mm[FUEL], mol[MATTER] - 1.0 / mm[MATTER]);
    holding::lay(&mut w, at, mol, walled).expect("a holding");
    // (The same world with nobody at the pile, which only rots.)
    let mut none = w.clone();
    next_month(&mut none);
    place(&mut w, at, 2, 0);
    next_month(&mut w);
    let before = holdings::all(&w)[0].kg_sorts(&mm);
    pcore::step(&mut none);
    let rotted = holdings::all(&none)[0].kg_sorts(&mm);
    pcore::step(&mut w);
    assert_eq!(pcore::check::broken(&w), None);
    let (after, meal) = (holdings::all(&w)[0].kg_sorts(&mm), &w.counts.record_meals[0]);
    assert!(after[OPEN] < 0.1 * before[OPEN], "{} kg open of {}", after[OPEN], before[OPEN]);
    assert!(after[SHUT] > 0.999 * rotted[SHUT], "{} kg shut lie, {} with nobody there", after[SHUT], rotted[SHUT]);
    // (One with no pile beside the same cover: its gut, not the cover, bounds what it digests.)
    let mut alone = testkit::small_world();
    testkit::cover(&mut alone, i, 0.5);
    place(&mut alone, at, 2, 0);
    next_month(&mut alone);
    pcore::step(&mut alone);
    let without = alone.counts.record_meals[0].digested;
    assert!(meal.hours > 0.0 && meal.digested > without, "{} s out, {} J, {without} J with no pile", meal.hours, meal.digested);
}

/// One that would walk stays where a pile lies that gives it more than it could carry along.
#[test]
fn a_record_with_a_good_pile_stays() {
    let mut walking = genes();
    walking[fauna::ROAM] = 3.9;
    let island = living_on(Rule::OpenLow, false, 16, 12);
    // (A cell one walks from with no pile.)
    let (mut w, at) = testkit::dry_lands(&island)
        .into_iter()
        .find_map(|i| {
            let mut w = island.clone();
            let at = middle(&w, i);
            place_as(&mut w, walking, at, 2, 0);
            // (It looks for another place only after a month there that brought too little.)
            pcore::step(&mut w);
            let mut tried = w.clone();
            pcore::step(&mut tried);
            (records(&w)[0].at == at && tried.life.plans()[0].to.is_some()).then_some((w, at))
        })
        .expect("a cell the record walks from");
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = p.mm(&w.chem);
    let mut mol = [0.0; NP];
    (mol[FUEL], mol[MATTER]) = (2000.0 / mm[FUEL], 2000.0 / mm[MATTER]);
    holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
    pcore::step(&mut w);
    assert_eq!(w.life.plans()[0].to, None, "the pile does not hold it");
}

#[test]
fn a_record_takes_its_holding_along_over_a_cells_edge() {
    let mut walking = genes();
    walking[fauna::ROAM] = 3.9;
    // A bundle no gut takes anything from.
    let mut mol = [0.0; NP];
    mol[SPLIT_CURB] = 20.0;
    let island = living_on(Rule::OpenLow, false, 16, 12);
    let off = |c: &usize| (middle(&island, *c)[0] - 2.0).hypot(middle(&island, *c)[1] - 2.0);
    let mut cells = testkit::dry_lands(&island);
    cells.sort_by(|a, b| off(a).total_cmp(&off(b)));
    // (The cell nearest the place the cut of the test strikes from which the record walks.)
    let (mut w, i, at) = cells
        .iter()
        .find_map(|&i| {
            let mut w = island.clone();
            let at = middle(&w, i);
            place_as(&mut w, walking, at, 2, 0);
            holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
            pcore::step(&mut w);
            let mut tried = w.clone();
            pcore::step(&mut tried);
            (records(&w)[0].at == at && tried.cell_under(records(&tried)[0].at) != i).then_some((w, i, at))
        })
        .expect("a cell the record walks from");
    // (One with more to take than is worth its weight stays.)
    let mut heavy = w.clone();
    heavy.cfg.phys.situated_load = 1e9;
    holding::lay(&mut heavy, at, mol.map(|a| 1e7 * a), [0.0; NP]).expect("a holding");
    pcore::step(&mut heavy);
    assert_eq!(heavy.life.plans()[0].to, None, "the load costs the walk nothing");
    let books = Books::now(&w);
    let before = holdings::all(&w);
    pcore::step(&mut w);
    let moved = records(&w)[0].at;
    assert!(w.cell_under(moved) != i, "the record stayed at {at:?}: {:?}", w.life.plans());
    let lies = holdings::all(&w);
    assert!(lies.len() == 1 && lies[0].at == moved && lies[0].id == before[0].id, "{lies:?} beside {moved:?}");
    assert_eq!(pcore::check::broken(&w), None);
    books.assert_kept(&w, 1e-9);
    let w = loaded(&w);
    assert_eq!(holdings::all(&w), lies);
    let mut w = w;
    let cells = w.mesh.cells().n();
    for stroke in 1..=2 {
        let make = w.draw_make(stroke);
        let act = Act::Ground { radius_m: 3000.0, height_m: 1500.0, stroke_m: (stroke - 1) as f64 * 1500.0, make };
        assert!(w.edit(&[Edit { place: [2.0, 2.0], act }])[0]);
    }
    w.settle();
    assert!(w.mesh.cells().n() > cells, "no cell was cut");
    assert_eq!(holdings::all(&w), lies);
    let radius_m = 4.0 * w.map.length(w.map.square_depth());
    assert!(w.edit(&[Edit { place: moved, act: Act::Impact { radius_m, depth_m: 30.0 } }])[0]);
    w.settle();
    assert!(records(&w).is_empty(), "the record did not die");
    assert_eq!(holdings::all(&w), lies);
    assert_eq!(pcore::check::broken(&w), None);
    books.assert_kept(&w, 1e-9);
}
