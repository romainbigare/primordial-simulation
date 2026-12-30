//! The records of situated bodies in their places (laws.md 3b): fed from outside, as what they take from the cells will, with
//! takers beside them, over a cut of the cells, under a blast, and young left alone.

use pcore::body::{self, Each, Given, Intake, Intakes, Newcomers};
use pcore::edit::{Act, Edit};
use pcore::fauna::{self, Blow};
use pcore::life::{Parts, Situated, FUEL, MATTER, NP};
use pcore::space::cells::Rule;
use pcore::units::DAY;
use pcore::World;
use std::sync::Arc;
use worldgen::testkit::{self, living, living_on, takers, Books};

/// What a young is of a grown body's mass, and the fuel a body holds per kg of it.
const CHILD_SHARE: f64 = 0.5;
const STORE: f64 = 0.3;

/// The middle of cell `i`, squares.
fn middle(w: &World, i: usize) -> [f64; 2] {
    let [west, north, east, south] = w.map.bounds(i);
    [(west + east) / 2.0, (north + south) / 2.0]
}

/// The genes of the trial's people: the large takers of prey of the starting kinds with a gut, a reach and a strength of
/// their own.
fn genes() -> [f32; fauna::NG] {
    let mut genes = worldgen::life::TAKER_KINDS[6].genes;
    (genes[fauna::ENZYME], genes[fauna::REACH], genes[fauna::STRENGTH]) = (-8.0, 0.0, 1.0);
    genes
}

/// A record of `adults` grown bodies and `young` young at `at`.
fn place(w: &mut World, at: [f64; 2], adults: u32, young: u32) -> u64 {
    let kg = fauna::adult(&genes());
    let each = |kg: f64| Each { kg, store: STORE * kg };
    let young: Vec<(Each, u64)> = (0..young).map(|k| (each(CHILD_SHARE * kg), w.month().saturating_sub(k as u64))).collect();
    let who = Newcomers { at, genes: genes(), root: 6, adults: (adults, each(kg)), young: &young };
    body::introduce(w, &who).expect("a record")
}

fn records(w: &World) -> Vec<Situated> {
    let mut all: Vec<Situated> = (0..w.mesh.cells().n()).flat_map(|i| w.life.cell_at(i).situated.clone()).collect();
    all.sort_by_key(|g| g.id);
    all
}

/// The world of a month from now, its places as they stand at its start.
fn next_month(w: &mut World) {
    w.time += w.cfg.calendar().month;
    pcore::month_start(w);
}

/// Each record takes 1.3 times what its bodies must burn, half of the energy fuel and half body matter, booked from the
/// outside node into its cell's life, as a taking from the cells would leave it.
fn feed(w: &mut World) -> Intakes {
    let p = Parts::of(&w.chem).expect("life's parts");
    let frees = |k: usize, q: usize| {
        let per = w.chem.reactions[k].inputs.iter().find(|x| x.0 as usize == p.sub[q]).expect("a part burnt").1;
        -w.chem.dh(k) / per as f64
    };
    let joules = [frees(p.burn, FUEL), frees(w.chem.matter_roles().expect("matter burns").1, MATTER)];
    let mut intakes = Intakes::new();
    for i in 0..w.mesh.cells().n() {
        for g in w.life.cell_at(i).situated.clone() {
            let t = pcore::contract::place(w, i).t;
            let mut intake = Intake { hours: w.cfg.phys.busy * DAY, ..Default::default() };
            let given = Given { intake, liquid: 0.0, t, remains: 0.0, lying: 0.0 };
            let energy = 1.3 * body::needs(w, &g, &given).burn;
            let mut took = [0.0; NP];
            (took[FUEL], took[MATTER]) = (0.5 * energy / joules[0], 0.5 * energy / joules[1]);
            let amounts: Vec<(usize, f64)> = (0..NP).map(|q| (p.sub[q], took[q])).filter(|x| x.1 > 0.0).collect();
            let sub: Vec<usize> = amounts.iter().map(|x| x.0).collect();
            let mol: Vec<f64> = amounts.iter().map(|x| x.1).collect();
            (intake.took, intake.heat) = (took, w.chem.heat_cap(&sub, &mol) * t);
            pcore::contract::placed(w, i, amounts, intake.heat);
            intakes.insert(g.id, intake);
        }
    }
    intakes
}

