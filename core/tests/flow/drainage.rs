//! Liquid drained inside a cell and the solutes it carries.

use crate::support::{top, DT, LIQUID_STEP};
use pcore::chem::Phase;
use pcore::store::{Boundary, Class, Node};
use pcore::World;
use worldgen::testkit::{hold_ground, loose_volume as loose, put, set_amount, set_heat, Books, LIQUID, MINERAL};

/// What the pores of the loose ground of cell `i` hold of the liquid, mol: the porosity times the volume of its loose
/// solids.
fn pore_mol(w: &World, i: usize) -> f64 {
    w.pores(i).porosity * loose(w, i) / w.chem.molar_volume(LIQUID, Phase::Liquid)
}

/// The stores of the bed flow from where they stand before the step, so no direction goes first: in one liquid step
/// the full store of a cell (among empty ones, with nothing sinking into them) reaches its neighbours and no further.
#[test]
fn a_store_reaches_only_its_neighbours_in_a_step() {
    let mut w = worldgen::testkit::squares(3, 16, 16);
    worldgen::testkit::set_pores(&mut w, |p| p.seep = 0.0);
    worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
    let (n, gw, p) = (w.mesh.cells().n(), w.map.w, w.cfg.phys);
    let (x, y) = (gw / 2, w.map.h / 2);
    let i = y * gw + x;
    for j in 0..n {
        (0..w.chem.ns()).for_each(|k| set_amount(&mut w, Node::new(Class::Deep, j), k, 0.0));
        set_heat(&mut w, Node::new(Class::Deep, j), 0.0);
    }
    let (mv, sub) = (w.chem.molar_volume(LIQUID, Phase::Liquid), w.chem.subs[LIQUID].clone());
    let m = p.bed_porosity * p.bed_depth * w.mesh.cells().area()[0] / mv;
    set_amount(&mut w, Node::new(Class::Deep, i), LIQUID, m);
    set_heat(&mut w, Node::new(Class::Deep, i), m * (sub.cp * 290.0 + sub.lf));
    worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
    let near = |j: usize| (j % gw).abs_diff(x) <= 1 && (j / gw).abs_diff(y) <= 1;
    let reached: Vec<usize> = (0..n).filter(|&j| j != i && w.store.amounts(Class::Deep)[LIQUID * n + j] > 0.0).collect();
    assert!(!reached.is_empty() && reached.iter().all(|&j| near(j)), "reached {reached:?} from {i}");
}

/// A solid that dissolves in the liquid (the fixed gas's mineral) is in the liquid of the pores, and moves with the
/// liquid that runs off the cell: with no exchange sites the share of the mineral that leaves is the share of the
/// liquid that leaves, down the slope, and it is deposited nowhere as sediment; sites that hold as much of it as the
/// liquid does (`Soil::holds`) keep about half of what would leave (`soil::dissolved`). Liquid that fits in the pores
/// does not run off and the mineral stays with it; a dry cell keeps its mineral. Every cell has a loam's pores. Matter
/// and energy are kept.
#[test]
fn a_dissolved_solid_moves_with_the_liquid_that_runs_off_and_stays_with_the_pores() {
    let mut base = worldgen::testkit::squares(3, 16, 16);
    worldgen::testkit::set_loam(&mut base);
    let (n, top) = (base.mesh.cells().n(), top(&base));
    let pores = pore_mol(&base, top);
    // A world with `x` times the pores' worth of liquid on the highest cell, and 1e6 mol of the mineral there.
    let scene = |x: f64| {
        let mut w = base.clone();
        let t = w.t_ground(top).max(w.chem.subs[LIQUID].melt + 5.0);
        put(&mut w, LIQUID, top, x * pores);
        hold_ground(&mut w, top, t);
        let e = 1e6 * w.chem.subs[MINERAL].cp * w.t_ground(top);
        w.cross((Boundary::Outside, Node::ground(top)), [(MINERAL, 1e6)], e);
        w
    };
    // (Liquid steps alone: no air's step to evaporate, rain or freeze, which would add or take liquid and not the
    // mineral: the liquid there is all there is, and what it does is the pores' and the slope's.)
    let run = |x: f64, steps: usize, holds: f64| {
        let mut w = scene(x);
        w.soil[top].holds = holds;
        let books = Books::now(&w);
        let liquid0 = w.store.amounts(Class::Ground)[LIQUID * n + top];
        for _ in 0..steps {
            pcore::flow::state(&mut w, true);
            pcore::flow::liquid(&mut w, DT);
        }
        books.assert_kept(&w, 1e-9);
        let downstream: f64 = (0..n).filter(|&i| i != top).map(|i| w.store.amounts(Class::Ground)[MINERAL * n + i]).sum::<f64>()
            + w.store.amounts(Class::Deep).get(MINERAL * n..(MINERAL + 1) * n).map_or(0.0, |v| v.iter().sum::<f64>());
        assert!(
            (downstream + w.store.amounts(Class::Ground)[MINERAL * n + top] - 1e6).abs() < 1e-6 * 1e6,
            "the mineral was lost: {} mol",
            downstream + w.store.amounts(Class::Ground)[MINERAL * n + top]
        );
        (1.0 - w.store.amounts(Class::Ground)[MINERAL * n + top] / 1e6, 1.0 - w.store.amounts(Class::Ground)[LIQUID * n + top] / liquid0)
    };
    // Half the pores' worth, under their field capacity: the ground holds all of it against gravity, and the mineral.
    let (m_in, l_in) = run(0.5, 8, 0.0);
    assert!(m_in.abs() < 1e-12 && l_in.abs() < 1e-12, "liquid that fits in the pores moved: mineral {m_in}, liquid {l_in}");
    // Twice: the half over the pores runs off, and the mineral with it, in the same share.
    let (m_out, l_out) = run(2.0, 8, 0.0);
    println!("pores half full: {:.2}% of the mineral and {:.2}% of the liquid moved; twice full: {:.1}% of the mineral and {:.1}% of the liquid left the cell in 8 steps", 100.0 * m_in, 100.0 * l_in, 100.0 * m_out, 100.0 * l_out);
    assert!(l_out > 0.3 && m_out > 0.3, "only {m_out} of the mineral and {l_out} of the liquid ran off");
    assert!((m_out / l_out - 1.0).abs() < 0.05, "the mineral {m_out} and the liquid {l_out} ran off in different shares");
    // Sites that hold the mineral of as much liquid as stands there: about half of what would leave stays.
    let (m_held, l_held) = run(2.0, 8, 2.0 * pores * base.chem.molar_volume(LIQUID, Phase::Liquid));
    println!("with sites: {:.1}% of the mineral and {:.1}% of the liquid left the cell", 100.0 * m_held, 100.0 * l_held);
    assert!(m_held > 0.3 * l_held && m_held < 0.7 * l_held, "the sites kept {m_held} of the mineral against {l_held} of the liquid");
    // No liquid: nothing carries it, but for what Darcy's flow takes of the film a dry cell holds.
    let mut dry = scene(0.0);
    dry.cfg.evap = 0.0;
    worldgen::testkit::flow_step(&mut dry, DT);
    assert!(dry.g(MINERAL, top) > 0.99e6, "the mineral moved on dry ground: {}", dry.g(MINERAL, top));
}
