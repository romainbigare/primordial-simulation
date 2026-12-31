//! Takers that walk toward forage and keep to their range.

use crate::support::{burnt_a_day, of, per_kg, start, COLD_ROW, FED_KG, MANY};
use pcore::fauna::{self, CROWD, FAITH, FORAGE, ROAM, STORE, WARM};
use pcore::life::Parts;
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// The months of upkeep a store holds for the test of the walk's pay: the month's upkeep and the work of a walk with room.
const WALK_STORE_MONTHS: f64 = 1.1;

/// How far a kind walks is its `ROAM` gene (laws.md 3b): a 30 g kind (a spread of 17 m a month, no step to a cell 2 km
/// off is tried) keeps every member in its cell, and the same kind given the spread of a 400 kg kind (2 km) has members
/// in other cells after a month.
#[test]
fn a_small_range_keeps_a_kind_in_its_cell() {
    let cells_held = |roam: f32| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        let mut genes = TAKER_KINDS[0].genes;
        (genes[ROAM], genes[FAITH]) = (roam, 0.0);
        assert!(fauna::introduce(&mut w, i, (genes, 0), (MANY, 0.1 * fauna::adult(&genes))));
        pcore::step(&mut w);
        (0..w.mesh.cells().n()).filter(|&k| of(&w, k).any()).count()
    };
    let (small, large) = (cells_held(TAKER_KINDS[0].genes[ROAM]), cells_held(TAKER_KINDS[3].genes[ROAM]));
    println!("cells held after a month: {small} of the kind's own spread, {large} at the spread of a big kind");
    assert!(small == 1 && large > 1, "{small} cells held at a spread of 17 m, {large} at 2 km");
}

/// The walk is paid (laws.md 3b): a kind that has a month's upkeep and a little over in store, with no forage, burns its
/// store for the walk as for any work: the store of the takers after a month falls by `c_move` (m / `move_ref`)^`move_exp`
/// J per kg and m of the living kg m walked (`Counters::takers_moved`) over what a kg of store frees burnt, more than it
/// does where the same members stand still, to a few parts in a hundred (the wear of walkers differs a little).
#[test]
fn the_walk_is_paid_from_the_store() {
    let (w0, i) = start();
    let (t, days) = (pcore::contract::place(&w0, i).t, w0.cfg.days_per_month as f64);
    let (m, ph) = (fauna::adult(&TAKER_KINDS[COLD_ROW].genes), &w0.cfg.phys);
    let store = WALK_STORE_MONTHS * burnt_a_day(&w0, COLD_ROW, m, t) * days / per_kg(&w0);
    assert!(store <= ph.store_most * m, "a store of {store} kg is over the most a member stores");
    let month = |roam: f32| {
        let mut w = w0.clone();
        let books = Books::now(&w);
        let mut genes = TAKER_KINDS[COLD_ROW].genes;
        (genes[ROAM], genes[FAITH]) = (roam, 0.0);
        assert!(fauna::introduce(&mut w, i, (genes, COLD_ROW as u32), (MANY, store)));
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let kept: f64 = (0..w.mesh.cells().n()).map(|k| of(&w, k).groups.iter().map(|g| g.mol[STORE]).sum::<f64>()).sum();
        (
            kept * w.chem.subs[Parts::of(&w.chem).expect("life's parts").sub[pcore::life::FUEL]].molar_mass,
            w.counts.takers_moved,
            w.counts.takers_died[pcore::life::SPENT as usize],
        )
    };
    let ((still, none, unpaid_still), (walked, moved, unpaid_walked)) = (month(0.0), month(TAKER_KINDS[3].genes[ROAM]));
    let work = moved[1] * ph.c_move * (m / ph.move_ref).powf(ph.move_exp);
    let law = work / per_kg(&w0);
    println!("still: {still:.4e} kg of store; walked {:.3e} kg m, {work:.3e} J: {walked:.4e} kg of store, {:.4e} kg less, the law says {law:.4e}", moved[1], still - walked);
    assert!(
        none == [0.0; 2] && unpaid_still == 0.0 && unpaid_walked == 0.0 && moved[1] > 0.0,
        "{none:?} {moved:?} {unpaid_still} {unpaid_walked}"
    );
    assert!((still - walked - law).abs() <= 0.02 * law, "the store fell by {} kg more for the walk, the law says {law}", still - walked);
}

/// A member keeps to its range by `FAITH` (laws.md 3b) while its store is full: the 400 kg kind, which spreads over a cell and its neighbours
/// in a month, sends half its members or more to other cells at `FAITH` 0, and a few in a hundred at `FAITH` 4: the
/// worth of its own cell is raised by the weight at every hop, so a cell beats it only by that much more.
#[test]
fn faith_keeps_members_in_their_range() {
    let sent = |faith: f32| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        let mut genes = TAKER_KINDS[3].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH]) = (0.0, 0.0, 0.0, faith);
        let full = w.cfg.phys.store_most * fauna::adult(&genes);
        assert!(fauna::introduce(&mut w, i, (genes, 3), (MANY, full)));
        pcore::step(&mut w);
        w.counts.takers_moved[0] / MANY
    };
    let (free, kept) = (sent(0.0), sent(TAKER_KINDS[3].genes[FAITH]));
    println!(
        "share of the members sent to other cells in a month: {free:.3} at faith 0, {kept:.3} at faith {}",
        TAKER_KINDS[3].genes[FAITH]
    );
    assert!(free > 0.5 && kept < 0.1 * free, "{free} sent at faith 0, {kept} at the kind's faith");
}

