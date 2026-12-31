//! Prey eaters and what they use.

use crate::support::{a_hunt, could, eater, of, twin_neighbours, ENERGY, FED_KG, HUNTER_ROW, LUSH_KG, MANY, PREY_KG_M2, SMALL_PREY_ROW};
use pcore::fauna::{self, take, CROWD, FAITH, FORAGE, ROAM, WARM};
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// Living mass of prey a m² that holds more than the energy a hunter digests of lush cover (`LUSH_KG`) when its gut splits no walls (a
/// fifth of the cover's contents, `Physics::chewed`) and less than what a gut that splits them digests of it.
const PREY_ENERGY_KG: f64 = 5.0;

/// Hunters with prey to spare kill what they can use and no more (laws.md 3b, satiety; no overkill): 50 hunters of the 5 kg
/// kind with a month's store, in a cell of prey, kill as many members whether the cell holds one or ten times the prey: what they
/// kill is what they use.
#[test]
fn hunters_with_prey_to_spare_kill_what_they_use() {
    let killed = |prey_kg_m2: f64| a_hunt(SMALL_PREY_ROW, (1.0, prey_kg_m2));
    let (some, more) = (killed(PREY_KG_M2), killed(10.0 * PREY_KG_M2));
    println!("prey {:.0}: {:.0} eaten; prey {:.0}: {:.0} eaten", some.0, some.2, more.0, more.2);
    assert!(
        some.2 > 0.0 && (more.2 - some.2).abs() <= 0.02 * some.2,
        "{} eaten of {:.0} prey, {} of {:.0}",
        some.2,
        some.0,
        more.2,
        more.0
    );
}

/// A plant-eater takes no more than it can use (laws.md 3b, satiety): a slot of the 3 kg kind with its store full, on
/// plentiful cover, in a world where its members chew four times and eight times as fast, takes the same of it (what it
/// uses), and far less than the cover holds.
#[test]
fn a_plant_eater_with_cover_to_spare_takes_what_it_uses() {
    let taken = |chew: f64| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        testkit::cover(&mut w, i, FED_KG);
        (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
        w.cfg.phys.chew *= chew;
        let m = fauna::adult(&TAKER_KINDS[1].genes);
        let store = w.cfg.phys.store_most * m;
        let books = Books::now(&w);
        testkit::takers(&mut w, i, 1, (MANY, store));
        let cover = |w: &World| pcore::cover::per_m2(w, pcore::cover::Cover::kg)[i] + pcore::cover::lying(w)[i];
        let before = cover(&w);
        testkit::takers_month(&mut w, i);
        books.assert_kept(&w, 1e-9);
        (before, before - cover(&w))
    };
    let (four, eight) = (taken(4.0), taken(8.0));
    println!("chewing 4 times as fast it took {:.4e} kg/m2 of {:.3}; 8 times as fast {:.4e} kg/m2", four.1, four.0, eight.1);
    assert!(
        four.1 > 0.0 && four.1 < 0.5 * four.0 && (eight.1 - four.1).abs() <= 0.02 * four.1,
        "took {} of {} kg/m2, then {} kg/m2",
        four.1,
        four.0,
        eight.1
    );
}

/// The cover of the sward of the test below per m²: of leaves thick enough to stand the nights of the test's world, a kg of
/// living cover holds about 1.5 m² of capture area, so the sward of 7 m² to a m² of ground weighs about this.
const SWARD_KG: f64 = 2.0 * FED_KG;

