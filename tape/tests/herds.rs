//! The takers of every cell (`tape::herds`): the cells that hold takers, each with its edges and its slots' kinds, members,
//! masses and the genes the page tells kinds by, read from the world.

use pcore::fauna::{COAT, ENZYME, KEEP, MASS, REACH};
use worldgen::life::TAKER_KINDS;
use worldgen::testkit;

/// Reads the list in order.
struct Read<'a>(&'a [u8]);

impl Read<'_> {
    fn word(&mut self) -> [u8; 4] {
        let (head, rest) = self.0.split_at(4);
        self.0 = rest;
        head.try_into().unwrap()
    }
    fn u32(&mut self) -> u32 {
        u32::from_le_bytes(self.word())
    }
    fn f32(&mut self) -> f32 {
        f32::from_le_bytes(self.word())
    }
}

#[test]
fn the_list_holds_each_cell_with_takers_and_their_slots() {
    let (mut w, i) = testkit::start();
    assert_eq!(tape::herds(&w), 0u32.to_le_bytes(), "no takers, an empty list of cells");

    let (members, row) = (120.0, 1);
    testkit::takers(&mut w, i, row, (members, 0.1));
    let bytes = tape::herds(&w);
    let words = bytes.len() / 4;
    assert_eq!(words, 1 + tape::CELL_WORDS + tape::SLOT_WORDS, "one cell, one slot");

    let mut r = Read(&bytes);
    assert_eq!((r.u32(), r.u32()), (1, i as u32));
    let edges = w.map.bounds(i).map(|v| v as f32);
    assert_eq!([r.f32(), r.f32(), r.f32(), r.f32()], edges);
    assert_eq!(r.u32(), 1, "one slot");
    let (slot, root) = (r.u32() as usize, r.u32());
    assert_eq!(root, row as u32, "the starting kind it descends from");
    let (adults, young, adult_kg, young_kg) = (r.f32(), r.f32(), r.f32(), r.f32());
    assert_eq!((adults as f64, young), (members, 0.0));
    let genes = TAKER_KINDS[row].genes;
    let mass = 10f64.powf(genes[MASS] as f64);
    assert!((adult_kg as f64 / mass - 1.0).abs() < 0.1, "an adult of {adult_kg} kg for a gene of {mass} kg");
    assert_eq!(young_kg, 0.0, "no young, no mass to say");
    assert_eq!([r.f32(), r.f32(), r.f32(), r.f32()], [REACH, KEEP, COAT, ENZYME].map(|g| genes[g]));
    assert!(r.0.is_empty(), "nothing after the last record");
    assert!(w.life.cell_at(i).fauna.held().eq([slot]), "the slot it names holds them");
}
