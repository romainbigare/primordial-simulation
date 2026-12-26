//! The marks of the small tools (`pcore::edit::Mark`: a boot's print, a finger's scrape, the heap of trunks it threw), for
//! a viewer that draws them into the ground, the crushed trees of a print and the trunks of a heap (docs/handover.md 11.3).
//! Read from the world, nothing written.
//!
//! The list is little-endian words of 32 bits, record after record in the order of the world's list. A record is its head
//! (`MarkWord`): `f32` its width and its depth (m), `f32` its age (0 fresh, 1 worn away), `u32` its kind (`edit::PRINT`,
//! `SCRAPE`, `HEAP`: `MARK_KIND`), `u32` its seed and `u32` the places of its path; then the path, of each place `f32`
//! east and south (squares from the map's north-west corner).

use crate::layout::words;
use pcore::World;

words! {
    /// The words of the head of a mark's record, by the names the page reads them under (`MARK`).
    MarkWord { widthM, depthM, age, kind, seed, places }
}

/// The marks of world `w`, in the order of its list (the module's list).
pub fn marks(w: &World) -> Vec<u32> {
    let mut out = Vec::new();
    for m in &w.marks {
        let words: [(MarkWord, u32); MarkWord::NAMES.len()] = [
            (MarkWord::widthM, m.width_m.to_bits()),
            (MarkWord::depthM, m.depth_m.to_bits()),
            (MarkWord::age, m.age.to_bits()),
            (MarkWord::kind, m.kind as u32),
            (MarkWord::seed, m.seed),
            (MarkWord::places, m.path.len() as u32),
        ];
        let head = out.len();
        out.resize(head + words.len(), 0);
        words.into_iter().for_each(|(word, v)| out[head + usize::from(word)] = v);
        out.extend(m.path.iter().flatten().map(|v| v.to_bits()));
    }
    out
}
