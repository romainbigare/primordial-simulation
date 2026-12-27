//! The ways the takers walked in the last years: the lots that landed in another cell (`fauna::deliver`), kept month by
//! month with a memory of `WAYS_YEARS`, for a viewer that draws where the herds go. Not a law and not saved: a shell holds
//! it beside its world and it starts empty for a new or an opened world.
//!
//! The list is little-endian words of 32 bits, record after record in the order of the edges' keys (`WayWord`): `u32`
//! the cell the lots left, `u32` the cell they joined, `u32` the starting kind of the takers that walked, `f32` the members
//! a year, rounded to a power of 2. The list is made again once a year (the ways' members change every month, a viewer
//! that builds from the list asks for it when it changed).

use crate::layout::words;
use pcore::World;
use std::collections::BTreeMap;

words! {
    /// The words of a way's record (`WAY`).
    WayWord { from, to, root, perYear }
}

/// Years over which a lot's weight fades to 1/e (`docs/numbers.md`).
pub const WAYS_YEARS: f64 = 3.0;
/// Members a year under which a way is dropped (`docs/numbers.md`).
pub const WAYS_LEAST: f64 = 1.0;
/// Ways kept out of one cell, the strongest (`docs/numbers.md`).
pub const WAYS_A_CELL: usize = 4;

/// A way: the cell the lots left, the cell they joined and the starting kind of the takers.
type Edge = (u32, u32, u32);

/// The ways, and the list made of them.
#[derive(Default)]
pub struct Ways {
    /// Each edge's members, faded by `WAYS_YEARS`, summed over the months.
    sums: BTreeMap<Edge, f64>,
    /// Months added since the start.
    months: u64,
    bytes: Vec<u8>,
    version: u32,
}

impl Ways {
    /// No ways.
    pub fn new() -> Ways {
        Ways::default()
    }

    /// The last month's lots of world `w` added (`add_month`), read after the world stepped.
    pub fn month(&mut self, w: &World) {
        let lots = w.counts.taker_flows.iter().map(|t| {
            let root = w.life.cell_at(t.to as usize).fauna.root[t.to_slot as usize];
            ((t.from, t.to, root), t.members)
        });
        self.add_month(w.cfg.months_per_year, lots);
    }

    /// A month of a year of `months` months passed with the lots `lots` (each an edge and its members): every edge fades,
    /// those under `WAYS_LEAST` members a year are dropped, each lot is added to its edge, and at each year's end the list
    /// is made again.
    pub fn add_month(&mut self, months: u32, lots: impl IntoIterator<Item = (Edge, f64)>) {
        let fade = (-1.0 / (WAYS_YEARS * months as f64)).exp();
        self.sums.values_mut().for_each(|s| *s *= fade);
        self.sums.retain(|_, s| *s / WAYS_YEARS >= WAYS_LEAST);
        for (edge, members) in lots {
            *self.sums.entry(edge).or_insert(0.0) += members;
        }
        self.months += 1;
        if self.months.is_multiple_of(months as u64) {
            let bytes = self.list();
            if bytes != self.bytes {
                self.bytes = bytes;
                self.version = self.version.wrapping_add(1);
            }
        }
    }

    /// The cells were cut or put back: each edge goes on between the cells that hold its places now, `now[c]` for the
    /// cell `c` of before (an edge inside one cell is none), and the list is made again.
    pub fn renumber(&mut self, now: &[u32]) {
        let at = |c: u32| now.get(c as usize).copied().unwrap_or(c);
        for ((from, to, root), sum) in std::mem::take(&mut self.sums) {
            if at(from) != at(to) {
                *self.sums.entry((at(from), at(to), root)).or_insert(0.0) += sum;
            }
        }
        (self.bytes, self.version) = (self.list(), self.version.wrapping_add(1));
    }

    /// The list (the module's), and its version: one more each time its bytes changed.
    pub fn bytes(&self) -> (&[u8], u32) {
        (&self.bytes, self.version)
    }

