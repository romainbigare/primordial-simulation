//! Dissolved minerals dead matter and the ground.

use crate::support::cfg;
use pcore::change::{self, Reactor};
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::units::DAY;
use worldgen::testkit::{
    hold_ground, in_all, loose_volume, node_totals, open_air, put, set_amount, start, Books, FIX_GAS, FRAME, LIQUID, MATTER, MINERAL,
    OPEN_CAP,
};

/// Dead matter gives its mineral back: in the open at 290 K it rots (0.2 a year, its litter constant) and every mol
/// that goes leaves three of the fixed gas's mineral and none of the gas; burning hot (1000 K) the mineral it leaves
/// breaks down as it is made, and most of the fixed gas's element goes to the air as the gas. Elements and energy are
/// kept exactly.
#[test]
fn rotting_gives_the_minerals_back_and_burning_hot_gives_the_gas_to_the_air() {
    let (chem, init) = worldgen::chemistry0();
    let mut rc = Reactor::new(&chem, &cfg());
    let mut run = |t: f64, secs: f64| {
        let (mut n, mut gas, mut e) = open_air(&chem, &init, t);
        n[MATTER] = 1000.0;
        let (el0, en0) = node_totals(&chem, &n, &gas, e);
        let gas0 = gas.clone();
        // (A product waits for the next call to react further: the mineral breaks down in the calls after the one that makes it.)
        for _ in 0..3 {
            rc.react(&chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, secs / 3.0);
        }
        let (el1, en1) = node_totals(&chem, &n, &gas, e);
        for j in 0..chem.n_elements {
            assert!((el1[j] - el0[j]).abs() <= 1e-9 * el0[j].max(1.0), "element {j}: {} -> {}", el0[j], el1[j]);
        }
        assert!((en1 - en0).abs() <= 1e-9 * en0.abs(), "energy {en0} -> {en1}");
        // The slow organic matter keeps the fixed element of what rots into it: three of the mineral each (reaction 15).
        let slow: f64 = (0..chem.ns()).filter(|&k| chem.subs[k].bound).map(|k| n[k]).sum();
        (1000.0 - n[MATTER], n[MINERAL] + 3.0 * slow, gas[FIX_GAS] - gas0[FIX_GAS])
    };
    let (lost, back, gas) = run(290.0, 365.0 * DAY);
    println!("a year at 290 K: {lost:.2} mol of matter rotted, {back:.2} mol of the mineral back, {gas:.4} mol of the gas");
    // Reactions 7 and 14 together: 0.26 a year bare. What becomes the slow organic matter keeps its fixed element.
    assert!(lost > 215.0 && lost < 255.0, "{lost}");
    assert!((back / (3.0 * lost) - 1.0).abs() < 1e-6 && gas.abs() < 1e-6 * lost, "mineral {back}, gas {gas}");
    let (lost, back, gas) = run(1000.0, 1e5);
    println!("hot, 1000 K: {lost:.1} mol of matter burned, {back:.1} mol of the mineral, {gas:.1} mol of the gas");
    assert!(lost > 990.0, "{lost}");
    assert!(gas > 0.8 * 3.0 * lost && back < 0.2 * 3.0 * lost, "mineral {back}, gas {gas} for {lost} mol of matter");
}

