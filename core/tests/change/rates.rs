//! How fast nodes react and when they sleep.

use crate::support::{air_over_m2, cfg};
use pcore::change::{self, Reactor};
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::units::{DAY, DAY_S, T_SURF};
use pcore::AIR;
use worldgen::testkit::{
    empty_cell, node_totals, set_amount, set_heat, Books, ABSORBER, BURN, BURNING_GAS, CHAR, FIX_GAS, FRAME, FREE_6, LIQUID, OPEN_CAP, OX,
    OXIDE_6, RICH, ROCK,
};

/// A heat capacity so large that a node's temperature stays put, J/K.
const HUGE_CAP: f64 = 1e12;

/// The frame burns with the gas far faster when hot (2.5e4 s: long enough for the cold node to burn a little, short
/// enough for the hot one not to burn out).
#[test]
fn hot_reacts_faster() {
    let (chem, _) = worldgen::chemistry0();
    let mut rc = Reactor::new(&chem, &cfg());
    let mut used = |t: f64| {
        let (mut n, mut gas) = (vec![0.0; chem.ns()], vec![0.0; chem.ns()]);
        (n[FRAME], gas[OX]) = (1000.0, 1e6);
        let mut e = t * HUGE_CAP;
        rc.react(&chem, &mut n, Some(&mut gas), &mut e, HUGE_CAP, 2.5e4);
        1000.0 - n[FRAME]
    };
    let (cold, hot) = (used(300.0), used(450.0));
    assert!(cold > 0.0 && hot > 100.0 * cold, "cold {cold}, hot {hot}");
}

/// A hot node of the energy-rich solid, with its own heat capacity only, keeps itself hot by its burning and burns
/// out; no amount goes negative, and elements and energy are kept.
#[test]
fn hot_energy_rich_node_keeps_burning() {
    let (chem, _) = worldgen::chemistry0();
    let mut rc = Reactor::new(&chem, &cfg());
    let (mut n, mut gas) = (vec![0.0; chem.ns()], vec![0.0; chem.ns()]);
    (n[RICH], gas[OX], gas[FIX_GAS]) = (1000.0, 5000.0, 20000.0);
    let mut e = 650.0 * 1000.0 * chem.subs[RICH].cp;
    let (el0, en0) = node_totals(&chem, &n, &gas, e);
    for _ in 0..4 {
        rc.react(&chem, &mut n, Some(&mut gas), &mut e, 0.0, 3.0 * DAY);
    }
    let (el1, en1) = node_totals(&chem, &n, &gas, e);
    assert!(n[RICH] < 10.0 && gas[ABSORBER] > 500.0, "left {} released {}", n[RICH], gas[ABSORBER]);
    assert!(n.iter().chain(&gas).all(|&a| a >= 0.0));
    for j in 0..chem.n_elements {
        assert!((el1[j] - el0[j]).abs() <= 1e-10 * el0[j].max(1.0), "element {j}");
    }
    assert!((en1 - en0).abs() <= 1e-9 * en0.abs(), "energy {en0} -> {en1}");
}

/// The oxide of element 6 with the solid of element 1 frees element 6 in a flame's heat and none at the ground's warmth;
/// elements and energy are kept.
#[test]
fn a_hot_oxide_with_char_frees_its_element() {
    let (chem, _) = worldgen::chemistry0();
    let mut rc = Reactor::new(&chem, &cfg());
    let mut freed = |t: f64| {
        let (mut n, mut gas) = (vec![0.0; chem.ns()], vec![0.0; chem.ns()]);
        (n[OXIDE_6], n[CHAR]) = (100.0, 150.0);
        let mut e = t * HUGE_CAP;
        let (el0, en0) = node_totals(&chem, &n, &gas, e);
        rc.react(&chem, &mut n, Some(&mut gas), &mut e, HUGE_CAP, DAY);
        let (el1, en1) = node_totals(&chem, &n, &gas, e);
        (0..chem.n_elements).for_each(|j| assert!((el1[j] - el0[j]).abs() <= 1e-10 * el0[j].max(1.0), "element {j}"));
        assert!((en1 - en0).abs() <= 1e-9 * en0.abs(), "energy {en0} -> {en1}");
        n[FREE_6]
    };
    let (cold, hot) = (freed(T_SURF), freed(1400.0));
    assert!(cold == 0.0 && hot > 150.0, "cold {cold}, hot {hot}");
}

