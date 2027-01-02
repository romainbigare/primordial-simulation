//! Where a record that comes from outside would live (laws.md 5).

use crate::{genes, middle};
use pcore::body::{self, Each, Newcomers};
use pcore::fauna;
use pcore::World;
use worldgen::testkit;

/// Two adults of the trial's kind who walk a day's way.
fn newcomers() -> Newcomers<'static> {
    let mut genes = genes();
    genes[fauna::ROAM] = 3.9;
    let kg = fauna::adult(&genes);
    Newcomers { at: [0.0; 2], genes, care: [1.0, 0.4], root: 6, adults: (2, Each { kg, store: 0.3 * kg }), young: &[] }
}

/// A bare island with a sward on two dry cells far apart, at the start of a month.
fn two_swards() -> (World, [usize; 2]) {
    let mut w = testkit::small_world();
    let cells = testkit::dry_lands(&w);
    let far = |a: usize, b: usize| (middle(&w, a)[0] - middle(&w, b)[0]).hypot(middle(&w, a)[1] - middle(&w, b)[1]);
    let i = testkit::inland(&w);
    let j = *cells.iter().max_by(|&&a, &&b| far(a, i).total_cmp(&far(b, i))).expect("land");
    [i, j].iter().for_each(|&c| testkit::cover(&mut w, c, 0.5));
    pcore::month_start(&mut w);
    (w, [i, j])
}

#[test]
fn a_cell_with_liquid_in_reach_beats_an_equal_one_without_it() {
    for wet in 0..2 {
        let (mut w, at) = two_swards();
        // (No open liquid on the island but beside one of the two.)
        w.liquid_month.fill(0.0);
        w.life.env.iter_mut().for_each(|e| e[1] = 0.0);
        let beside = w.mesh.cells().around(at[wet]).1[0] as usize;
        w.life.env[beside][1] = 1.0;
        let found = body::best_place(&mut w, &newcomers()).expect("a place").0;
        assert_eq!(found, at[wet], "the swards are {at:?}");
    }
}

#[test]
fn the_next_to_come_goes_elsewhere_and_nothing_else_changes() {
    let (mut w, _) = two_swards();
    let (first, at) = body::best_place(&mut w, &newcomers()).expect("a place");
    let before = bincode::serialize(&w).expect("a world serialises");
    assert_eq!(body::best_place(&mut w, &newcomers()), Some((first, at)), "twice the same");
    assert_eq!(bincode::serialize(&w).expect("a world serialises"), before);
    body::introduce(&mut w, &Newcomers { at, ..newcomers() }).expect("a record");
    let second = body::best_place(&mut w, &newcomers()).expect("a place").0;
    assert!(second != first);
}
