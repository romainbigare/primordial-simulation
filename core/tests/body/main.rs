//! The records of situated bodies in their places (laws.md 3b): fed from outside, as what they take from the cells will, with
//! takers beside them, over a cut of the cells, under a blast, and young left alone. The holdings lie beside them
//! (`holdings`), and what the records do with them (`piles`).

mod holdings;
mod piles;
mod site;
mod walking;

use pcore::body::{self, Each, Given, Intake, Intakes, Newcomers};
use pcore::edit::{Act, Edit};
use pcore::fauna::{self, Blow};
use pcore::life::{Parts, Situated, FUEL, MATTER, NP, SPLIT_CURB};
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
    // (It reaches down to the young sward of the testkit.)
    (genes[fauna::ENZYME], genes[fauna::REACH], genes[fauna::STRENGTH]) = (-8.0, -1.0, 1.0);
    // (They stand where they are put: a walk of a millimetre.)
    genes[fauna::ROAM] = -3.0;
    genes
}

/// A record of `adults` grown bodies and `young` young at `at`.
fn place(w: &mut World, at: [f64; 2], adults: u32, young: u32) -> u64 {
    place_as(w, genes(), at, adults, young)
}

/// `place`, of the genes `genes`.
fn place_as(w: &mut World, genes: [f32; fauna::NG], at: [f64; 2], adults: u32, young: u32) -> u64 {
    place_with_care(w, (genes, [1.0, 0.4]), at, adults, young)
}