/// Cover hides prey (laws.md 3b, concealment): on the cover of a cell of ground wet through its growing season (a sward
/// about a metre tall of 7 m² of capture area to each m² of ground), a hunter that sees 4 m of open ground finds, in a month
/// of stock that is more than it can find, far fewer members of a small kind (3 kg) than it does on bare ground,
/// and of a large kind (10 t, standing over the cover) a larger share of what it finds there.
#[test]
fn cover_hides_small_prey_from_a_hunter() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, SWARD_KG);
    low(&mut w, i);
    let crowns = pcore::contract::leaf_by_crown(&w, i, w.life.cell_at(i));
    // The capture area per m³ over the height of a member of mass `m` kg: where the cover hides it (`take::Prey::screen`).
    let screen = |m: f64| {
        let height = (m / w.cfg.phys.rho_body).cbrt();
        pcore::contract::leafage(&crowns, (0.0, height), 0.0) / height
    };
    let (area, days, stock) = (4e6, 30.0, 1e4);
    let found = |screen: f64| {
        let layers = take::Forage {
            prey: &[Some(1)],
            screen: &[screen],
            stock: &[stock],
            breaking: &[3e3],
            energy: &[ENERGY],
            matter: &[0.0],
            walls: &[0.0],
            per_wall: 0.0,
            chewed: 0.0,
            opened: 0.5,
        };
        let (hunter, prey) =
            (take::Eater { hunt: 5.0, sight: 4.0, ..eater(1.0, (0.0, 43_200.0, 30.0), 1) }, eater(1.0, (0.0, 43_200.0, 30.0), 1));
        take::scheme(&[hunter, prey], &layers, area, days).0[0][0]
    };
    let (open, small, large) = (found(0.0), found(screen(3.0)), found(screen(1e4)));
    println!("capture area a m³: {:.1} over a 3 kg member, {:.1} over a 10 t one; found on bare ground {open:.1} kg, small {small:.2} kg, large {large:.2} kg", screen(3.0), screen(1e4));
    assert!(open > 0.0 && small < 0.1 * open, "a small kind: {small} kg found in cover, {open} kg on bare ground");
    assert!(large > 2.0 * small && large < open, "a large kind: {large} kg found in cover, a small one {small}, {open} kg on bare ground");
}

/// Prey are found only while they are out (laws.md 3b): a hunter meets the members of a prey layer at its search rate over
/// the share of their working time they are out feeding. Members that feed on a layer of cover (the second eater, over
/// 1 kg of layer 0 in 43,200 s of work) and may digest only a quarter of what they would, are out a quarter of their
/// working time, and a hunter that finds far less than the stock takes a quarter of the members it takes of the same
/// members out all the time.
#[test]
fn prey_are_found_only_while_they_are_out() {
    let (area, days) = (4e6, 30.0);
    let (stock, breaking, energy) = ([1e3, 1e4], [3e3, 3e3], [ENERGY, ENERGY]);
    let layers = take::Forage {
        prey: &[None, Some(1)],
        screen: &[0.0, 0.0],
        stock: &stock,
        breaking: &breaking,
        energy: &energy,
        matter: &[0.0, 0.0],
        walls: &[0.0, 0.0],
        per_wall: 0.0,
        chewed: 0.0,
        opened: 0.5,
    };
    let feeding = |most: f64| take::Eater { reach: vec![1.0, 0.0], usable: could(most), ..eater(1.0, (1e-4, 43_200.0, 30.0), 2) };
    let hunter = || take::Eater { hunt: 0.2, sight: 4.0, reach: vec![0.0, 1.0], ..eater(1.0, (0.0, 43_200.0, 30.0), 2) };
    let all_day = take::scheme(&[hunter(), feeding(f64::INFINITY)], &layers, area, days).0;
    let a_day = all_day[1][0] * ENERGY / days;
    let quarter = take::scheme(&[hunter(), feeding(a_day / 4.0)], &layers, area, days).0;
    let (open, shy) = (all_day[0][1], quarter[0][1]);
    println!(
        "members found {open:.3} kg out all the time, {shy:.3} kg out a quarter of it (the eater digests {:.3e} of {a_day:.3e} J a day)",
        quarter[1][0] * ENERGY / days
    );
    assert!(open > 0.0 && open < 0.1 * stock[1], "the hunter found {open} of {} kg", stock[1]);
    assert!((shy / open - 0.25).abs() < 0.02, "found {shy} kg of prey out a quarter of the time, {open} kg of prey out all of it");
}

