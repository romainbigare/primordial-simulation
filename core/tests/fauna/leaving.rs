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

/// Adults on fed land with a store large enough to bear young in the first month.
fn starting_group(row: usize) -> (pcore::World, usize, Books) {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    let ph = w.cfg.phys;
    let books = Books::now(&w);
    testkit::takers(&mut w, i, row, (MANY, 2.0 * ph.store_most * fauna::adult(&TAKER_KINDS[row].genes)));
    (w, i, books)
}

/// Over months of births, maturing and leaving every element and the energy are kept, no group goes below none, and
/// members have landed in other cells.
#[test]
fn leaving_keeps_the_books() {
    for (row, months) in [(0, 12), (1, 24)] {
        let (mut w, i, books) = starting_group(row);
        let mut left = 0.0;
        for _ in 0..months {
            testkit::takers_month(&mut w, i);
            fauna::deliver(&mut w);
            left += w.counts.taker_flows.iter().filter(|f| f.from as usize == i).map(|f| f.members).sum::<f64>();
            let f = of(&w, i);
            assert!(f.groups.iter().all(|g| g.n >= 0.0 && g.mol.iter().all(|&m| m >= 0.0)), "below none: {:?}", f.groups);
        }
        assert!(left > 0.0, "no member left the cell");
        books.assert_kept(&w, 1e-9);
    }
}

/// A small leaving share splits the maturing young into lots smaller than one member.
/// Follow the young to the first large cohort that disperses onto otherwise empty ground.
#[test]
fn fractional_landings_leave_no_empty_matter() {
    let (mut w, i, books) = starting_group(0);
    w.cfg.phys.leave_share = 0.001;
    let mut fractional = false;
    for _ in 0..12 {
        w.counts.taker_meals.clear();
        testkit::takers_month(&mut w, i);
        fauna::deliver(&mut w);
        for row in &w.counts.taker_meals {
            if row.matured >= N_WHOLE {
                let (_, each, chance) = fauna::leave_lots(w.cfg.phys.leave_share, row.matured);
                assert!(each > 0.0 && each < 1.0 && chance == 1.0);
                fractional = true;
            }
        }
        if fractional {
            break;
        }
    }
    assert!(fractional, "no large cohort matured");
    for j in 0..w.mesh.cells().n() {
        let f = of(&w, j);
        for x in (0..fauna::FS).filter(|&x| f.members(x) == 0.0) {
            assert_eq!(f.groups[x].mol, [0.0; fauna::NF], "cell {j}, slot {x}");
            assert_eq!(f.groups[fauna::FS + x].mol, [0.0; fauna::NF]);
            assert_eq!(f.e[x], 0.0);
        }
    }
    for flow in &w.counts.taker_flows {
        assert!(of(&w, flow.to as usize).members(flow.to_slot as usize) > 0.0);
    }
    books.assert_kept(&w, 1e-9);
}