/// `place`, of the genes and the care `of`.
fn place_with_care(w: &mut World, (genes, care): ([f32; fauna::NG], [f32; 2]), at: [f64; 2], adults: u32, young: u32) -> u64 {
    let kg = fauna::adult(&genes);
    let each = |kg: f64| Each { kg, store: STORE * kg };
    let young: Vec<(Each, u64)> = (0..young).map(|k| (each(CHILD_SHARE * kg), w.month().saturating_sub(k as u64))).collect();
    let who = Newcomers { at, genes, care, root: 6, adults: (adults, each(kg)), young: &young };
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

/// Each record takes a share over what its bodies must burn, half of the energy fuel and half body matter, booked from the
/// outside node into its cell's life, as a taking from the cells would leave it.
fn feed(w: &mut World) -> Intakes {
    feed_by(w, 1.3)
}

/// `feed`, each taking `times` what its bodies must burn.
fn feed_by(w: &mut World, times: f64) -> Intakes {
    let p = Parts::of(&w.chem).expect("life's parts");
    let frees = |k: usize, q: usize| {
        let per = w.chem.reactions[k].inputs.iter().find(|x| x.0 as usize == p.sub[q]).expect("a part burnt").1;
        -w.chem.dh(k) / per as f64
    };
    let joules = [frees(p.burn, FUEL), frees(w.chem.matter_roles().expect("matter burns").1, MATTER)];
    let mut intakes = Intakes::new();
    for i in 0..w.mesh.cells().n() {
        // (Young with no adult gather nothing.)
        for g in w.life.cell_at(i).situated.clone().iter().filter(|g| g.adults.n > 0.0) {
            let t = pcore::contract::place(w, i).t;
            let mut intake = Intake { hours: w.cfg.phys.busy * DAY, ..Default::default() };
            let given = Given { intake, cell: i, t, remains: 0.0, lying: 0.0 };
            let energy = times * body::needs(w, g, &given).burn;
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

/// Three years of the world's months, the records feeding themselves beside the takers, saved and read back half way.
/// New records come every half year: as the numbers stand, a group does not live on what it can gather.
fn three_years(threads: usize, chunks: u32, break_off: bool) -> World {
    pcore::par::on_threads(threads, || {
        let mut w = peopled();
        // (On land this even only one who judges it well finds a gain it can tell, and takes its load there.)
        w.cfg.phys.misjudge = 0.05;
        let usual = std::mem::replace(&mut w.cfg.chunks, chunks);
        let books = Books::now(&w);
        let months = 3 * w.cfg.months_per_year;
        let places: Vec<[f64; 2]> = records(&w).iter().step_by(2).map(|g| g.at).collect();
        let (mut eaten, mut moves, mut carried) = (0.0, 0, false);
        let mut roaming = genes();
        roaming[fauna::ROAM] = 3.9;
        // (Beside them others with a bundle no gut takes anything from, which goes along with them.)
        let beside: Vec<[f64; 2]> = places.iter().map(|at| [at[0] + 0.2, at[1]]).collect();
        let mut bundle = [0.0; NP];
        bundle[SPLIT_CURB] = 20.0;
        for m in 0..months {
            if m % 6 == 0 {
                places.iter().zip(&beside).for_each(|(&at, &other)| {
                    place_as(&mut w, roaming, at, 2, 1);
                    holdings::pile(&mut w, at);
                    place_as(&mut w, roaming, other, 2, 0);
                    // (Less than they can use: they eat it and go out for the rest.)
                    holdings::pile_of(&mut w, other, 1e-5);
                    pcore::life::holding::lay(&mut w, other, bundle, [0.0; NP]).expect("a bundle");
                });
            }
            pcore::step(&mut w);
            eaten += w.counts.record_meals.iter().map(|x| x.cover_kg + x.prey_kg).sum::<f64>();
            moves += w.life.plans().iter().filter(|x| x.to.is_some()).count();
            let laid = |at: &[f64; 2]| places.contains(at) || beside.contains(at);
            carried |= holdings::all(&w).iter().any(|h| !laid(&h.at));
            assert_eq!(pcore::check::broken(&w), None, "month {m}");
            if break_off && m == months / 2 {
                w = loaded(&w);
            }
        }
        books.assert_kept(&w, 1e-9);
        w.cfg.chunks = usual;
        assert!(eaten > 0.0 && moves > 0, "{eaten} kg eaten, {moves} moves");
        assert!(carried, "no holding was taken along");
        w
    })
}

#[test]
fn records_that_feed_themselves_keep_the_books_the_same_on_any_threads_and_through_a_save() {
    let chunks = pcore::Config::default().chunks;
    let one = three_years(1, chunks, false);
    assert!((0..one.mesh.cells().n()).any(|i| one.life.cell_at(i).fauna.any()), "no taker lives");
    assert!(saved(&one) == saved(&three_years(4, chunks, false)), "4 threads changed the world");
    assert!(saved(&one) == saved(&three_years(4, 1, false)), "one chunk changed the world");
    assert!(saved(&one) == saved(&three_years(1, chunks, true)), "a save and load changed the world");
}

/// Two records on one cell with the same effort, of 2 and of 4 adults, get shares of what grows there in that ratio, whichever
/// has the lower number, with takers eating beside them.
#[test]
fn records_share_what_a_cell_offers_by_their_adults() {
    for adults in [[2, 4], [4, 2]] {
        let mut w = living(16, 12);
        // (Both go to the best place they know, so they stay together.)
        w.cfg.phys.misjudge = 0.0;
        let i = testkit::dry_lands(&w)[0];
        takers(&mut w, i, 0, (30.0, 0.2));
        let at = middle(&w, i);
        let ids = adults.map(|n| place(&mut w, at, n, 0));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        assert_eq!(pcore::check::broken(&w), None);
        let ate = |id: u64| w.counts.record_meals.iter().find(|x| x.id == id).expect("a meal").cover_kg;
        let (a, b) = (ate(ids[0]), ate(ids[1]));
        assert!(a > 0.0 && (b / a - adults[1] as f64 / adults[0] as f64).abs() < 1e-9, "{a} kg and {b} kg to {adults:?} adults");
    }
}

/// A record on a cell with no liquid fetches it from a cell that has some, and pays the walk; with none anywhere its
/// members die of the lack.
#[test]
fn a_dry_place_drinks_from_the_next_cell_or_dies_of_the_lack() {
    let mut w = living(16, 12);
    next_month(&mut w);
    pcore::contract::ways_to_liquid(&mut w);
    let dry = testkit::dry_lands(&w)
        .into_iter()
        .find(|&i| pcore::contract::open_liquid(&w, i) == 0.0 && pcore::contract::to_liquid(&w, i, 1.0).0.is_finite())
        .expect("a dry cell by liquid");
    let at = middle(&w, dry);
    place(&mut w, at, 4, 0);
    let books = Books::now(&w);
    // (A copy holds no ways to liquid: nothing is in reach of it.)
    let mut none = w.clone();
    pcore::month_start(&mut none);
    let lived = |w: &mut World| {
        let intakes = feed(w);
        body::live(w, &intakes);
        let meal = w.counts.record_meals.pop().expect("a meal");
        (meal.died[pcore::life::LACK as usize], meal.due)
    };
    let (near, far) = (lived(&mut w), lived(&mut none));
    assert!(near.0 == 0.0 && far.0 > 0.0, "died of the lack: {} by the liquid, {} with none", near.0, far.0);
    assert!(near.1 > far.1, "the walk to the liquid costs nothing");
    books.assert_kept(&w, 1e-9);
    assert_eq!(pcore::check::broken(&w), None);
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

/// Ground raised in the open low ground cuts its cells: each record stands and each holding lies on the new cell under
/// its place, and nothing of any is lost.
#[test]
fn a_cut_keeps_each_record_on_the_cell_under_its_place() {
    let mut w = living_on(Rule::OpenLow, false, 16, 12);
    for at in [[1.2, 1.2], [1.8, 2.6], [2.9, 1.4], [8.3, 8.7]] {
        place(&mut w, at, 2, 1);
        holdings::pile(&mut w, at);
    }
    let piles = holdings::all(&w);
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
    assert_eq!(holdings::all(&w), piles);
    assert_eq!(pcore::check::broken(&w), None, "a record or a holding off its cell");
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

/// Young left with no adult go to the nearest record that has one, within a day's walk, and stay a record of their own
/// line; not to a farther one, and none out of reach. Fed there, they are one of who fed them; where its care for the
/// young is none, they are fed nothing and stay alone.
#[test]
fn young_left_alone_go_to_the_nearest_within_a_days_walk_and_join_who_feeds_them() {
    for care in [[1.0, 0.4], [0.0, 0.4]] {
        let mut w = living(32, 12);
        let side = w.map.length(w.map.square_depth());
        let cells = testkit::dry_lands(&w);
        // Two places farther apart than a young walks and comes back in a day.
        let (i, far) = cells
            .iter()
            .flat_map(|&i| cells.iter().map(move |&j| (i, j)))
            .find(|&(i, j)| (middle(&w, i)[0] - middle(&w, j)[0]).abs() * side > 40e3)
            .expect("two cells far apart");
        let [x, y] = middle(&w, i);
        let alone = place(&mut w, [x, y], 0, 2);
        let off = middle(&w, far);
        let beyond = place(&mut w, off, 0, 2);
        let farther = place(&mut w, [x - 0.3, y], 2, 0);
        let near = place_with_care(&mut w, (genes(), care), [x + 0.2, y], 2, 0);
        let books = Books::now(&w);
        let month = |w: &mut World| {
            next_month(w);
            let intakes = feed_by(w, 3.0);
            w.counts.record_gifts.clear();
            w.counts.record_meals.clear();
            body::live(w, &intakes);
        };
        month(&mut w);
        let all = records(&w);
        let ids: Vec<u64> = all.iter().map(|g| g.id).collect();
        assert_eq!(ids, [alone, beyond, farther, near], "each stays a record of its own");
        assert_eq!((all[0].at, all[0].line), (all[3].at, alone), "the young did not go to the near record");
        assert_eq!(all[1].at, off, "young beyond a day's walk stay where they are");
        // (In the next month they are fed where they stand; unfed they may not live it.)
        month(&mut w);
        let fed = w.counts.record_gifts.iter().any(|g| g.from == near && g.to == alone);
        assert_eq!(fed, care[0] > 0.0, "care {care:?}: {:?}", w.counts.record_gifts);
        let all = records(&w);
        let young = all.iter().find(|g| g.id == near).expect("the near record").young.len();
        assert_eq!(young, if fed { 2 } else { 0 }, "care {care:?}");
        assert!(!fed || all.iter().all(|g| g.id != alone), "fed, they are still a record of their own");
        books.assert_kept(&w, 1e-9);
        assert_eq!(pcore::check::broken(&w), None);
    }
}
