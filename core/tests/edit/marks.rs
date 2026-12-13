//! The marks of a boot and a finger (`Act::Press`): the plants under a print thin by the share of the cell's land it covers, a
//! scrape takes the tall ones and throws them, rain wears a mark away, the books are kept.

use crate::support::plants;
use pcore::edit::{Act, Edit, Mark, HEAP, MARKS_KEPT, PRINT, SCRAPE};
use pcore::World;
use worldgen::testkit::{dry_lands, inland, small_world, Books};

/// A boot's print, m, and how deep it is cut, m.
const SOLE: [f64; 2] = [30.0, 11.0];
const DEEP_M: f64 = 0.1;

/// The middle of cell `i`, squares.
fn middle(w: &World, i: usize) -> [f64; 2] {
    let [x0, y0, x1, y1] = w.map.bounds(i);
    [(x0 + x1) / 2.0, (y0 + y1) / 2.0]
}

/// A print of the sole, pointing east, at `place`.
fn print(place: [f64; 2]) -> Edit {
    Edit { place, act: Act::Press { kind: PRINT, length_m: SOLE[0], width_m: SOLE[1], turn: 0.0, depth_m: DEEP_M, seed: 7, to: None } }
}

/// A planted cell and its plants, mol, and the books.
fn garden() -> (World, usize) {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 30.0);
    (w, i)
}

/// A print kills the plants under it by the share of the cell's land its shape covers, with no new patch (it is under one
/// sample's share), and lays a mark; the dead stay as remains and the books are kept.
#[test]
fn a_print_thins_the_plants_by_the_share_it_covers() {
    let (mut w, i) = garden();
    let (books, before, patches) = (Books::now(&w), plants(&w), w.life.cover(i).patch_count());
    let share =
        Mark { at: [0.0; 2], turn: 0.0, length_m: SOLE[0] as f32, width_m: SOLE[1] as f32, kind: PRINT, depth_m: 0.0, age: 0.0, seed: 0 }
            .area_m2()
            / pcore::contract::land(&w, i);
    assert!(share < w.sample_share(i), "a sole is under a sample");
    assert_eq!(w.edit(&[print(middle(&w, i))]), [true]);
    books.assert_kept(&w, 1e-9);
    assert_eq!(w.life.cover(i).patch_count(), patches, "no patch opens");
    let left = plants(&w) / before;
    assert!((left - (1.0 - share)).abs() < 1e-9, "{left} of the plants are left, the print covers {share}");
    assert!(w.marks.len() == 1 && w.marks[0].kind == PRINT && w.marks[0].age == 0.0, "{:?}", w.marks);
}

/// A scrape thrown to another cell lays a scrape mark and, where it tore tall plants away, a heap mark at the landing, and
/// carries their dead matter there; the books are kept.
#[test]
fn a_scrape_throws_what_it_tore_to_the_cell_it_lands_in() {
    let (mut w, from) = garden();
    let to = dry_lands(&w).into_iter().find(|&j| j != from && w.mesh.cells().around(from).1.contains(&(j as u32))).expect("a neighbour");
    let books = Books::now(&w);
    let act = Act::Press { kind: SCRAPE, length_m: 400.0, width_m: 7.0, turn: 0.3, depth_m: DEEP_M, seed: 3, to: Some(middle(&w, to)) };
    assert_eq!(w.edit(&[Edit { place: middle(&w, from), act }]), [true]);
    books.assert_kept(&w, 1e-9);
    let kinds: Vec<u8> = w.marks.iter().map(|m| m.kind).collect();
    assert!(kinds == [SCRAPE, HEAP], "{kinds:?}");
}

/// Rain wears a mark by its depth of rain over the depth that wears it away, and a mark worn away is dropped; the most
/// worn goes first when more than `MARKS_KEPT` are laid.
#[test]
fn a_mark_wears_away_by_rain_and_is_dropped() {
    let (mut w, i) = garden();
    let books = Books::now(&w);
    assert_eq!(w.edit(&[print(middle(&w, i))]), [true]);
    let per_mol = w.chem.molar_volume(pcore::life::Parts::of(&w.chem).expect("life").liquid, pcore::chem::Phase::Liquid);
    // (A rate that wears a mark 0.4 of the way in a month.)
    let month = w.cfg.calendar().month as f64;
    w.rain[i] = (0.4 * w.cfg.edit_mark_rain_m * DEEP_M / (month * per_mol)) as f32;
    w.wear_marks();
    assert!((w.marks[0].age - 0.4).abs() < 1e-3, "{}", w.marks[0].age);
    w.wear_marks();
    assert!((w.marks[0].age - 0.8).abs() < 1e-3);
    w.wear_marks();
    assert!(w.marks.is_empty(), "a worn mark is dropped");
    books.assert_kept(&w, 1e-9);
    let mid = middle(&w, i);
    let prints: Vec<Edit> = (0..=MARKS_KEPT).map(|_| print(mid)).collect();
    w.edit(&prints[..MARKS_KEPT]);
    w.marks[3].age = 0.9;
    w.marks[3].seed = 99;
    w.edit(&prints[MARKS_KEPT..]);
    assert!(w.marks.len() == MARKS_KEPT && w.marks.iter().all(|m| m.seed != 99), "the most worn is dropped");
}
