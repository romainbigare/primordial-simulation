//! A body needs energy to burn and store, and body matter to build with (laws.md 3b): the two diets of an eater's day.

use crate::support::eater;
use pcore::fauna::{take, Use};

/// An eater's month of two layers of `energy` J a kg each, of that `matter` J a kg of body matter, far more of each than it
/// can use, of 1 member that searches 1 m²/s for 40000 s a day and can use `usable`: the J a day it takes of the energy of
/// each layer, and its time out eating, s a day.
fn a_month(usable: Use, energy: [f64; 2], matter: [f64; 2]) -> ([f64; 2], f64) {
    let (area, days) = (1e6, 30.0);
    let layers = take::Forage {
        prey: &[None, None],
        screen: &[0.0, 0.0],
        stock: &[1e7, 1e7],
        breaking: &[1e3, 1e3],
        energy: &energy,
        matter: &matter,
        walls: &[0.0, 0.0],
        per_wall: 0.0,
        chewed: 0.0,
        opened: 0.5,
    };
    let x = take::Eater { usable, ..eater(1.0, (1.0, 40_000.0, 100.0), 2) };
    let (taken, _, out) = take::scheme(&[x], &layers, area, days);
    (std::array::from_fn(|l| taken[0][l] * energy[l] / days), out[0])
}

/// A use of `energy` J and `matter` J of body matter a day, of a gut that takes up `most` J.
fn uses(energy: f64, matter: f64, most: f64) -> Use {
    Use { energy, matter, most }
}

/// Two layers: the one that pays, rich in fuel and with no body matter; and one that pays a fifth as much, half of it body
/// matter.
const TWO: ([f64; 2], [f64; 2]) = ([1e6, 2e5], [0.0, 1e5]);

/// One short of body matter eats the layer that holds it as far as it lacks it, and that much less of the layer that pays,
/// so that nothing is over what it can use: what it digests is both needs.
#[test]
fn an_eater_short_of_matter_meets_both_needs_with_nothing_over() {
    let (got, out) = a_month(uses(4e6, 1e6, f64::INFINITY), TWO.0, TWO.1);
    let (without, _) = a_month(uses(4e6, 0.0, f64::INFINITY), TWO.0, TWO.1);
    assert_eq!(without[1], 0.0, "the layer of body matter paid: {without:?}");
    assert!((got[0] - 3e6).abs() <= 1e-3 * 3e6 && (got[1] - 2e6).abs() <= 1e-3 * 2e6, "{got:?} J a day");
    assert!((got[0] + got[1] - 5e6).abs() <= 1e-3 * 5e6 && out < 40_000.0, "{got:?} J a day, out {out} s");
}

/// No day digests more than the gut takes up: energy comes first, and body matter takes what room that leaves.
#[test]
fn a_day_digests_no_more_than_the_gut_takes_up() {
    let (small, _) = a_month(uses(4e6, 1e6, 3e6), TWO.0, TWO.1);
    assert!((small[0] - 3e6).abs() <= 1e-3 * 3e6 && small[1] <= 1e-3 * 3e6, "{small:?} J a day");
    let (room, _) = a_month(uses(4e6, 1e6, 4.5e6), TWO.0, TWO.1);
    assert!((room[0] - 3.5e6).abs() <= 1e-3 * 3.5e6 && (room[1] - 1e6).abs() <= 1e-3 * 1e6, "{room:?} J a day");
    for (most, got) in [(3e6, small), (4.5e6, room)] {
        assert!(got[0] + got[1] <= most * (1.0 + 1e-9), "{got:?} over {most:e}");
    }
}

/// With body matter not short the day is one diet: the take is that of one who can use as much energy and needs no matter.
#[test]
fn with_body_matter_to_spare_the_day_is_one_diet() {
    let (energy, matter) = ([1e6, 8e5], [6e5, 1e5]);
    let (two, out) = a_month(uses(4e6, 1e6, f64::INFINITY), energy, matter);
    let (one, out_one) = a_month(uses(5e6, 0.0, f64::INFINITY), energy, matter);
    assert!((0..2).all(|l| (two[l] - one[l]).abs() <= 1e-9 * one[l]), "{two:?} and {one:?} J a day");
    assert!((out - out_one).abs() <= 1e-9 * out_one && out < 40_000.0, "out {out} and {out_one} s a day");
}