/// A ground node sleeps by its own rates (`clock::Sleep`): a node at 600 K holding the energy-rich solid with the
/// burning gas above it burns far within a step, so it reacts again at the next step; a node holding only rock, where
/// nothing reacts (the air holds none of the gas that burns in it alone), sleeps after its first step its share of
/// `sleep_days` (`change::first_sleep`: node i the share (1 + i mod m) / m, m the steps in it), then `sleep_days`.
#[test]
fn a_node_sleeps_by_its_own_rates() {
    let mut w = worldgen::testkit::one_rise(1, 16, 16);
    let (na, hot, cold) = (w.mesh.level(AIR).n(), 17, 40);
    for i in [hot, cold] {
        empty_cell(&mut w, i);
    }
    set_amount(&mut w, Node::ground(hot), RICH, 1000.0);
    set_amount(&mut w, Node::ground(cold), ROCK, 1e5);
    let j = w.mesh.up(hot, 0, AIR);
    let tot: f64 = (0..w.chem.ns()).map(|k| w.a(k, j)).sum();
    let (ox, e) = (w.a(OX, j) + 0.2 * tot, w.energy_ground(hot, 600.0));
    set_amount(&mut w, Node::air(j), OX, ox);
    (0..na).for_each(|j| set_amount(&mut w, Node::air(j), BURNING_GAS, 0.0));
    set_heat(&mut w, Node::ground(hot), e);
    let (step, sleep) = (w.cfg.calendar().month, w.cfg.sleep_days as u64 * DAY_S);
    let start = w.time;
    let mut cold_ran = Vec::new();
    while w.time < start + sleep + step {
        change::step(&mut w, step as f64);
        w.time += step;
        if w.time <= start + 2 * step {
            assert_eq!(w.sleep.since(Class::Ground, hot), w.time, "the hot node reacted in this step");
        }
        if w.sleep.since(Class::Ground, cold) == w.time {
            cold_ran.push(w.time - start);
        }
    }
    let m = sleep / step;
    let first = sleep / m * (1 + cold as u64 % m);
    assert_eq!(cold_ran, [step, first + step], "the steps the cold node reacted at");
}

/// Gas a ground reaction exchanges with the air crosses the height from the ground to the air's mean height: in a world
/// whose only reaction is the burning of the energy-rich solid, a hot node of it burns and takes more gas from the air
/// than it gives; the world's potential energy (`Store::lifted`) changes by the weight the air gained times a height
/// within the air (kilometres: the air's scale height), the air's heat pays for the difference, and energy is kept with
/// the potential energy counted.
#[test]
fn gas_a_ground_node_exchanges_with_the_air_crosses_the_air_s_height() {
    let (mut chem, init) = worldgen::chemistry0();
    let at = |k: u16| chem.phase(k as usize, 290.0);
    let burn = (0..chem.reactions.len())
        .find(|&r| {
            chem.dh(r) < 0.0
                && chem.reactions[r].inputs.iter().any(|p| p.0 as usize == RICH)
                && chem.reactions[r].inputs.iter().any(|p| at(p.0) == Phase::Gas)
        })
        .expect("a burning reaction");
    chem.reactions = vec![chem.reactions[burn].clone()];
    let mut w = worldgen::terrain::build(1, worldgen::terrain::island(16, 16), chem, &init, pcore::Config::default());
    let (n, g) = (w.mesh.cells().n(), w.cfg.gravity);
    let i = (0..n).find(|&i| w.surface_z(i) > 0.0).expect("land");
    empty_cell(&mut w, i);
    set_amount(&mut w, Node::ground(i), RICH, 1000.0);
    let e = w.energy_ground(i, 600.0);
    set_heat(&mut w, Node::ground(i), e);
    let (books, air0, pot0) = (Books::now(&w), w.store.amounts(Class::Air).to_vec(), w.store.lifted());
    change::step(&mut w, 3.0 * DAY);
    let na = w.mesh.level(AIR).n();
    let kg: f64 = (0..w.chem.ns())
        .map(|k| (0..na).map(|j| w.store.amounts(Class::Air)[k * na + j] - air0[k * na + j]).sum::<f64>() * w.chem.subs[k].molar_mass)
        .sum();
    let height = (w.store.lifted() - pot0) / (g * kg);
    println!("the air gained {kg:.2} kg across {height:.0} m");
    assert!(kg.abs() > 1.0 && height > 1e3 && height < w.cfg.air_top_m, "{kg} kg across {height} m");
    books.assert_kept(&w, 1e-9);
}

