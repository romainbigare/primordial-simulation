//! What the tests of this file share.

use pcore::cover::{Parts, MATTER, WALL};
use pcore::flame::{self, Bed};
use pcore::store::Node;
use pcore::World;
use worldgen::life::{KINDS, LIGHT_ROW};
use worldgen::testkit::{self, dry_lands, small_world};

/// The remains put on the test's cell, kg a m² of their two parts (body matter, walls): a forest floor's load.
pub(crate) const REMAINS_KG: [f64; 2] = [1.0, 2.0];

/// Strikes a m² of land a year in the tests: so many that a flame lights every region that can burn.
pub(crate) const ALL_STRIKES: f64 = 1.0;

/// How much warmer than the small world's month the test's ground is, K: a hot dry month, its air near the ground far
/// from saturation.
pub(crate) const WARMER: f64 = 15.0;

/// How many times the heat that lights them a heated test adds: enough over the brush's weights falling off its centre.
pub(crate) const HEAT_OVER: f64 = 10.0;

/// A small world with its soil and some cover on its first dry land cell (so its remains have a leaf area), its
/// remains put on that cell, and strikes so dense that what can burn burns; and that cell.
pub(crate) fn start() -> (World, usize) {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = dry_lands(&w)[0];
    testkit::cover(&mut w, i, KINDS[LIGHT_ROW].kg);
    let p = Parts::of(&w.chem).unwrap();
    for (q, kg) in [MATTER, WALL].into_iter().zip(REMAINS_KG) {
        testkit::put_kg_m2(&mut w, p.sub[q], i, kg);
    }
    w.cfg.phys.strikes = ALL_STRIKES;
    (w, i)
}

/// The key liquid of the ground of cell `i` set to `mol`, its ground `WARMER` than the world left it (booked as edits),
/// and Flow's state and the wet ground the laws read found again from them.
pub(crate) fn liquid_to(w: &mut World, i: usize, mol: f64) {
    let (p, t) = (Parts::of(&w.chem).unwrap(), w.t_ground_last(i));
    testkit::set_amount(w, Node::ground(i), p.liquid, mol);
    testkit::hold_ground(w, i, t + WARMER);
    pcore::flow::state(w, true);
    pcore::contract::wet_grounds(w);
}

/// The bed of cell `i` as the flames read it now.
pub(crate) fn bed_of(w: &World, i: usize) -> Bed {
    flame::beds(w, &Parts::of(&w.chem).unwrap(), i)[0].expect("a bed")
}

/// The remains of cell `i` (body matter and walls), mol.
pub(crate) fn remains(w: &World, i: usize) -> [f64; 2] {
    let p = Parts::of(&w.chem).unwrap();
    [MATTER, WALL].map(|q| w.g(p.sub[q], i))
}