/// Dead matter on the ground returns its mineral to the ground: in a world with no body, a year, the matter that went
/// is in the fixed gas's mineral three for one, or in the slow organic matter it rots into, which holds as much (the
/// mineral dissolves and runs with the liquid: it is counted over the whole ground), more than the same world without
/// the matter makes (the open air fixes next to nothing); elements and energy are kept.
#[test]
fn dead_matter_on_the_ground_returns_the_minerals_to_the_ground() {
    let (mut w, i) = start();
    let per = w.chem.minerals()[0].1;
    let slow = (0..w.chem.ns()).find(|&k| w.chem.subs[k].bound).expect("the slow organic matter");
    let held = |w: &pcore::World| in_all(w, MINERAL) + per * in_all(w, slow);
    // The same world with nothing on the ground: what the open makes of the mineral in a year.
    let mut twin = w.clone();
    let bare = held(&twin);
    for _ in 0..12 {
        pcore::step(&mut twin);
    }
    let bare = held(&twin) - bare;
    put(&mut w, MATTER, i, 1e8);
    let books = Books::now(&w);
    let (m_before, n_before) = (in_all(&w, MATTER), held(&w));
    for _ in 0..12 {
        pcore::step(&mut w);
    }
    let (lost, gained) = (m_before - in_all(&w, MATTER), held(&w) - n_before - bare);
    assert!(bare >= 0.0 && bare < 1e-3 * lost, "the open fixed {bare} mol in a year");
    println!("a year on the ground: {lost:.0} of {m_before:.0} mol of matter rotted, {gained:.0} mol of the mineral back");
    assert!(lost > 0.02 * m_before, "it did not rot: {lost}");
    assert!((gained / (per * lost) - 1.0).abs() < 1e-4, "the mineral {gained} for the matter {lost}");
    books.assert_kept(&w, 1e-9);
}

/// Dead frame on land rots at its litter constant through the world's own steps of Change, its sleep and all: a land
/// cell held at 290 K with no life, its pores at field capacity, with 5 kg/m² of frame, loses 15% to 35% of it in a
/// year (1 - e^-0.27 = 24%, Olson 1963); the same cell dry loses under 5%.
#[test]
fn dead_frame_rots_on_moist_land_in_a_year() {
    let lost = |wet: bool| {
        let mut w = worldgen::testkit::one_rise(1, 16, 16);
        let i = (0..w.mesh.cells().n()).find(|&i| w.is_land(i)).expect("land");
        assert!(pcore::cover::sums(&w).is_empty(), "a world with no life");
        let liquid = if wet {
            w.pores(i).field * w.pores(i).porosity * loose_volume(&w, i) / w.chem.molar_volume(LIQUID, Phase::Liquid)
        } else {
            0.0
        };
        let frame = 5.0 * w.mesh.cells().area()[i] / w.chem.subs[FRAME].molar_mass;
        set_amount(&mut w, Node::ground(i), FRAME, frame);
        let (dt, year) = (w.cfg.calendar().month, w.cfg.calendar().year);
        let end = w.time + year;
        while w.time < end {
            set_amount(&mut w, Node::ground(i), LIQUID, liquid);
            hold_ground(&mut w, i, 290.0);
            pcore::flow::state(&mut w, true);
            change::step(&mut w, dt as f64);
            w.time += dt;
        }
        1.0 - w.g(FRAME, i) / frame
    };
    let (wet, dry) = (lost(true), lost(false));
    assert!((0.15..0.35).contains(&wet), "share of the frame lost in a year at field capacity {wet}");
    assert!(dry < 0.05, "share of the frame lost dry in a year {dry}");
}

/// A sleeping node a gain wakes reacts the gain from the step it came in, not over all the time it slept
/// (`change::step`): frame put on a ground node that slept for months rots in the step as much as on the same node
/// brought up to date at the step's start, to within what its sleep on what it held changed.
#[test]
fn a_node_woken_by_a_gain_reacts_it_from_its_step() {
    let mut w = worldgen::testkit::one_rise(1, 16, 16);
    let dt = w.cfg.calendar().month;
    let month = |w: &mut pcore::World| {
        change::step(w, dt as f64);
        w.time += dt;
    };
    (0..4).for_each(|_| month(&mut w));
    let i = (0..w.mesh.cells().n()).find(|&i| w.sleep.since(Class::Ground, i) + dt < w.time).expect("a ground node that sleeps");
    let mut brought = w.clone();
    brought.sleep.sleep(Class::Ground, i, brought.time, brought.time);
    let frame = 5.0 * w.mesh.cells().area()[i] / w.chem.subs[FRAME].molar_mass;
    let rot = |w: &mut pcore::World| {
        set_amount(w, Node::ground(i), FRAME, w.g(FRAME, i) + frame);
        month(w);
        1.0 - w.g(FRAME, i) / frame
    };
    let (woken, up) = (rot(&mut w), rot(&mut brought));
    assert!(up > 0.0 && (woken / up - 1.0).abs() < 0.05, "woken it lost {woken} of the frame in its step, brought up to date {up}");
}
