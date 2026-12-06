//! The takers of every cell, slot by slot, for a viewer that draws them as herds of single animals (laws.md 3b, docs/tape.md).
//! Read from the world, nothing written. A shell hands it out with each frame.
//!
//! The list is little-endian words of 32 bits: `u32` cells that hold takers, then for each cell `u32` its index, `f32`
//! its west, north, east and south edges in squares, `u32` its slots of takers in use, then each slot: `u32` its slot,
//! `u32` the starting kind it descends from, `f32` its adults and its young (members), `f32` the living mass of an
//! adult and of a young member, kg (0 where it has none), and its genes the viewer draws a kind from: `f32` the middle
//! of the band of heights it searches (`fauna::REACH`, log10 m), the body temperature it keeps (`fauna::KEEP`, K), the
//! insulation of its coat (`fauna::COAT`, a share of `Physics::r_coat`), the capacity of its gut to split walls
//! (`fauna::ENZYME`, log10 mol per kg living per s), its strength (`fauna::STRENGTH`: over 0, it takes prey) and the radius
//! of its home range (`fauna::ROAM`, log10 m: where the viewer lays its herds' ways);
//! then `f32` the walking speed of an adult, m/s (`fauna::walk_speed`; where it holds none, of an adult of its `MASS` gene).
//!
//! After the cells, the lots that landed in another cell in the last month (`fauna::land`): `u32` their number, then for
//! each `u32` the cell they left, `u32` the slot they left, `u32` the cell they joined, `u32` the slot they joined and
//! `f32` their members. A reader that stops after the cells does not see them.
//!
//! After the lots, the members the takers killed in the last month (`fauna::kill`): `u32` the number of records, then for
//! each `u32` the cell, `u32` the group of its prey, `u32` the group of the eaters that killed them (a group is a slot's adults,
//! 0 to `slots` - 1, or its young, `slots` on; the eaters and the prey of a cell are groups of that cell) and `f32` the members
//! killed.

use pcore::fauna::{self, COAT, ENZYME, KEEP, REACH, ROAM, STRENGTH};
use pcore::life::Parts;
use pcore::World;

/// Words a cell's record holds before its slots.
pub const CELL_WORDS: usize = 6;
/// Words a slot's record holds.
pub const SLOT_WORDS: usize = 13;
/// Words a landed lot's record holds.
pub const FLOW_WORDS: usize = 5;
/// Words a kill's record holds.
pub const KILL_WORDS: usize = 4;

/// The takers of every cell of world `w` that holds any, cell by cell in their order (the module's list); empty where
/// life has no parts to make a body of.
pub fn herds(w: &World) -> Vec<u8> {
    let mut out = Out(Vec::new());
    let Some(p) = Parts::of(&w.chem) else { return out.0 };
    let mm = fauna::mm(&w.chem, &p);
    let held: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| w.life.cell_at(i).fauna.any()).collect();
    out.u32(held.len() as u32);
    for i in held {
        let f = &w.life.cell_at(i).fauna;
        let slots: Vec<usize> = f.held().collect();
        out.u32(i as u32);
        w.map.bounds(i).iter().for_each(|&v| out.f32(v));
        out.u32(slots.len() as u32);
        for x in slots {
            let each = |g: usize| if f.n[g] > 0.0 { f.living_of(&mm, g) / f.n[g] } else { 0.0 };
            out.u32(x as u32);
            out.u32(f.root[x]);
            [f.n[x], f.n[fauna::FS + x], each(x), each(fauna::FS + x)].iter().for_each(|&v| out.f32(v));
            [REACH, KEEP, COAT, ENZYME, STRENGTH, ROAM].iter().for_each(|&g| out.f32(f.genes[x][g] as f64));
            out.f32(fauna::walk_speed(w, if each(x) > 0.0 { each(x) } else { fauna::adult(&f.genes[x]) }));
        }
    }
    out.u32(w.counts.taker_flows.len() as u32);
    for t in &w.counts.taker_flows {
        [t.from, t.from_slot, t.to, t.to_slot].iter().for_each(|&v| out.u32(v));
        out.f32(t.members);
    }
    out.u32(w.counts.taker_kills.len() as u32);
    for k in &w.counts.taker_kills {
        [k.cell, k.prey_group, k.eater_group].iter().for_each(|&v| out.u32(v));
        out.f32(k.members);
    }
    out.0
}

/// The list being written.
struct Out(Vec<u8>);

impl Out {
    fn u32(&mut self, v: u32) {
        self.0.extend(v.to_le_bytes());
    }
    fn f32(&mut self, v: f64) {
        self.0.extend((v as f32).to_le_bytes());
    }
}
