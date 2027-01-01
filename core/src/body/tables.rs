//! What a month's plans share (laws.md 3b) and no body changes: the gut of life, the molar masses of what a member holds,
//! and of a cell the land cells within a day's walk of it, each found when first asked and kept for the month, as
//! `contract::Ways` keeps its ways.

use crate::contract;
use crate::fauna::{self, Gut, NF};
use crate::life::Parts;
use crate::World;
use std::sync::OnceLock;

/// The tables of a month: the gut of life and the molar masses of what a member holds, the farthest a day's walk of any
/// record goes, m, and by cell the ways.
pub(super) struct Tables {
    pub(super) gut: Gut,
    pub(super) mm: [f64; NF],
    limit: f64,
    ways: Vec<OnceLock<Vec<(u32, f64)>>>,
}

impl Tables {
    /// No way found yet, for life of parts `p`; the days' walks are set by `walk_at_most`.
    pub(super) fn new(w: &World, p: &Parts) -> Tables {
        let (gut, mm) = (Gut::of(&w.chem, p, &w.cfg.phys), fauna::mm(&w.chem, p));
        Tables { gut, mm, limit: 0.0, ways: (0..w.mesh.cells().n()).map(|_| OnceLock::new()).collect() }
    }

    /// The farthest a day's walk of any record goes, m, before any way is asked for.
    pub(super) fn walk_at_most(&mut self, limit: f64) {
        self.limit = limit;
    }

    /// The land cells within a day's walk of cell `i` with their ways, m (`contract::ways_within`).
    pub(super) fn ways(&self, w: &World, i: usize) -> &[(u32, f64)] {
        self.ways[i].get_or_init(|| contract::ways_within(w, i, self.limit))
    }
}