/// A ground node reacts at its temperature: one half frozen, on the melting plateau of its liquid, burns the energy-rich
/// solid as fast as the same node all frozen a millionth of a kelvin below (the fusion enthalpy its liquid holds is no
/// heat the reactor sees). The burning is the world's only reaction, bare (the decomposers' factor, which goes with the
/// liquid, aside), and the rock holds the node's heat and its liquid.
#[test]
fn a_node_on_its_melting_plateau_reacts_at_its_melting_point() {
    let (mut chem, init) = worldgen::chemistry0();
    chem.reactions = vec![chem.reactions[BURN].clone()];
    chem.reactions[0].open = 1.0;
    let base = worldgen::terrain::build(1, worldgen::terrain::island(16, 16), chem, &init, pcore::Config::default());
    let (n, i, liquid) = (base.mesh.cells().n(), 17, 2000.0);
    let burned = |half: bool| {
        let mut w = base.clone();
        empty_cell(&mut w, i);
        for (k, m) in [(LIQUID, liquid), (RICH, 10.0), (ROCK, 1e5)] {
            set_amount(&mut w, Node::ground(i), k, m);
        }
        let tm = w.chem.subs[LIQUID].melt;
        let e = if half { w.energy_ground(i, tm) - 0.5 * liquid * w.chem.subs[LIQUID].lf } else { w.energy_ground(i, tm - 1e-6) };
        set_heat(&mut w, Node::ground(i), e);
        w.scratch = Default::default();
        assert_eq!(w.thaw(i).1.map(|p| p.0), half.then_some(LIQUID));
        let dt = w.cfg.calendar().month as f64;
        change::step(&mut w, dt);
        10.0 - w.store.amounts(Class::Ground)[RICH * n + i]
    };
    let (half, frozen) = (burned(true), burned(false));
    assert!(frozen > 0.0 && (half - frozen).abs() <= 1e-5 * frozen, "half frozen {half}, all frozen {frozen}");
}

