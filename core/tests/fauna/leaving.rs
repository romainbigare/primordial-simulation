//! The young that leave their range (laws.md 3b).

use crate::support::{of, FED_KG, MANY};
use pcore::fauna::{self, N_WHOLE};
use pcore::rng::{Rng, Stream};
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// Draws of a test of a mean.
const DRAWS: u64 = 40_000;

/// The share of maturing young that leave is `leave_share`, drawn for each where they are few and sent for sure where
/// they are many.
#[test]
fn the_share_leave_share_of_the_maturing_young_leaves() {
    let share = 0.5;
    for n in [1.0, 5.0, 3.7, N_WHOLE - 1.0, N_WHOLE, 1000.5] {
        let (lots, each, chance) = fauna::leave_lots(share, n);
        assert!((lots as f64 * each * chance - n * share).abs() <= 1e-9 * n, "{n} young: {lots} lots of {each} with chance {chance}");
        assert!(n < N_WHOLE || chance == 1.0, "{n} young are not left to one draw a lot");
    }
}

/// The jump goes an even way, its median `leave_widths` widths of the range, √π 10^`ROAM` m.
#[test]
fn the_median_jump_is_leave_widths_widths_of_the_range() {
    let ph = testkit::small_world().cfg.phys;
    for roam in [1.25f32, 2.25, 3.25] {
        let mut r = Rng::taker(1, 1, Stream::Month, 1);
        let jumps: Vec<[f64; 2]> = (0..DRAWS).map(|_| fauna::leave_jump(&ph, roam, &mut r)).collect();
        let median = ph.leave_widths * std::f64::consts::PI.sqrt() * 10f64.powf(roam as f64);
        let within = jumps.iter().filter(|j| j[0].hypot(j[1]) < median).count() as f64 / DRAWS as f64;
        assert!((within - 0.5).abs() < 0.01, "ROAM {roam}: {within} of the jumps are under {median} m");
        let mean: [f64; 2] = std::array::from_fn(|a| jumps.iter().map(|j| j[a]).sum::<f64>() / DRAWS as f64);
        assert!(mean.iter().all(|m| m.abs() < 0.03 * median), "ROAM {roam}: the jumps go one way, {mean:?} m");
    }
}

/// A young comes to land or stays.
#[test]
fn no_young_comes_to_a_cell_with_no_land() {
    let w = testkit::small_world();
    let i = testkit::mild_land(&w);
    let mut r = Rng::taker(1, 1, Stream::Month, 2);
    let to: Vec<usize> = (0..DRAWS).filter_map(|_| fauna::leave_to(&w, i, 2.5, &mut r)).collect();
    assert!(to.iter().any(|&j| j != i), "no young came to another cell");
    assert!((to.len() as u64) < DRAWS, "every young found land, on an island");
    assert!(to.iter().all(|&j| pcore::contract::land(&w, j) > 0.0), "a young came to a cell with no land");
}

/// Over months of births, maturing and leaving every element and the energy are kept, no group goes below none, and
/// members have landed in other cells.
#[test]
fn leaving_keeps_the_books() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    let (row, ph) = (1, w.cfg.phys);
    let books = Books::now(&w);
    testkit::takers(&mut w, i, row, (MANY, 2.0 * ph.store_most * fauna::adult(&TAKER_KINDS[row].genes)));
    let mut left = 0.0;
    for _ in 0..12 {
        testkit::takers_month(&mut w, i);
        fauna::deliver(&mut w);
        left += w.counts.taker_flows.iter().filter(|f| f.from as usize == i).map(|f| f.members).sum::<f64>();
        let f = of(&w, i);
        assert!(f.n.iter().all(|&n| n >= 0.0) && f.mol.iter().flatten().all(|&m| m >= 0.0), "below none: {:?}", f.n);
    }
    assert!(left > 0.0, "no member left the cell");
    books.assert_kept(&w, 1e-9);
}

/// Fractional departures leave no matter in a slot without members.
#[test]
fn fractional_landings_leave_no_empty_matter() {
    let mut base = testkit::living(8, 12);
    let i = testkit::mild_land(&base);
    testkit::cover(&mut base, i, FED_KG);
    (base.life.env[i][1], base.life.env[i][3]) = (1.0, 0.0);
    let row = 1;
    let ph = base.cfg.phys;
    testkit::takers(&mut base, i, row, (N_WHOLE, 2.0 * ph.store_most * fauna::adult(&TAKER_KINDS[row].genes)));
    let f = &mut base.life.cells[i].fauna;
    let x = f.held().next().unwrap();
    f.n[fauna::FS + x] = f.n[x];
    f.mol[fauna::FS + x] = f.mol[x];
    f.n[x] = 0.0;
    f.mol[x] = [0.0; fauna::NF];
    base.cfg.phys.leave_share = 0.05;
    let mut arrivals = 0;
    for seed in 1..201 {
        let mut w = testkit::copy(&base);
        w.seed = seed;
        let books = Books::now(&w);
        testkit::takers_month(&mut w, i);
        fauna::deliver(&mut w);
        books.assert_kept(&w, 1e-9);
        arrivals += w.counts.taker_flows.len();
        for cell in &w.life.cells {
            let f = &cell.fauna;
            for x in 0..fauna::FS {
                assert!(
                    f.members(x) > 0.0 || (f.mol[x] == [0.0; fauna::NF] && f.mol[fauna::FS + x] == [0.0; fauna::NF] && f.e[x] == 0.0),
                    "seed {seed}, slot {x}: {:?} {:?}",
                    f.n,
                    f.mol
                );
            }
        }
    }
    assert!(arrivals > 0, "no arrivals");
}
