//! The takers of every cell, slot by slot, for a viewer that draws them as herds of single animals (laws.md 3b, docs/tape.md).
//! Read from the world, nothing written. A shell hands it out with each frame.
//!
//! The list is little-endian words of 32 bits: `u32` cells that hold takers, then for each cell `u32` its index, `f32`
//! its west, north, east and south edges in squares, `u32` its slots of takers in use, then each slot: `u32` its slot,
//! `u32` the starting kind it descends from, `f32` its adults and its young (members), `f32` the adult mass of its
//! kind (`fauna::adult`: its `MASS` gene, the same for every member, young or old) and the living mass of a young member, kg
//! (0 where it has none), and its genes the viewer draws a kind from: `f32` the middle
//! of the band of heights it searches (`fauna::REACH`, log10 m), the body temperature it keeps (`fauna::KEEP`, K), the
//! insulation of its coat (`fauna::COAT`, a share of `Physics::r_coat`), the capacity of its gut to split walls
//! (`fauna::ENZYME`, log10 mol per kg living per s) and its strength (`fauna::STRENGTH`: over 0, it takes prey);
//! then, of an adult (where it holds none, of one of its `MASS` gene) on its cell's ground: `f32` the radius of its home
//! range, m (`fauna::ROAM`: where the viewer lays its herds' ways), its walking speed at the work its body keeps there, m/s
//! (`fauna::stride`), its speed while it searches and eats, m/s, the height it stands, m, the work of a metre of its walk,
//! J, the share of the day it is out eating, searching and handling, its drinks a day, its upkeep at rest without its gut,
//! W (the search speed, the share out and the drinks are 0 where the cell ran no month since the world was made or
//! loaded, `fauna::TakerDay`), its top sprint at the work its body keeps, m/s (`fauna::stride`), and its walking speed at
//! the full pace of its work, m/s (`fauna::walk_speed`: its walk over the share of its work its body keeps).
//!
//! After the cells, the lots that landed in another cell in the last month (`fauna::deliver`): `u32` their number, then for
//! each `u32` the cell they left, `u32` the slot they left, `u32` the cell they joined, `u32` the slot they joined and
//! `f32` their members. A reader that stops after the cells does not see them.
//!
//! After the lots, the members the takers killed in the last month (`fauna::kill`): `u32` the number of records, then for
//! each `u32` the cell, `u32` the group of its prey, `u32` the group of the eaters that killed them (a group is a slot's adults,
//! 0 to `slots` - 1, or its young, `slots` on; the eaters and the prey of a cell are groups of that cell) and `f32` the members
//! killed.

use crate::layout::words;
use pcore::fauna::{self, COAT, ENZYME, KEEP, REACH, ROAM, STRENGTH};
use pcore::life::Parts;
use pcore::World;
use std::collections::HashMap;

words! {
    /// The words of a cell's record before its slots, by the names the page reads them under (`HERD_CELL`).
    CellWord { cell, west, north, east, south, slots }
}
words! {
    /// The words of a slot's record (`HERD_SLOT`).
    SlotWord { slot, root, adults, young, adultKg, youngKg, reach, keep, coat, enzyme, strength, roamM, walkMs, forageMs, standM, perMJ, work, drinksPerDay, restW, sprintMs, warmMs }
}
words! {
    /// The words of a landed lot's record (`HERD_FLOW`).
    FlowWord { from, fromSlot, to, toSlot, members }
}
words! {
    /// The words of a kill's record (`HERD_KILL`).
    KillWord { cell, preyGroup, eaterGroup, members }
}

/// Words a cell's record holds before its slots.
pub const CELL_WORDS: usize = CellWord::NAMES.len();
/// Words a slot's record holds.
pub const SLOT_WORDS: usize = SlotWord::NAMES.len();
/// Words a landed lot's record holds.
pub const FLOW_WORDS: usize = FlowWord::NAMES.len();
/// Words a kill's record holds.
pub const KILL_WORDS: usize = KillWord::NAMES.len();