/// A month of the takers and the records, the records fed.
fn month(w: &mut World) {
    next_month(w);
    pcore::contract::ways_to_liquid(w);
    fauna::sense(w);
    for i in 0..w.mesh.cells().n() {
        if w.life.cell_at(i).fauna.any() {
            testkit::takers_month(w, i);
        }
    }
    fauna::deliver(w);
    let intakes = feed(w);
    body::live(w, &intakes, 0.0);
}

/// The island a year old with takers, and twelve records on six of its dry cells.
fn peopled() -> World {
    let mut w = living(16, 12);
    let cells: Vec<usize> = testkit::dry_lands(&w).into_iter().step_by(3).take(6).collect();
    assert_eq!(cells.len(), 6, "no six dry cells");
    for &i in &cells {
        takers(&mut w, i, 0, (30.0, 0.2));
        let at = middle(&w, i);
        place(&mut w, at, 2, 2);
        place(&mut w, at.map(|v| v + 0.1), 3, 0);
    }
    w
}

fn saved(w: &World) -> Vec<u8> {
    bincode::serialize(w).expect("a world serialises")
}

/// The world as a snapshot gives it back.
fn loaded(w: &World) -> World {
    let mut v: World = bincode::deserialize(&saved(w)).expect("the same layout");
    v.mesh = Arc::new(World::mesh_of(&v.map, &v.cfg));
    pcore::contract::stands(&mut v);
    v
}

/// Three years of months, saved and read back half way.
fn three_years(threads: usize, break_off: bool) -> World {
    pcore::par::on_threads(threads, || {
        let mut w = peopled();
        let books = Books::now(&w);
        let months = 3 * w.cfg.months_per_year;
        for m in 0..months {
            month(&mut w);
            assert_eq!(pcore::check::broken(&w), None, "month {m}");
            if break_off && m == months / 2 {
                w = loaded(&w);
            }
        }
        books.assert_kept(&w, 1e-9);
        w
    })
}

#[test]
fn records_and_takers_live_three_years_the_same_on_any_threads_and_through_a_save() {
    let one = three_years(1, false);
    let all = records(&one);
    let members: f64 = all.iter().map(Situated::members).sum();
    assert!(all.len() >= 12 && members > 42.0, "{} records of {members} members: nobody was born", all.len());
    assert!((0..one.mesh.cells().n()).any(|i| one.life.cell_at(i).fauna.any()), "no taker lives");
    assert!(saved(&one) == saved(&three_years(4, false)), "4 threads changed the world");
    assert!(saved(&one) == saved(&three_years(1, true)), "a save and load changed the world");
}

/// The world's own month runs the records (with nothing taken they burn their stores), and its books close.
#[test]
fn the_worlds_month_runs_the_records() {
    let mut w = peopled();
    let (books, before) = (Books::now(&w), records(&w));
    pcore::step(&mut w);
    assert_eq!(pcore::check::broken(&w), None);
    books.assert_kept(&w, 1e-9);
    assert!(records(&w)[0].amounts() != before[0].amounts(), "a record that did not live its month");
}

/// Ground raised in the open low ground cuts its cells: each record stands on the new cell under its place, and nothing
/// of any is lost.
#[test]
fn a_cut_keeps_each_record_on_the_cell_under_its_place() {
    let mut w = living_on(Rule::OpenLow, false, 16, 12);
    for at in [[1.2, 1.2], [1.8, 2.6], [2.9, 1.4], [8.3, 8.7]] {
        place(&mut w, at, 2, 1);
    }
    let (books, before, cells) = (Books::now(&w), records(&w), w.mesh.cells().n());
    for stroke in 1..=2 {
        let make = w.draw_make(stroke);
        let act = Act::Ground { radius_m: 3000.0, height_m: 1500.0, stroke_m: (stroke - 1) as f64 * 1500.0, make };
        assert!(w.edit(&[Edit { place: [2.0, 2.0], act }])[0]);
    }
    w.settle();
    assert!(w.mesh.cells().n() > cells, "no cell was cut");
    books.assert_kept(&w, 1e-9);
    assert_eq!(records(&w), before);
    assert_eq!(pcore::check::broken(&w), None, "a record off its cell");
}

