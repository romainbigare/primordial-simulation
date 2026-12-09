//! The takers of every cell (`tape::herds`): the cells that hold takers, each with its edges and its slots' kinds, members,
//! masses and the genes the page tells kinds by, read from the world.

use pcore::fauna::{TakerFlow, TakerKill, COAT, ENZYME, KEEP, MASS, REACH, ROAM, STRENGTH};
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
    assert_eq!(tape::herds(&w), [0u32.to_le_bytes(); 3].concat(), "no takers, no cells, no lots landed and no kills");

    let (members, row) = (120.0, 1);
    testkit::takers(&mut w, i, row, (members, 0.1));
    let bytes = tape::herds(&w);
    let words = bytes.len() / 4;
    assert_eq!(words, 1 + tape::CELL_WORDS + tape::SLOT_WORDS + 2, "one cell, one slot, no lots landed and no kills");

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
    assert_eq!([r.f32(), r.f32(), r.f32(), r.f32(), r.f32()], [REACH, KEEP, COAT, ENZYME, STRENGTH].map(|g| genes[g]));
    assert!((r.f32() as f64 / 10f64.powf(genes[ROAM] as f64) - 1.0).abs() < 1e-6, "its home range in metres");
    let walk = r.f32() as f64;
    assert!(walk > 0.0 && walk <= (0.25 * 9.81 * w.cfg.phys.stand_lengths * (mass / 1e3).cbrt()).sqrt() * 1.1, "an adult walks at Froude 0.25 of its hip height, at most");
    assert_eq!(r.f32(), 0.0, "no month ran: no search speed");
    let (run, stand, per_m) = (r.f32(), r.f32(), r.f32());
    assert!(run as f64 > walk && stand > 0.0 && per_m > 0.0, "it gallops faster than it walks, stands up and pays for its steps");
    assert_eq!((r.f32(), r.f32()), (0.0, 0.0), "no month ran: no time out, no trips");
    assert!(r.f32() > 0.0, "its upkeep at rest");
    assert_eq!(r.u32(), i as u32, "no month ran: its own cell");
    assert!(r.f32() > run, "its top sprint is above its gallop");
    assert!(r.f32() as f64 >= walk && walk > 0.0, "its walk at the full pace of its work is at least the walk it keeps");
    assert_eq!((r.u32(), r.u32()), (0, 0), "no lot landed, no kill");
    assert!(r.0.is_empty(), "nothing after the last record");
    assert!(w.life.cell_at(i).fauna.held().eq([slot]), "the slot it names holds them");
}

/// The word of a slot's record that holds its drinks a day, and the one that holds the cell it fetches liquid from.
const DRINKS_WORD: usize = 18;
const FROM_WORD: usize = 20;

/// A slot that drinks only its own cell's liquid (a pond a metre deep stands on it) drinks: its drinks a day are over
/// 0 and the cell it drinks from is its own (`fauna::way::drinks`, docs/tape.md).
#[test]
fn a_slot_that_drinks_its_own_cells_liquid_drinks() {
    let (mut w, i) = testkit::start();
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    testkit::takers(&mut w, i, 1, (120.0, 0.1));
    testkit::takers_month(&mut w, i);
    let bytes = tape::herds(&w);
    let word = |k: usize| -> [u8; 4] { bytes[4 * k..4 * k + 4].try_into().unwrap() };
    let slot = 1 + tape::CELL_WORDS;
    let (drinks, from) = (f32::from_le_bytes(word(slot + DRINKS_WORD)), u32::from_le_bytes(word(slot + FROM_WORD)));
    println!("{drinks} drinks a day, from cell {from} (its own: {i})");
    assert!(drinks > 0.0 && drinks.is_finite(), "{drinks} drinks a day of its own cell's liquid");
    assert_eq!(from as usize, i, "it drinks its own cell's liquid");
}

#[test]
fn the_lots_that_landed_follow_the_cells() {
    let (mut w, i) = testkit::start();
    let flow = TakerFlow { from: i as u32, from_slot: 2, to: 7, to_slot: 5, members: 3.5 };
    w.counts.taker_flows.push(flow);
    let bytes = tape::herds(&w);
    let mut r = Read(&bytes);
    assert_eq!(r.u32(), 0, "no cell holds takers");
    assert_eq!(r.u32(), 1, "one lot landed");
    assert_eq!([r.u32(), r.u32(), r.u32(), r.u32()], [flow.from, flow.from_slot, flow.to, flow.to_slot]);
    assert_eq!(r.f32() as f64, flow.members);
    assert_eq!(r.u32(), 0, "no kill");
    assert!(r.0.is_empty(), "nothing after the last lot");
    assert_eq!(bytes.len() / 4, 3 + tape::FLOW_WORDS);
}

#[test]
fn the_kills_follow_the_lots() {
    let (mut w, i) = testkit::start();
    let kill = TakerKill { cell: i as u32, prey_group: 9, eater_group: 4, members: 2.25 };
    w.counts.taker_kills.push(kill);
    let bytes = tape::herds(&w);
    let mut r = Read(&bytes);
    assert_eq!((r.u32(), r.u32(), r.u32()), (0, 0, 1), "no cell, no lot, one kill");
    assert_eq!([r.u32(), r.u32(), r.u32()], [kill.cell, kill.prey_group, kill.eater_group]);
    assert_eq!(r.f32() as f64, kill.members);
    assert!(r.0.is_empty(), "nothing after the last kill");
    assert_eq!(bytes.len() / 4, 3 + tape::KILL_WORDS);
}
