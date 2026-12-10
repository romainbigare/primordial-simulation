//! Snow and the coast and the rain on cells of parts.

use worldgen::testkit::Books;

/// The potential energy the store books (`Store::lifted`) is the change of the matter's potential energy: over five
/// years of a 16 x 16 island with the roster's life its rain, runoff, stores, creep, the air's columns, Change and the
/// matter its life takes and gives and carries from cell to cell move it, and the two stay within 1e-6 of what it
/// gained (what is left: gas lifted after the month's later laws moved the heads Flow's booking found).
#[test]
fn the_lifted_energy_is_what_the_matter_gained() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    pcore::step(&mut w);
    for &k in &worldgen::life::ROSTER {
        worldgen::life::seed(&mut w, k);
    }
    let (p0, l0, heat) = (pcore::flow::potential(&w).expect("Flow's state"), w.store.lifted(), pcore::check::totals(&w).thermal);
    for _ in 0..5 * w.cfg.months_per_year {
        pcore::step(&mut w);
    }
    assert!(pcore::cover::sums(&w).iter().any(|s| s.slots > 0.0), "nothing lives");
    let (gained, lifted) = (pcore::flow::potential(&w).expect("Flow's state") - p0, w.store.lifted() - l0);
    assert!(lifted.abs() > 1e-7 * heat, "the matter moved: {lifted:e} J");
    assert!((gained - lifted).abs() < 1e-6 * lifted.abs(), "gained {gained:e} J, lifted {lifted:e} J");
}

/// A cell whose own ground lies partly under its liquid is two surfaces under one air, each with its own heat (laws.md
/// 1.1): on the island of most tests, through the second year, the land part of each cell that stays two parts all year
/// (its land at another temperature than its node every month) swings between its warmest and its coldest month by more
/// than the node as a whole, whose heat capacity is mostly its liquid's, far more per m² than the land's skin; and the
/// books keep.
#[test]
fn a_coast_cells_land_swings_more_than_the_cell() {
    let mut w = worldgen::testkit::small_world();
    for _ in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
    }
    let (books, n) = (Books::now(&w), w.mesh.cells().n());
    // Per cell its land's and its node's temperature each month, K.
    let mut year = Vec::new();
    for _ in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
        year.push((0..n).map(|i| [w.t_ground_last(i), w.thaw_node_last(i).0]).collect::<Vec<[f64; 2]>>());
    }
    let two: Vec<usize> = (0..n).filter(|&i| year.iter().all(|m| m[i][0] != m[i][1])).collect();
    assert!(two.len() >= 3, "cells of two parts all year: {two:?}");
    let swing =
        |i: usize, p: usize| year.iter().map(|m| m[i][p]).fold(f64::MIN, f64::max) - year.iter().map(|m| m[i][p]).fold(f64::MAX, f64::min);
    let mean = |p: usize| two.iter().map(|&i| swing(i, p)).sum::<f64>() / two.len() as f64;
    let (land, node) = (mean(0), mean(1));
    assert!(land > node, "the land swings {land:.2} K, the node {node:.2} K, over {} cells", two.len());
    books.assert_kept(&w, 1e-9);
}

/// A year of the small world, whose shores hold cells of parts (land beside its liquid's top, each facing the
/// air, so the surface's temperature is not its land's), with its air's steps and their rain: the books are kept to
/// rounding and no node is overdrawn (`Books::assert_kept`, `check::broken`).
#[test]
fn a_year_of_rain_on_cells_of_parts_keeps_the_books() {
    let mut w = worldgen::testkit::small_world();
    let (books, n) = (Books::now(&w), w.mesh.cells().n());
    let mut two_faces = false;
    for _ in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
        two_faces |= (0..n).any(|i| w.t_surface_last(i) != w.t_ground_last(i));
    }
    assert!(two_faces, "no cell of parts with its land and its liquid's top facing the air");
    books.assert_kept(&w, 1e-9);
}

/// The ground of a cell by height under the levels of its parts (`flow::shores`, `flow::Shore`): over a year of the
/// small world, in every cell, the ground above its lowest ground is all of it, its land and its ground under the
/// liquid together, the land as `flow::land_shares` finds it; and the height of an area found again holds that area.
#[test]
fn the_shore_of_a_cell_holds_its_ground_by_height() {
    let mut w = worldgen::testkit::small_world();
    let all: Vec<usize> = (0..w.mesh.cells().n()).collect();
    let mut wet = 0;
    for _ in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
        let (land, shores) = (pcore::flow::land_shares(&w, &all).unwrap(), pcore::flow::shores(&w, &all).unwrap());
        for &i in &all {
            assert_eq!(shores[i].0, land[i], "cell {i}: two land shares");
            let s = pcore::flow::shore(&w, i, &shores[i].1);
            let (f, a) = (s.feet(0.0, 0.0, 1.0), s.area());
            assert!((f.ground - a).abs() <= 1e-9 * a && (f.land + f.wet - a).abs() <= 1e-9 * a, "cell {i}: {f:?} of {a} m2");
            assert!((f.land / a - land[i]).abs() < 1e-9, "cell {i}: land {} of the shore, {} of the cell", f.land / a, land[i]);
            let half = s.above(s.line_of(0.5 * a));
            // (No line leaves less ground than its highest floor and its samples in no part.)
            assert!(
                half <= (0.5 * a).max(s.above(s.line_of(0.0))) && s.above(s.line_of(half)) == half,
                "cell {i}: {half} m2 above the line of half of {a}"
            );
            wet += (f.wet > 0.0) as usize;
        }
    }
    assert!(wet > 0, "no ground under the liquid");
}