/// A crater on one cell, or a heat that lights it, kills whole members of the records there, the books close, and records
/// far off lose none.
#[test]
fn a_blast_or_a_flame_kills_whole_members_of_its_cell_alone() {
    let mut w = living(8, 12);
    let dry = testkit::dry_lands(&w);
    let (near, far) = (dry[0], *dry.last().expect("dry land"));
    for i in [near, far] {
        let at = middle(&w, i);
        place(&mut w, at, 20, 20);
    }
    let at = middle(&w, near);
    let radius_m = 0.5 * w.map.length(w.map.square_depth());
    for act in [Act::Impact { radius_m, depth_m: 30.0 }, Act::Heat { radius_m, joules_m2: 1.0e8 }] {
        let mut w = w.clone();
        let (books, before) = (Books::now(&w), records(&w));
        assert!(w.edit(&[Edit { place: at, act: act.clone() }])[0]);
        w.settle();
        // (A heat lights the bed; its flame burns in the month.)
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        assert_eq!(pcore::check::broken(&w), None);
        let after = records(&w);
        let members = |x: &[Situated], id: u64| x.iter().find(|g| g.id == id).map_or(0.0, Situated::members);
        let (struck, spared) = (before[0].id, before[1].id);
        assert!(members(&after, struck) < members(&before, struck), "nobody died of {act:?}");
        assert_eq!(members(&after, struck).fract(), 0.0);
        assert_eq!(members(&after, spared), members(&before, spared), "a record far off lost members");
    }
}

/// What a harm returns names whom each record lost, and that is what is gone from it.
#[test]
fn a_harm_names_whom_each_record_lost() {
    let mut w = living(8, 12);
    let i = testkit::dry_lands(&w)[0];
    let at = middle(&w, i);
    place(&mut w, at, 8, 8);
    let p = Parts::of(&w.chem).expect("life's parts");
    let before = records(&w).remove(0);
    let (mut takers, mut held) = (Default::default(), vec![before.clone()]);
    let blow = Blow::on(&w, i, pcore::life::BROKEN, 1);
    let dead = fauna::slay(&w.chem, &p, &w.cfg.phys, (&mut takers, &mut held), &blow, |_, _| 0.5);
    let lost = &dead.records[0];
    assert_eq!(lost.id, before.id);
    assert_eq!(lost.adults, (before.adults.n - held[0].adults.n) as u32);
    let mut born: Vec<u64> = held[0].young.iter().map(|y| y.born).chain(lost.young.iter().copied()).collect();
    born.sort_unstable();
    assert_eq!(born, before.young.iter().map(|y| y.born).collect::<Vec<_>>());
    assert_eq!(dead.all(), before.members() - held[0].members());
}

/// Young left with no adult join the nearest record that has one, within reach, and take its line; not a farther one, and
/// none out of reach.
#[test]
fn young_left_alone_join_the_nearest_within_reach() {
    let mut w = living(8, 12);
    let i = testkit::dry_lands(&w)[0];
    let [x, y] = middle(&w, i);
    let side = w.map.length(w.map.square_depth());
    let alone = place(&mut w, [x, y], 0, 2);
    let farther = place(&mut w, [x - 0.3, y], 2, 0);
    let near = place(&mut w, [x + 0.2, y], 2, 0);
    let books = Books::now(&w);
    next_month(&mut w);
    let mut short = w.clone();
    pcore::flow::ensure(&mut short);
    let intakes = feed(&mut short);
    body::live(&mut short, &intakes, 0.1 * side);
    assert_eq!(records(&short).len(), 3, "young joined beyond their reach");
    let intakes = feed(&mut w);
    body::live(&mut w, &intakes, side);
    let all = records(&w);
    assert_eq!(all.iter().map(|g| g.id).collect::<Vec<_>>(), [farther, near]);
    assert!(all[1].young.len() == 2 && all[0].young.is_empty(), "the young joined the farther record");
    assert_eq!(all[1].line, near);
    assert!(all.iter().all(|g| g.id != alone));
    books.assert_kept(&w, 1e-9);
    assert_eq!(pcore::check::broken(&w), None);
}
