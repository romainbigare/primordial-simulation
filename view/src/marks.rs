//! The marks of the small tools (`pcore::edit::Mark`: a boot's print, a finger's scrape, the heap of trunks it threw), for
//! a viewer that draws them into the ground, the crushed trees of a print and the trunks of a heap (docs/handover.md 11.3).
//! Read from the world, nothing written.
//!
//! The list is little-endian words of 32 bits, record after record in the order of the world's list (`MarkWord`): `f32`
//! the middle's east and south (squares from the map's north-west corner), `f32` the way its long axis points (radians, 0
//! east, clockwise toward south), `f32` its length and width and its depth (m), `f32` its age (0 fresh, 1 worn away), `u32`
//! its kind (`edit::PRINT`, `SCRAPE`, `HEAP`: `MARK_KIND`) and `u32` its seed.

use crate::layout::words;
use pcore::World;

words! {
    /// The words of a mark's record, by the names the page reads them under (`MARK`).
    MarkWord { x, y, turn, lengthM, widthM, depthM, age, kind, seed }
}

/// Words a mark's record holds.
pub const MARK_WORDS: usize = MarkWord::NAMES.len();

/// The marks of world `w`, in the order of its list (the module's list).
pub fn marks(w: &World) -> Vec<u32> {
    let mut out = vec![0u32; w.marks.len() * MARK_WORDS];
    for (m, record) in w.marks.iter().zip(out.chunks_exact_mut(MARK_WORDS)) {
        let words: [(MarkWord, u32); MARK_WORDS] = [
            (MarkWord::x, m.at[0].to_bits()),
            (MarkWord::y, m.at[1].to_bits()),
            (MarkWord::turn, m.turn.to_bits()),
            (MarkWord::lengthM, m.length_m.to_bits()),
            (MarkWord::widthM, m.width_m.to_bits()),
            (MarkWord::depthM, m.depth_m.to_bits()),
            (MarkWord::age, m.age.to_bits()),
            (MarkWord::kind, m.kind as u32),
            (MarkWord::seed, m.seed),
        ];
        words.into_iter().for_each(|(word, v)| record[usize::from(word)] = v);
    }
    out
}