/// The steps of a gene walk unbiased about the start, so a plant-eater (strength -0.5, none) does not creep up into a
/// grip: after 5,000 generations of 200 lines of descent few have a strength over 0 and the mean strength read from them (the most of it and 0) is small; a hunter (1.5) stays a
/// hunter.
#[test]
fn a_kind_of_no_strength_does_not_drift_into_a_grip() {
    let size = 0.063;
    let mut r = pcore::rng::Rng::new(1, 1, 1, pcore::rng::Purpose::Fauna);
    let mut descent = |kind: usize| {
        let mut lines = vec![TAKER_KINDS[kind].genes; 200];
        for _ in 0..5000 {
            lines.iter_mut().for_each(|g| *g = pcore::life::kin::mutate(g, &fauna::RANGE, size, &mut r));
        }
        lines.iter().map(|g| g[fauna::STRENGTH]).collect::<Vec<f32>>()
    };
    let (grazers, hunters) = (descent(3), descent(6));
    let strong = grazers.iter().filter(|&&s| s > 0.0).count() as f64 / grazers.len() as f64;
    let mean = grazers.iter().map(|&s| s.max(0.0) as f64).sum::<f64>() / grazers.len() as f64;
    println!("{:.1}% of the plant-eaters' lines over 0, their mean strength {mean:.4}", 100.0 * strong);
    assert!(strong < 0.05, "{strong} of the lines of a plant-eater have a strength over 0 after 5000 generations");
    assert!(mean < 0.01, "the plant-eaters' mean strength after 5000 generations is {mean}");
    assert!(hunters.iter().all(|&s| s > 0.5), "a hunter's strength after 5000 generations: {hunters:?}");
}

/// A kill takes a time (laws.md 3b, Holling 1959): a hunter that meets prey without limit (a search that finds far more than
/// it can handle) kills a member every `take::kill_time` s of its working time at most, so it takes fewer kg of the same
/// stock as the members get smaller (the time is per member, the same stock is more members), and a large hunter
/// kills more members of the same prey than a small one.
#[test]
fn a_kill_takes_a_time() {
    let ph = pcore::Config::default().phys;
    let (area, days, stock, busy) = (4e6, 30.0, 1e6, 43_200.0);
    let kills = |m_hunter: f64, m_prey: f64| {
        let kill = take::kill_time(&ph, m_hunter, m_prey) / m_prey;
        let layers = take::Forage {
            prey: &[Some(1)],
            screen: &[0.0],
            stock: &[stock],
            breaking: &[1.0],
            energy: &[ENERGY],
            matter: &[0.0],
            walls: &[0.0],
            per_wall: 0.0,
            chewed: 0.0,
            opened: 0.5,
        };
        let hunter = take::Eater { hunt: 1e6, sight: 1e3, kill: vec![kill], ..eater(1.0, (0.0, busy, 1e9), 1) };
        take::scheme(&[hunter, eater(1.0, (0.0, busy, 30.0), 1)], &layers, area, days).0[0][0] / m_prey
    };
    let limit = |m_hunter: f64, m_prey: f64| busy * days / take::kill_time(&ph, m_hunter, m_prey);
    let (large, small) = (kills(60.0, 60.0), kills(60.0, 0.03));
    println!(
        "a 60 kg hunter kills {large:.0} members of 60 kg, {small:.0} of 30 g in a month (at most {:.0} and {:.0})",
        limit(60.0, 60.0),
        limit(60.0, 0.03)
    );
    for (h, p, k) in [(60.0, 60.0, large), (60.0, 0.03, small), (5.0, 3.0, kills(5.0, 3.0))] {
        assert!(k <= limit(h, p) * 1.0001 && k > 0.9 * limit(h, p), "{k} kills of {p} kg by {h} kg; the most is {}", limit(h, p));
    }
    assert!(small * 0.03 < 0.05 * large * 60.0, "{} kg of small members against {} kg of large ones", small * 0.03, large * 60.0);
    assert!(kills(60.0, 3.0) > kills(5.0, 3.0), "a large hunter kills more 3 kg members a month than a small one");
}

/// Plants of the lush cover and the sward of the tests below per m²: many small ones, so its crown lies low where a hunter reaches it.
const LUSH_PLANTS_M2: f64 = 500.0;