/// What would cross to a cell a kind cannot enter stays (laws.md 3b): a kind with no taste in a land cell beside the
/// open liquid sends the members the hops' shares give (`Level::spread`), the shares toward cells with no land staying
/// where they are, not shared among the other ways.
#[test]
fn a_coast_keeps_what_would_cross_it() {
    let w0 = testkit::living(16, 12);
    let cells = w0.mesh.cells();
    let land = |i: usize| pcore::contract::land(&w0, i) > 0.0;
    let i = (0..cells.n()).find(|&i| land(i) && cells.around(i).1.iter().any(|&j| !land(j as usize))).expect("a coast");
    let mut genes = TAKER_KINDS[3].genes;
    (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH]) = (0.0, 0.0, 0.0, 0.0);
    // The spreading of one of the four hops of a month, m²: its variance each way is a quarter of the month's.
    let d = 10f64.powf(2.0 * genes[ROAM] as f64) / 8.0;
    let mut members = vec![0.0; cells.n()];
    members[i] = 1.0;
    for _ in 0..4 {
        let mut next = vec![0.0; cells.n()];
        for a in (0..cells.n()).filter(|&a| members[a] > 0.0) {
            cells.spread(a, d, |c, _, share| next[if land(c as usize) { c as usize } else { a }] += members[a] * share);
        }
        members = next;
    }
    let mut w = w0.clone();
    w.life.env[i][1] = 1.0;
    let full = w.cfg.phys.store_most * fauna::adult(&genes);
    assert!(fauna::introduce(&mut w, i, (genes, 3), (MANY, full)));
    pcore::step(&mut w);
    let (sent, law) = (w.counts.takers_moved[0] / MANY, 1.0 - members[i]);
    println!("share sent from a coast cell: {sent:.4}, the hops' shares with the liquid's staying {law:.4}");
    assert!((sent - law).abs() < 0.02 * law, "{sent} sent, {law} by the shares");
}

/// A member that walks takes its kind's crowding with it (laws.md 3b): a lone slot, with every cell round it empty, finds
/// an empty cell as crowded as its own, so a weight on the crowd (`CROWD` -4) sends no more of its members away than no
/// weight does. The members start with a full store, so none starves in the month: what is sent is what walks (a hungry
/// member that dies in the month is not sent, and how many do depends on the cover of the month).
#[test]
fn a_walker_takes_its_crowd_along() {
    let sent = |crowd: f32| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        let mut genes = TAKER_KINDS[3].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH]) = (0.0, crowd, 0.0, 0.0);
        let full = w.cfg.phys.store_most * fauna::adult(&genes);
        assert!(fauna::introduce(&mut w, i, (genes, 3), (MANY, full)));
        pcore::step(&mut w);
        w.counts.takers_moved[0] / MANY
    };
    let (weighed, plain) = (sent(-4.0), sent(0.0));
    println!("share of the members sent away in a month: {weighed:.4} weighing the crowd, {plain:.4} not");
    assert!(plain > 0.5 && (weighed - plain).abs() < 1e-3 * plain, "{weighed} sent weighing the crowd, {plain} not");
}

/// The most a kind's members increase a year, e-folds, from few on rich ground: about M^-0.26 a year for a body of M kg
/// (Fenchel 1974; Hennemann 1983; the line's coefficient from memory). A mother's young cost her the growth of each from
/// nothing to the mass it feeds itself at (laws.md 3b), so her yearly young are limited by her rest, and the kinds grow
/// within a factor of three of the line, not by tens a year. The line is that of members of all ages: the founders are all
/// adults, so the first year, in which they bear their first young, is let pass and the second is measured.
#[test]
fn few_members_on_rich_ground_grow_near_the_line_of_the_most() {
    for row in [1usize, 2, 3] {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        testkit::cover(&mut w, i, FED_KG);
        (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
        let m = fauna::adult(&TAKER_KINDS[row].genes);
        testkit::takers(&mut w, i, row, (200.0, 0.1 * m));
        let members = |w: &World| fauna::sums(w)[row][0];
        let mut year = || {
            (0..12).for_each(|_| pcore::step(&mut w));
            members(&w)
        };
        let (before, after) = (year(), year());
        let grew = (after / before).ln();
        let line = m.powf(-0.26);
        println!("a kind of {m:.1} kg: {before:.0} members -> {after:.0} in a year, {grew:.2} a year, the line {line:.2}");
        assert!(grew > line / 3.0 && grew < 3.0 * line, "a kind of {m:.1} kg grew {grew:.2} a year, the line is {line:.2}");
    }
}