/// The takers of every cell of world `w` that holds any, cell by cell in their order (the module's list); empty where
/// life has no parts to make a body of.
pub fn herds(w: &World) -> Vec<u8> {
    let mut out = Out(Vec::new());
    let Some(p) = Parts::of(&w.chem) else { return out.0 };
    let mm = fauna::mm(&w.chem, &p);
    let held: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| w.life.cell_at(i).fauna.any()).collect();
    let days: HashMap<(u32, u32), &fauna::TakerDay> = w.counts.taker_days.iter().map(|d| ((d.cell, d.slot), d)).collect();
    out.u32(held.len() as u32);
    for i in held {
        let (f, t) = (&w.life.cell_at(i).fauna, w.t_ground_last(i));
        let slots: Vec<usize> = f.held().collect();
        let mut cell = Record::<CELL_WORDS>::new();
        cell.u32(CellWord::cell, i as u32);
        let [west, north, east, south] = w.map.bounds(i);
        [(CellWord::west, west), (CellWord::north, north), (CellWord::east, east), (CellWord::south, south)]
            .into_iter()
            .for_each(|(word, v)| cell.f32(word, v));
        cell.u32(CellWord::slots, slots.len() as u32);
        out.record(&cell);
        for x in slots {
            let each = |g: usize| f.groups[g].member_mass(&mm);
            let mass_kind = fauna::adult(&f.genes[x]);
            let mass = if each(x) > 0.0 { each(x) } else { mass_kind };
            let s = fauna::stride(w, &p, (&f.kind(x % fauna::FS, fauna::Rates::animals(&w.cfg.phys)), mass), t);
            let day = days.get(&(i as u32, x as u32));
            let mut slot = Record::<SLOT_WORDS>::new();
            slot.u32(SlotWord::slot, x as u32);
            slot.u32(SlotWord::root, f.root[x]);
            let numbers = [
                (SlotWord::adults, f.groups[x].n),
                (SlotWord::young, f.groups[fauna::FS + x].n),
                (SlotWord::adultKg, mass_kind),
                (SlotWord::youngKg, each(fauna::FS + x)),
                (SlotWord::roamM, 10f64.powf(f.genes[x][ROAM] as f64)),
                (SlotWord::walkMs, s.walk),
                (SlotWord::forageMs, day.map_or(0.0, |d| d.forage)),
                (SlotWord::standM, s.stand),
                (SlotWord::perMJ, s.per_m),
                (SlotWord::work, day.map_or(0.0, |d| d.out)),
                (SlotWord::drinksPerDay, day.map_or(0.0, |d| d.drinks)),
                (SlotWord::restW, s.rest),
                (SlotWord::sprintMs, s.sprint),
                (SlotWord::warmMs, fauna::walk_speed(w, mass)),
            ];
            numbers.into_iter().for_each(|(word, v)| slot.f32(word, v));
            let genes = [
                (SlotWord::reach, REACH),
                (SlotWord::keep, KEEP),
                (SlotWord::coat, COAT),
                (SlotWord::enzyme, ENZYME),
                (SlotWord::strength, STRENGTH),
            ];
            genes.into_iter().for_each(|(word, g)| slot.f32(word, f.genes[x][g] as f64));
            out.record(&slot);
        }
    }
    out.u32(w.counts.taker_flows.len() as u32);
    for t in &w.counts.taker_flows {
        let mut lot = Record::<FLOW_WORDS>::new();
        [(FlowWord::from, t.from), (FlowWord::fromSlot, t.from_slot), (FlowWord::to, t.to), (FlowWord::toSlot, t.to_slot)]
            .into_iter()
            .for_each(|(word, v)| lot.u32(word, v));
        lot.f32(FlowWord::members, t.members);
        out.record(&lot);
    }
    out.u32(w.counts.taker_kills.len() as u32);
    for k in &w.counts.taker_kills {
        let mut kill = Record::<KILL_WORDS>::new();
        [(KillWord::cell, k.cell), (KillWord::preyGroup, k.prey_group), (KillWord::eaterGroup, k.eater_group)]
            .into_iter()
            .for_each(|(word, v)| kill.u32(word, v));
        kill.f32(KillWord::members, k.members);
        out.record(&kill);
    }
    out.0
}

/// A record being made: its words' bits, each set by its name (a word no one sets stays 0).
struct Record<const N: usize>([u32; N]);

impl<const N: usize> Record<N> {
    fn new() -> Self {
        Record([0; N])
    }
    fn u32(&mut self, word: impl Into<usize>, v: u32) {
        self.0[word.into()] = v;
    }
    fn f32(&mut self, word: impl Into<usize>, v: f64) {
        self.0[word.into()] = (v as f32).to_bits();
    }
}

/// The list being written.
struct Out(Vec<u8>);

impl Out {
    fn u32(&mut self, v: u32) {
        self.0.extend(v.to_le_bytes());
    }
    fn record<const N: usize>(&mut self, r: &Record<N>) {
        r.0.iter().for_each(|&v| self.u32(v));
    }
}
