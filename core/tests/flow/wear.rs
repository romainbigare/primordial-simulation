//! The wear of the ground and what a pit spills.

use crate::support::{liquid_m3, pour, LIQUID_STEP};
use pcore::chem::Phase;
use pcore::store::Class;
use pcore::World;
use worldgen::testkit::{hold_ground, put, Books};

/// A bed of the starting rock breaks at the measured yield of running liquid: the sediment it carries to the low ground,
/// about 15 to 20 Gt a year, is 7e9 m³, and the potential energy of the runoff, 4e13 m³ a year falling 840 m, is
/// 3.4e20 J: 2e-11 m³ per J. (What it picks up, `carry`, is held to the start's yield law by the ranges test.)
#[test]
fn a_bed_breaks_at_the_measured_yield_per_joule() {
    let w = worldgen::testkit::squares(1, 16, 16);
    let yield_per_j = 7e9 / (4e13 * 840.0 * 1000.0 * 9.81);
    println!("measured yield {yield_per_j:.2e} m3/J; wear {:.1e}", w.cfg.wear);
    // The bed breaks at wear / strength for each substance, by its share of the bed's volume.
    let (n, area) = (w.mesh.cells().n(), w.mesh.cells().area()[0]);
    let cell = (0..n).find(|&i| w.surface_z(i) > 0.0).expect("land");
    let (mut vol, mut inv) = (0.0, 0.0);
    for k in (0..w.chem.ns()).filter(|&k| w.store.amounts(Class::Bed)[k * n + cell] > 0.0) {
        let v = w.store.amounts(Class::Bed)[k * n + cell] * w.chem.molar_volume(k, Phase::Solid) / area;
        vol += v;
        inv += v / w.chem.subs[k].strength.max(0.05);
    }
    let per_j = w.cfg.wear * inv / vol;
    println!("bed breaks at {per_j:.2e} m3/J");
    assert!((per_j / yield_per_j - 1.0).abs() < 0.2, "{per_j}");
}

/// Liquid runs down the cells in the order of their heads in one pass: rain on bare land (no pores, nothing sinking)
/// more than `FAR` cells from the low ground under 0 m reaches it in one liquid step, where a step from cell to cell
/// would take it no more than one cell and bring it none; the pits of the island keep the rest (they fill and spill over
/// the following steps). Matter and energy are kept.
#[test]
fn rain_crosses_the_land_in_one_step() {
    const FAR: usize = 3;
    let low_after = |rain: f64| {
        let mut w = worldgen::testkit::squares(1, 32, 32);
        w.cfg.evap = 0.0;
        worldgen::testkit::set_pores(&mut w, |p| (p.porosity, p.seep) = (0.0, 0.0));
        let (n, area) = (w.mesh.cells().n(), w.mesh.cells().area()[0]);
        let low: Vec<usize> = (0..n).filter(|&i| w.surface_z(i) < 0.0).collect();
        let apart = |i: usize, j: usize| (w.map.xy(i).0.abs_diff(w.map.xy(j).0)).max(w.map.xy(i).1.abs_diff(w.map.xy(j).1));
        let far: Vec<usize> = (0..n).filter(|&i| low.iter().all(|&j| apart(i, j) > FAR)).collect();
        far.iter().for_each(|&i| pour(&mut w, i, rain * area));
        let books = Books::now(&w);
        worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
        books.assert_within(&w, 1e-9, 1e-9);
        (low.iter().map(|&i| liquid_m3(&w, i)).sum::<f64>(), rain * area * far.len() as f64)
    };
    let ((wet, fell), (dry, _)) = (low_after(0.05), low_after(0.0));
    println!("{:.1}% of the rain on the land far from the low ground reached it in one step", 100.0 * (wet - dry) / fell);
    assert!(fell > 0.0 && wet - dry > 0.1 * fell, "{} of {fell} m³ reached the low ground", wet - dry);
}

/// A pit's liquid over its rim runs out by its way out (laws.md 1.2): on an island with pits in its land (every
/// `PIT_EVERY`th land cell inland, its neighbours raised by rock to `RIM_M` over it at least), liquid poured on each pit to `COLUMN_M`
/// over its rim leaves the pits and their rims in one liquid step but for `KEPT` of what is over the rims: none is sent
/// back to a cell whose liquid runs into the pit, where the next step would send it back again. Matter and energy are
/// kept.
#[test]
fn a_pit_over_its_rim_spills_by_its_way_out() {
    const PIT_EVERY: usize = 9;
    const RIM_M: f64 = 20.0;
    const COLUMN_M: f64 = 100.0;
    const KEPT: f64 = 0.1;
    let mut w = worldgen::testkit::squares(1, 32, 32);
    w.cfg.evap = 0.0;
    worldgen::testkit::set_pores(&mut w, |p| (p.porosity, p.seep) = (0.0, 0.0));
    let (n, area) = (w.mesh.cells().n(), w.mesh.cells().area()[0]);
    let around = |w: &World, i: usize| w.mesh.cells().around(i).1.iter().map(|&j| j as usize).collect::<Vec<usize>>();
    let inland: Vec<usize> = (0..n).filter(|&i| w.surface_z(i) > 0.0 && around(&w, i).iter().all(|&j| w.surface_z(j) > 0.0)).collect();
    // Pits whose rims touch no other pit's.
    let mut pits: Vec<usize> = Vec::new();
    for &i in inland.iter().step_by(PIT_EVERY) {
        let near = |a: usize, b: usize| a == b || around(&w, a).contains(&b) || around(&w, a).iter().any(|&c| around(&w, c).contains(&b));
        if pits.iter().all(|&p| !near(p, i)) {
            pits.push(i);
        }
    }
    let rock_per_m3 = 1.0 / w.chem.molar_volume(worldgen::testkit::ROCK, Phase::Solid);
    for (i, j) in pits.iter().flat_map(|&i| around(&w, i).into_iter().map(move |j| (i, j))).collect::<Vec<(usize, usize)>>() {
        let (t, rise) = (w.t_ground(j), RIM_M + (w.surface_z(i) - w.surface_z(j)).max(0.0));
        put(&mut w, worldgen::testkit::ROCK, j, rise * area * rock_per_m3);
        hold_ground(&mut w, j, t);
    }
    assert!(pits.len() > 2, "{} pits", pits.len());
    let near: Vec<usize> = pits.iter().flat_map(|&i| around(&w, i).into_iter().chain([i])).collect();
    let held = |w: &World| near.iter().map(|&i| liquid_m3(w, i)).sum::<f64>();
    let rim = |w: &World, i: usize| (around(w, i).iter().map(|&j| w.surface_z(j)).fold(f64::MAX, f64::min) - w.surface_z(i)) * area;
    let (before, rims): (f64, Vec<f64>) = (held(&w), pits.iter().map(|&i| rim(&w, i)).collect());
    pits.iter().zip(&rims).for_each(|(&i, r)| pour(&mut w, i, r + COLUMN_M * area));
    let (over, rims) = (COLUMN_M * area * pits.len() as f64, rims.iter().sum::<f64>());
    let books = Books::now(&w);
    worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
    books.assert_within(&w, 1e-9, 1e-9);
    let kept = held(&w) - before - rims;
    println!("{:.1}% of the liquid over the rims stayed around {} pits", 100.0 * kept / over, pits.len());
    assert!(kept < KEPT * over, "{kept:e} of {over:e} m³ over the rims stayed around the pits");
}
