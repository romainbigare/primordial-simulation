//! A leaf freezes at its own limit (laws.md 3, "Deaths").

use crate::support::{grown, TREE_ROW};
use pcore::cover::{self, FROST, LMA};
use pcore::life::PHASE;
use pcore::World;
use worldgen::testkit::{self};

/// The mean of the month, K above the key liquid's melting point: its coldest night lies far below a thin leaf's limit.
const ABOVE_MELT: f64 = 2.0;

/// How far below the month's coldest night the plants' frost gene lies, K: their stems and buds are never touched.
const HARDY_BY: f64 = 20.0;

/// The share of its plants a stand keeps through the month, at least: only its own wear and thinning take any.
const STAY: f64 = 0.99;

/// A tree stand grown in cell `i` of `w`, its leaves of mass per area `lma` kg/m² and its frost gene `HARDY_BY` below
/// the coldest night of a month at `ABOVE_MELT`, then through that month with no light, so no leaf pays and none is built anew (`cover::live`): its capture area and its plants
/// before and after, and the kg its leaves lost to frost.
fn through_a_cold_month(w: &World, i: usize, lma: f64) -> ([f64; 2], [f64; 2], f64) {
    let (ph, p) = (&w.cfg.phys, cover::Parts::of(&w.chem).expect("cover parts"));
    let (mm, dt, melt) = (p.mm(&w.chem), w.cfg.calendar().month as f64, w.chem.subs[p.liquid].melt);
    let mut c = w.life.cover(i).clone();
    let x = c.held().max_by(|&a, &b| c.built(&mm, a).total_cmp(&c.built(&mm, b))).expect("a stand");
    c.genes[x][LMA] = lma.log10() as f32;
    c.genes[x][FROST] = (ph.coldest_night(melt + ABOVE_MELT, melt) - HARDY_BY) as f32;
    let before = ([c.leaf(&mm, x)], c.count(x));
    let a = testkit::garden(w, &c, (melt + ABOVE_MELT, 1.0, 0.0, 0));
    let mut counts = w.counts.clone();
    cover::live(w, &mut c, &p, &a, (i, dt), &mut counts);
    ([before.0[0], c.leaf(&mm, x)], [before.1, c.count(x)], counts.cover_lost[PHASE as usize])
}

/// In a month whose coldest night lies between a thin leaf's limit and its plant's frost gene (laws.md 3), a stand of
/// thin leaves (leaf mass per area `lma_thin`) loses its leaves and keeps its plants, the loss counted as frozen; a
/// stand of hard leaves (`lma_hard`), as hardy as its plants, keeps its leaves.
#[test]
fn a_cold_night_kills_thin_leaves_and_spares_hard_ones() {
    let (mut w, i) = grown(TREE_ROW, 5.0, 8);
    w.cfg.phys.leaf_thin_k = pcore::Physics::default().leaf_thin_k;
    let ph = &w.cfg.phys;
    let (thin, hard) = (through_a_cold_month(&w, i, ph.lma_thin), through_a_cold_month(&w, i, ph.lma_hard));
    println!("leaf m2, plants, frozen kg: thin {thin:?}, hard {hard:?}");
    assert!(thin.0[0] > 0.0 && hard.0[0] > 0.0, "a stand with no leaves");
    assert!(thin.0[1] < 0.05 * thin.0[0] && thin.2 > 0.0, "thin leaves kept through the night, or their loss not counted");
    assert!(hard.0[1] > 0.5 * hard.0[0] && hard.2 == 0.0, "hard leaves died of a night their plants survive");
    assert!(thin.1[1] > STAY * thin.1[0] && hard.1[1] > STAY * hard.1[0], "plants died of a night their frost gene survives");
}