    /// The ways kept, in the order of their keys: out of each cell the strongest `WAYS_A_CELL`, each with its members a
    /// year rounded to a power of 2.
    fn kept(&self) -> Vec<(Edge, f32)> {
        let mut out: Vec<(Edge, f64)> = Vec::new();
        let mut cell_ways: Vec<(Edge, f64)> = Vec::new();
        let mut close = |ways: &mut Vec<(Edge, f64)>| {
            // (The strongest first; equal ones stay by key, as they come.)
            ways.sort_by(|a, b| b.1.total_cmp(&a.1));
            out.extend(ways.drain(..).take(WAYS_A_CELL));
        };
        for (&edge, &sum) in &self.sums {
            if cell_ways.last().is_some_and(|last| last.0 .0 != edge.0) {
                close(&mut cell_ways);
            }
            cell_ways.push((edge, sum / WAYS_YEARS));
        }
        close(&mut cell_ways);
        out.sort_by_key(|p| p.0);
        out.into_iter().map(|(e, r)| (e, 2f64.powi(r.log2().round() as i32) as f32)).collect()
    }

    fn list(&self) -> Vec<u8> {
        let mut out = Vec::new();
        for ((from, to, root), per_year) in self.kept() {
            out.extend([from, to, root, per_year.to_bits()].into_iter().flat_map(u32::to_le_bytes));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MONTHS: u32 = 12;

    fn ways_of(lots: &[(Edge, f64)]) -> Ways {
        let mut w = Ways::new();
        w.add_month(MONTHS, lots.iter().copied());
        w
    }

    #[test]
    fn a_lot_adds_what_it_holds_and_edges_fade() {
        let edge = (1, 2, 7);
        let mut w = ways_of(&[(edge, 96.0)]);
        assert_eq!(w.sums[&edge], 96.0);
        w.add_month(MONTHS, [(edge, 4.0)]);
        let fade = (-1.0 / (WAYS_YEARS * MONTHS as f64)).exp();
        assert!((w.sums[&edge] - (96.0 * fade + 4.0)).abs() < 1e-12);
        // With no lots it fades until it is under the least and goes.
        (0..20 * MONTHS).for_each(|_| w.add_month(MONTHS, []));
        assert!(w.sums.is_empty() && w.bytes().0.is_empty());
    }

    #[test]
    fn the_order_is_the_keys_and_the_cap_holds() {
        let lots: Vec<(Edge, f64)> = (0..7).map(|k| ((5, 20 - k, 0), 120.0 * 2f64.powi(k as i32))).chain([((3, 9, 1), 60.0)]).collect();
        let reversed: Vec<_> = lots.iter().rev().copied().collect();
        let (mut a, mut b) = (ways_of(&lots), ways_of(&reversed));
        (1..MONTHS).for_each(|_| [&mut a, &mut b].into_iter().for_each(|w| w.add_month(MONTHS, [])));
        assert_eq!(a.bytes().0, b.bytes().0);
        let kept = a.kept();
        assert_eq!(kept.iter().filter(|p| p.0 .0 == 5).count(), WAYS_A_CELL);
        assert!(kept.windows(2).all(|p| p[0].0 < p[1].0));
        // The strongest four of cell 5 are the ones with the biggest lots (k = 3 to 6, to cells 17 to 14).
        let to: Vec<u32> = kept.iter().filter(|p| p.0 .0 == 5).map(|p| p.0 .1).collect();
        assert_eq!(to, [14, 15, 16, 17]);
        // A rate is a power of 2 members a year, and the list holds each way once.
        assert!(kept.iter().all(|p| p.1.log2().fract() == 0.0));
        assert_eq!(a.bytes().0.len(), kept.len() * 16);
    }

    #[test]
    fn the_list_is_made_again_once_a_year() {
        let mut w = Ways::new();
        let mut changed = Vec::new();
        for m in 1..=3 * MONTHS {
            let before = w.bytes().1;
            w.add_month(MONTHS, [((1, 2, 0), 50.0 * 2f64.powi(m as i32))]);
            if w.bytes().1 != before {
                changed.push(m);
            }
        }
        assert_eq!(changed, [MONTHS, 2 * MONTHS, 3 * MONTHS]);
    }
}
