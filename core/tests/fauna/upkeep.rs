//! Upkeep and the books of takers and their counts.

use crate::support::{burnt_a_day, could, eater, of, per_kg, rest_a_day, scheme, start, COLD_ROW, FEW, MANY};
use pcore::fauna::{self, BODY, FS, KEEP, N_WHOLE, REPAIR, STORE};
use pcore::life::{NO_ROOT, WET_TISSUE};
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// The share of a month's upkeep its store holds (within the most a taker stores, `store_most`).
const STORE_MONTHS: f64 = 0.6;

/// A slot with no cover to take starves by the law of upkeep: a store of three fifths of a month of its upkeep and
/// its walk (a kind that keeps no heat, on ground warm enough that it neither freezes nor sheds vapour) pays three
/// fifths of its first month, its members falling by their wear (1 − e^-wear) and by the two fifths unpaid, and none of
/// the second, when all die; their remains reach the ground and the books are kept. For every starting kind the month its store first runs short is the one the
/// law of upkeep and heat gives.
#[test]
fn a_slot_that_takes_nothing_starves_as_its_upkeep_says() {
    let (w0, i) = start();
    let (t, days) = (pcore::contract::place(&w0, i).t, w0.cfg.days_per_month as f64);
    let m = fauna::adult(&TAKER_KINDS[COLD_ROW].genes);
    let month = burnt_a_day(&w0, COLD_ROW, m, t) * days;
    let mut w = w0.clone();
    let books = Books::now(&w);
    let store = STORE_MONTHS * month / per_kg(&w);
    testkit::takers(&mut w, i, COLD_ROW, (MANY, store));
    let wear = 1.0
        - (-rest_a_day(&w, COLD_ROW, m, t) * days
            / (m * w.cfg.phys.e_life
                * fauna::tissue(&w.cfg.phys, TAKER_KINDS[COLD_ROW].genes[KEEP] as f64)
                * pcore::cover::dec(TAKER_KINDS[COLD_ROW].genes[REPAIR])))
        .exp();
    let mut n = MANY;
    let store_most = w.cfg.phys.store_most * m;
    assert!(store <= store_most, "a store of {store} kg is over the most a member stores, {store_most} kg");
    for k in 1..=2 {
        testkit::takers_month(&mut w, i);
        n = if k == 1 { n * (1.0 - wear) * STORE_MONTHS } else { 0.0 };
        let f = of(&w, i);
        assert!((f.groups[0].n - n).abs() <= 1e-9 * n, "month {k}: {} members, the law says {n} (at {t} K)", f.groups[0].n);
        println!("month {k}: {:.3} members", f.groups[0].n);
    }
    books.assert_kept(&w, 1e-9);
    for (row, kind) in TAKER_KINDS.iter().enumerate() {
        let mut w = w0.clone();
        let m = fauna::adult(&kind.genes);
        let store = worldgen::life::START_STORE * m;
        let lasts = store * per_kg(&w) / burnt_a_day(&w, row, m, t);
        testkit::takers(&mut w, i, row, (MANY, store));
        let mut short = None;
        for k in 1..=12 {
            testkit::takers_month(&mut w, i);
            let f = of(&w, i);
            if f.root[0] == NO_ROOT || f.groups[0].mol[STORE] <= 0.0 {
                short = Some(k);
                break;
            }
        }
        println!("{}: the start's store lasts {lasts:.1} days at {t:.0} K; it ran out in month {short:?}", kind.name);
        assert_eq!(short, Some((lasts / days).floor() as u64 + 1), "{}: its store of {lasts:.1} days ran out in another month", kind.name);
    }
}

/// Matter and energy are kept with takers: the starting kinds placed on all the open land of a small world, a year:
/// they pay their upkeep, shed their heat and die, and every element and the energy of the world are kept.
#[test]
fn matter_and_energy_are_kept_with_takers() {
    let mut w = testkit::living(8, 1);
    let books = Books::now(&w);
    let said = [0, worldgen::life::PREY_TAKERS_AFTER].map(|after| worldgen::life::place_takers(&mut w, after)).concat();
    assert!(said.len() == TAKER_KINDS.len() && (0..w.mesh.cells().n()).any(|i| of(&w, i).any()), "no takers placed");
    for _ in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
    }
    books.assert_kept(&w, 1e-9);
}