/// The plants of the cover of cell `i` set as `LUSH_PLANTS_M2` of one size (the slot's plants left by the world's
/// months before differ with every law of the cover, and with them the height a hunter reaches).
fn low(w: &mut World, i: usize) {
    let p = pcore::cover::Parts::of(&w.chem).expect("cover parts");
    let mm = p.mm(&w.chem);
    let (c, land) = (w.life.cover(i), pcore::contract::land(w, i));
    let built: f64 = c.held().map(|x| c.built(&mm, x)).sum();
    assert!(pcore::cover::set_plants(w, i, worldgen::life::LIGHT_ROW as u32, &[(LUSH_PLANTS_M2 * land, built)]), "the lush slot");
}

/// A taker senses the energy it can digest (laws.md 3b, movement): hunters of the 5 kg kind that weigh forage alone
/// (`FORAGE` 4), in the mildest cell, with lush cover in one cell beside it and prey in an equal cell the same way off, end
/// the month in the cell of prey when their guts split no walls (a kg of leaves gives them only what chewing frees, a kg of
/// prey all of it), and in the cell of cover when their guts split walls fast enough to live on it.
#[test]
fn a_hunter_walks_toward_what_it_can_digest() {
    let shares = |enzyme: f32| {
        let mut w = testkit::living(8, 12);
        let (i, lush, prey) = twin_neighbours(&w);
        testkit::cover(&mut w, lush, LUSH_KG);
        low(&mut w, lush);
        let m_prey = fauna::adult(&TAKER_KINDS[SMALL_PREY_ROW].genes);
        let members = PREY_ENERGY_KG * pcore::contract::land(&w, prey) / m_prey;
        testkit::takers(&mut w, prey, SMALL_PREY_ROW, (members, 0.1 * m_prey));
        let mut genes = TAKER_KINDS[HUNTER_ROW].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH], genes[ROAM], genes[fauna::ENZYME]) = (4.0, 0.0, 0.0, 0.0, 3.3, enzyme);
        assert!(fauna::introduce(&mut w, i, (genes, HUNTER_ROW as u32), (MANY, 0.1 * fauna::adult(&genes))));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let hunters =
            |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == HUNTER_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        (hunters(prey), hunters(lush))
    };
    let ((no_gut_prey, no_gut_lush), (gut_prey, gut_lush)) = (shares(-9.0), shares(-4.0));
    println!("hunters that split no walls: {no_gut_prey:.0} in the cell of prey, {no_gut_lush:.0} in the cell of cover; with a gut that splits them {gut_prey:.0} and {gut_lush:.0}");
    assert!(no_gut_prey > 4.0 * no_gut_lush, "hunters with no gut: {no_gut_prey} in the cell of prey, {no_gut_lush} in the cell of cover");
    assert!(gut_lush > 4.0 * gut_prey, "hunters with a gut: {gut_prey} in the cell of prey, {gut_lush} in the cell of cover");
}

/// A member gives up its range as its store empties (laws.md 3b, movement; Charnov 1976): a 3 kg kind that weighs forage
/// and keeps to its range (`FAITH` 4), in the mildest cell, beside a cell of lush cover, ends the month mostly where it
/// began when its store is full, and leaves it for the cover in far greater share when its store is empty.
#[test]
fn an_empty_member_gives_up_its_range() {
    let stays = |fullness: f64| {
        let mut w = testkit::living(8, 12);
        let (i, lush, _) = twin_neighbours(&w);
        testkit::cover(&mut w, lush, LUSH_KG);
        let mut genes = TAKER_KINDS[SMALL_PREY_ROW].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH], genes[ROAM], genes[fauna::FEAR]) = (1.0, 0.0, 0.0, 4.0, 3.3, 0.0);
        let store = fullness * w.cfg.phys.store_most * fauna::adult(&genes);
        assert!(fauna::introduce(&mut w, i, (genes, SMALL_PREY_ROW as u32), (MANY, store)));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let members =
            |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == SMALL_PREY_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        let all: f64 = (0..w.mesh.cells().n()).map(members).sum();
        members(i) / all
    };
    let (full, empty) = (stays(1.0), stays(0.0));
    println!("share of the members that stay in their cell: {full:.2} with a full store, {empty:.2} with an empty one");
    assert!(full > 0.5 && empty < 0.5 * full, "{full} of the members stay with a full store, {empty} with an empty one");
}