/// Dead matter in the wet open world goes with what there is of it (first order: the same share lost for 1 and 1,000
/// mol) at its litter constant, 0.27 a year at 290 K for the frame (Olson 1963; `docs/numbers.md`), the burning gas at
/// its share of the air; the free energy-rich solid rots `Reaction::open` times faster, by the decomposers of the open
/// world. Where they do not work (a dry node, a body without the catalyst) the frame does not rot.
#[test]
fn litter_goes_first_order_at_its_constant() {
    let (chem, _) = worldgen::chemistry0();
    let mut rc = Reactor::new(&chem, &cfg());
    let year = 3.156e7;
    let mut lost = |k: usize, a: f64, dt: f64, moist: f64| {
        rc.moist = moist;
        let (mut n, mut gas) = (vec![0.0; chem.ns()], air_over_m2(&chem, 400.0));
        n[k] = a;
        let mut e = 290.0 * OPEN_CAP;
        rc.react(&chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, dt);
        1.0 - n[k] / a
    };
    let (few, many) = (lost(FRAME, 1.0, year, 1.0), lost(FRAME, 1000.0, year, 1.0));
    assert!((many - few).abs() < 1e-3 * few, "1 mol lost {few}, 1,000 mol lost {many}");
    assert!((0.235..0.25).contains(&few), "share lost in a year {few} (1 - e^-0.27 = 0.237)");
    // The free solid in a day, against the frame's rate times the speed-up (the rest of its bare decay, reactions 4
    // and 9, far slower, aside).
    let (day, open) = (year / 365.25, chem.reactions[BURN].open);
    let (k_frame, k_free) = (-(1.0 - few).ln() / year, -(1.0 - lost(RICH, 1.0, day, 1.0)).ln() / day);
    let report = format!("the free solid {k_free:e} /s, the frame {k_frame:e} /s x {open}");
    assert!((k_free / (open * k_frame) - 1.0).abs() < 0.05, "{report}");
    let dry = lost(FRAME, 1.0, year, 0.0);
    assert!(dry < 1e-5, "share of the frame lost dry in a year {dry}");
}

/// A node that holds a substance that slows a reaction (`Reaction::inhibit`) runs it slower by exactly 1 / (1 + c /
/// Ki), c its mol per kg of the node's matter: the free solid burns (reaction 1, in moist open ground, in one span, so
/// at the rate its start sets) beside the solid that slows the burning (`life::BURN_CURB`) at its inhibition constant
/// and four times it. What the burning made is the liquid it gives, less the liquid of the slowing solid's own rot
/// (two of it a unit, so its loss tells its rot's extent).
#[test]
fn what_a_node_holds_slows_a_reaction_by_its_inhibition_constant() {
    let (chem, _) = worldgen::chemistry0();
    let p = pcore::life::Parts::of(&chem).expect("life's parts");
    let curb = p.sub[pcore::life::BURN_CURB];
    let rot = chem.reactions.iter().position(|r| r.inputs.iter().any(|q| q.0 as usize == curb)).expect("its rot");
    let ki = chem.reactions[BURN].inhibit.iter().find(|q| q.0 as usize == curb).expect("it slows the burning").1;
    let gives = |r: usize| {
        chem.reactions[r].outputs.iter().find(|q| q.0 as usize == LIQUID).map_or(0.0, |q| q.1 as f64) / chem.reactions[r].inputs[0].1 as f64
    };
    let mut rc = Reactor::new(&chem, &cfg());
    rc.moist = 1.0;
    // The burning's rate times the day, from the share of the free solid it burnt (`1 - e^-z`).
    let mut burnt = |c: f64| {
        let (mut n, mut gas) = (vec![0.0; chem.ns()], air_over_m2(&chem, 400.0));
        (n[RICH], n[ROCK]) = (100.0, 500.0);
        let rest: f64 = n.iter().zip(&chem.subs).map(|(a, s)| a * s.molar_mass).sum();
        n[curb] = c * rest / (1.0 - c * chem.subs[curb].molar_mass);
        let (held, mut e) = (n[curb], 290.0 * OPEN_CAP);
        rc.react(&chem, &mut n, Some(&mut gas), &mut e, OPEN_CAP, DAY);
        let made = n[LIQUID] - gives(rot) * (held - n[curb]);
        -(-made / 100.0).ln_1p()
    };
    let free = burnt(0.0);
    for c in [ki, 4.0 * ki] {
        let (slowed, want) = (burnt(c), 1.0 / (1.0 + c / ki));
        println!("at {c:e} mol/kg the burning runs at {:.12} of its pace (1 / (1 + c / Ki) = {want:.12})", slowed / free);
        assert!((slowed / free - want).abs() <= 1e-9, "at {c:e} mol/kg: {} of its pace, the law {want}", slowed / free);
    }
}