/// Counts are never rounded up: slots of few members, and one of a real count just over `N_WHOLE`, over 50 months
/// with stores for all of them: every count under `N_WHOLE` is whole, no count grows (no births), a slot of none is
/// empty and its matter is on the ground, and the books are kept.
#[test]
fn counts_are_never_rounded_up() {
    let (mut w, i) = start();
    let books = Books::now(&w);
    let t = pcore::contract::place(&w, i).t;
    for (row, n) in [(0, 3.0), (1, 9.0), (COLD_ROW, N_WHOLE + 0.5)] {
        let m = fauna::adult(&TAKER_KINDS[row].genes);
        let store = 60.0 * burnt_a_day(&w, row, m, t) * w.cfg.days_per_month as f64 / per_kg(&w);
        testkit::takers(&mut w, i, row, (n, store));
    }
    let mut was = of(&w, i).groups.map(|m| m.n);
    for k in 0..50 {
        testkit::takers_month(&mut w, i);
        let f = of(&w, i);
        for (g, n) in f.groups.map(|m| m.n).into_iter().enumerate() {
            assert!(n <= was[g], "month {k}, group {g}: {n} members after {}", was[g]);
            assert!(n >= N_WHOLE || n.fract() == 0.0, "month {k}, group {g}: {n} members, not whole");
            assert!(n > 0.0 || f.groups[g].mol == [0.0; fauna::NF], "month {k}, group {g}: a group of none holds {:?}", f.groups[g].mol);
            assert!(n == 0.0 || f.groups[g].mol[BODY] > 0.0, "month {k}, group {g}: members with no body");
        }
        assert!((0..FS).all(|x| f.members(x) > 0.0 || f.root[x] == NO_ROOT), "month {k}: a slot of none is held");
        was = f.groups.map(|m| m.n);
    }
    let left: f64 = of(&w, i).groups.iter().map(|m| m.n).sum();
    println!(
        "members left after 50 months: {left}; living kg {:.3e}",
        (0..FS).map(|x| of(&w, i).groups[x].mol[BODY]).sum::<f64>() * w.chem.subs[10].molar_mass / (1.0 - WET_TISSUE)
    );
    books.assert_kept(&w, 1e-9);
}

/// The take in steps meets the exact answer (Holling's disk law over a month): one eater on one layer falls as
/// ln(D/D0) + a h (D − D0) = −(N/A) T a t (D the layer per m², a the area searched a s, h the handling time a kg, T the
/// working time a day, t in days), found by halving, within 1%; and with two layers the eater switches: of a hard
/// layer it reaches little of it takes far more once the one that filled its time runs out than the month's first rates
/// would give.
#[test]
fn the_take_in_steps_meets_the_exact_answer() {
    let (area, days, a, busy, chew) = (4e6, 30.0, 0.5, 43_200.0, 30.0);
    let (n, d0, breaking) = (200.0, 0.05, 4e4);
    let (taken, ..) = scheme(&[eater(n, (a, busy, chew), 1)], &[(d0 * area, breaking)], area, days);
    let h = breaking / chew;
    let gap = |d: f64| (d / d0).ln() + a * h * (d - d0) + n / area * busy * a * days;
    let (mut lo, mut hi) = (0.0, d0);
    for _ in 0..200 {
        let mid = 0.5 * (lo + hi);
        if gap(mid) > 0.0 {
            hi = mid
        } else {
            lo = mid
        }
    }
    let exact = (d0 - lo) * area;
    println!("one layer: the steps take {:.4e} kg, the exact answer {exact:.4e} kg (left {:.1}%)", taken[0][0], 100.0 * lo / d0);
    assert!(
        (taken[0][0] - exact).abs() <= 0.01 * exact && lo < 0.8 * d0,
        "the steps took {} kg, the exact answer is {exact} kg",
        taken[0][0]
    );
    // A layer that fills its handling time (a D h = 10) and runs out in about ten days, and one it reaches a tenth of.
    let (first_layer, second, w2) = ((0.2 * area, 3e3), (0.01 * area, 3e3), 0.1);
    let mut both = eater(n, (a, busy, chew), 2);
    both.reach[1] = w2;
    let (taken, ..) = scheme(&[both], &[first_layer, second], area, days);
    let slow = 1.0 + a * (first_layer.0 * first_layer.1 + w2 * second.0 * second.1) / area / chew;
    let first = n * busy * a * w2 * second.0 / area / slow * days;
    println!(
        "two layers: the first {:.3e} of {:.3e} kg taken; of the second {:.3e} kg, at the month's first rates {first:.3e} kg",
        taken[0][0], first_layer.0, taken[0][1]
    );
    assert!(taken[0][0] > 0.9 * first_layer.0 && taken[0][1] > 2.0 * first, "the eater did not switch: {:?}", taken[0]);
}

/// An eater's time out eating is its search and its handling (laws.md 3b, `Rate::out`): on a layer its few members
/// barely thin, its searching time and the handling time of what it takes, h a kg, add up to its time out, all of its
/// working time where it may digest all it finds, and the share of it that digests its most where that is less.
#[test]
fn the_time_out_eating_is_search_and_handling() {
    let (area, days, a, busy, chew, breaking) = (4e6, 30.0, 0.5, 43_200.0, 30.0, 4e4);
    let h = breaking / chew;
    for most in [f64::INFINITY, 1e7] {
        let mut x = eater(FEW, (a, busy, chew), 1);
        x.usable = could(most);
        let (taken, searching, eating) = scheme(&[x], &[(0.05 * area, breaking)], area, days);
        let handling = taken[0][0] / (FEW * days) * h;
        println!("most {most:e} J a day: out {:.0} s a day, searching {:.0} s and handling {handling:.0} s", eating[0], searching[0]);
        assert!(
            (eating[0] - (searching[0] + handling)).abs() <= 1e-4 * eating[0],
            "out {} s a day is not search {} s and handling {handling} s",
            eating[0],
            searching[0]
        );
        assert!(
            if most.is_finite() { eating[0] < 0.9 * busy } else { (eating[0] - busy).abs() <= 1e-9 * busy },
            "out {} s a day of {busy} s working",
            eating[0]
        );
    }
}
