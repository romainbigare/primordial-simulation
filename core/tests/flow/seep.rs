//! A channel gives to the ground it crosses: the liquid a channel runs with fills the store under it (laws.md 1.2).

use crate::support::store_m3;
use pcore::World;
use worldgen::testkit::{dry_channel, Books};

/// Months a channel is poured in each test, and the liquid poured each month on the island's highest cell, m³.
const POURED: (usize, f64) = (6, 3e8);

/// A dry island with a channel (`dry_channel`) over stores empty (`full`: full), as it is with the bed's conductivity `seep`
/// m/s (none: no channel loses, and the stores give nothing back).
fn channel(full: bool, seep: f64) -> (World, Books) {
    let mut w = worldgen::testkit::squares(3, 16, 16);
    w.cfg.phys.bed_seep = seep;
    let books = Books::now(&w);
    dry_channel(&mut w, full, POURED);
    (w, books)
}

/// The liquid in the stores of all cells, m³, and of the most one holds.
fn stored(w: &World) -> (f64, f64) {
    let v: Vec<f64> = (0..w.mesh.cells().n()).map(|i| store_m3(w, i)).collect();
    (v.iter().sum(), v.iter().copied().fold(0.0, f64::max))
}

/// A channel over empty stores gives to them: the stores of the island hold more than with no bed exchange (the liquid that
/// sinks from the pores is the same), none holds more than it can, and the books close, with nothing rounded away.
#[test]
fn a_channel_over_empty_stores_fills_them_and_the_books_close() {
    let ((w, books), (control, _)) = (channel(false, pcore::Physics::default().bed_seep), channel(false, 0.0));
    let (with, none) = (stored(&w), stored(&control));
    let full = w.cfg.phys.bed_porosity * w.cfg.phys.bed_depth * w.mesh.cells().area()[0];
    assert!(with.0 > 1.05 * none.0, "the stores hold {:e} m3, and {:e} with no exchange", with.0, none.0);
    assert!(with.1 <= full * (1.0 + 1e-9), "a store holds {:e} m3 of {full:e}", with.1);
    books.assert_kept(&w, 1e-9);
    assert!(
        w.counts.rounded[0] <= control.counts.rounded[0],
        "{:?} mol rounded away, {:?} with no exchange",
        w.counts.rounded,
        control.counts.rounded
    );
}

/// Over stores that are full a channel adds nothing to them: no store holds more than it can, and the stores hold no more
/// than with no bed exchange (which gives nothing back either).
#[test]
fn a_channel_over_full_stores_adds_nothing() {
    let ((w, books), (control, _)) = (channel(true, pcore::Physics::default().bed_seep), channel(true, 0.0));
    let (with, none) = (stored(&w), stored(&control));
    let full = w.cfg.phys.bed_porosity * w.cfg.phys.bed_depth * w.mesh.cells().area()[0];
    books.assert_kept(&w, 1e-9);
    assert!(with.1 <= full * (1.0 + 1e-9), "a store holds {:e} m3 of {full:e}", with.1);
    assert!(with.0 <= none.0 * (1.0 + 1e-9), "the stores gained: {:e} m3, against {:e} m3", with.0, none.0);
}
