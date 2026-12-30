//! The members a boot or a finger kills (`Act::Slay`): an exact count of one group, crushed where they stood or broken
//! and thrown, their remains carried to where they land, the books kept.

use pcore::edit::{Act, Edit};
use pcore::life::{BROKEN, CRUSHED};
use pcore::World;
use worldgen::testkit::{dry_lands, inland, small_world, takers, Books};

/// Members of the small kind (row 0) placed on a cell, and the members a blow names of them.
const MEMBERS: f64 = 1000.0;
const NAMED: f64 = 40.0;

/// The middle of cell `i`, squares.
fn middle(w: &World, i: usize) -> [f64; 2] {
    let [x0, y0, x1, y1] = w.map.bounds(i);
    [(x0 + x1) / 2.0, (y0 + y1) / 2.0]
}

/// What the ground of cell `i` holds, mol.
fn ground(w: &World, i: usize) -> f64 {
    (0..w.chem.ns()).map(|k| w.g(k, i)).sum()
}

/// A boot crushes exactly the members it names where they stood: that many of the group die, counted and told as crushed
/// with no place they lie at, their remains on their own cell's ground, and the books are kept.
#[test]
fn a_stomp_crushes_the_named_members_where_they_stood() {
    let mut w = small_world();
    let i = inland(&w);
    takers(&mut w, i, 0, (MEMBERS, 0.1));
    let (books, before, laid) = (Books::now(&w), w.life.cell_at(i).fauna.groups[0].n, ground(&w, i));
    assert_eq!(w.edit(&[Edit { place: middle(&w, i), act: Act::Slay { group: 0, members: NAMED, cause: CRUSHED, lies: None } }]), [true]);
    books.assert_kept(&w, 1e-9);
    assert_eq!(w.life.cell_at(i).fauna.groups[0].n, before - NAMED);
    assert_eq!(w.counts.takers_died[CRUSHED as usize], NAMED);
    let slain = w.settle().slain;
    assert!(slain.len() == 1 && slain[0].members == NAMED && slain[0].cause == CRUSHED && slain[0].lies.is_none(), "told {slain:?}");
    assert!(ground(&w, i) > laid, "the remains lie on the cell's ground");
}

/// A finger breaks the members it names and throws them: they die of the break, are told with the place they lie at, and
/// their remains are carried from their cell's ground to the ground of the cell they land on, both sides booked.
#[test]
fn a_flick_carries_the_bodies_to_the_cell_they_land_on() {
    let mut w = small_world();
    let from = inland(&w);
    let to =
        dry_lands(&w).into_iter().find(|&j| j != from && w.mesh.cells().around(from).1.contains(&(j as u32))).expect("a dry neighbour");
    takers(&mut w, from, 0, (MEMBERS, 0.1));
    let (books, (there, here)) = (Books::now(&w), (ground(&w, to), ground(&w, from)));
    let lands = middle(&w, to);
    assert_eq!(
        w.edit(&[Edit { place: middle(&w, from), act: Act::Slay { group: 0, members: NAMED, cause: BROKEN, lies: Some(lands) } }]),
        [true]
    );
    books.assert_kept(&w, 1e-9);
    assert_eq!(w.counts.takers_died[BROKEN as usize], NAMED);
    let slain = w.settle().slain;
    assert!(slain.len() == 1 && slain[0].cause == BROKEN && slain[0].lies.is_some(), "told {slain:?}");
    assert!(ground(&w, to) > there, "the bodies' matter lies on the landing cell");
    assert!(ground(&w, from) - here < ground(&w, to) - there, "what the landing cell gained did not stay where they stood");
}
