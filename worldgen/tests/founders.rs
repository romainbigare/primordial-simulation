//! The first of the people (laws.md 5).

use pcore::body::{self, Each, Newcomers};
use pcore::fauna;
use pcore::life::Situated;
use pcore::World;
use worldgen::life::{founder_genes, place_founders, FOUNDER_CARE, FOUNDER_ROOT};
use worldgen::testkit::{self, Books};

fn records(w: &World) -> Vec<(usize, Situated)> {
    (0..w.mesh.cells().n()).flat_map(|i| w.life.cell_at(i).situated.clone().into_iter().map(move |g| (i, g))).collect()
}

/// The island a year old with a grown sward on its dry cells.
fn swards() -> World {
    let mut w = testkit::living(16, 12);
    testkit::dry_lands(&w).into_iter().for_each(|i| testkit::cover(&mut w, i, 0.5));
    w
}

fn saved(w: &World) -> Vec<u8> {
    bincode::serialize(w).expect("a world serialises")
}

#[test]
fn four_bands_stand_on_four_cells_of_dry_ground_with_the_books_kept() {
    let place = || {
        let mut w = swards();
        let books = Books::now(&w);
        place_founders(&mut w, FOUNDER_CARE);
        books.assert_kept(&w, 1e-9);
        assert_eq!(pcore::check::broken(&w), None);
        w
    };
    let mut w = place();
    assert!(saved(&w) == saved(&place()), "twice the same");
    let found = records(&w);
    let mut cells: Vec<usize> = found.iter().map(|x| x.0).collect();
    cells.dedup();
    assert_eq!((found.len(), cells.len()), (20, 4));
    for (cell, g) in &found {
        assert!(g.root == FOUNDER_ROOT && g.members() == 5.0 && w.cell_under(g.at) == *cell);
        assert!(pcore::contract::dry_place(&w, *cell, 0.5).is_some(), "cell {cell}");
    }
    pcore::step(&mut w);
    assert_eq!(pcore::check::broken(&w), None);
}

#[test]
fn looking_for_a_place_leaves_the_month_that_follows_as_it_was() {
    let mut plain = swards();
    let mut looked = testkit::copy(&plain);
    let genes = founder_genes();
    let kg = fauna::adult(&genes);
    let who =
        Newcomers { at: [0.0; 2], genes, care: [1.0, 0.4], root: FOUNDER_ROOT, adults: (2, Each { kg, store: 0.3 * kg }), young: &[] };
    // (Both at the start of a month, as for any placing from outside.)
    pcore::month_start(&mut plain);
    pcore::month_start(&mut looked);
    assert!(body::best_place(&mut looked, &who).is_some());
    pcore::step(&mut plain);
    pcore::step(&mut looked);
    assert!(saved(&plain) == saved(&looked));
}
