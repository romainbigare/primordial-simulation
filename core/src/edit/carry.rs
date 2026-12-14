//! Dead matter carried from one cell to another (handover.md 11.3): the part of a flood's wrack and of a flick's throw that
//! moves matter between cells' grounds. A flood carries the dead plants and takers it drowned to the edge of its run-up
//! (`World::wrack`); a flick carries the bodies it threw and the trunks it swept to where they land (`World::slay_flung`,
//! `World::sweep`).

use crate::World;
use std::collections::BTreeMap;

impl World {
    /// Dead matter carried from one cell's ground to another's: of each pair `(from, to)` the amounts `row`, mol of each
    /// substance, put from the ground of cell `from` into the ground of cell `to` through the outside node (`World::put`,
    /// each at its own ground's temperature), so no matter is made or lost. No cell gives more of a substance than its
    /// ground holds (the dead lie there as they died): what its rows ask of it in all is cut to what it holds, each row by
    /// the same share.
    pub(super) fn carry(&mut self, mut moves: BTreeMap<(usize, usize), Vec<f64>>) {
        let ns = self.chem.ns();
        let mut gives: BTreeMap<usize, Vec<f64>> = BTreeMap::new();
        moves.iter().for_each(|(&(from, _), row)| {
            gives.entry(from).or_insert_with(|| vec![0.0; ns]).iter_mut().zip(row).for_each(|(g, m)| *g += m)
        });
        for ((from, _), row) in moves.iter_mut() {
            let all = &gives[from];
            row.iter_mut().enumerate().filter(|p| all[p.0] > 0.0).for_each(|(k, m)| *m *= (self.g(k, *from) / all[k]).min(1.0));
        }
        let none = vec![0.0; ns];
        for ((from, to), row) in moves {
            self.put(from, &row.iter().map(|m| -m).collect::<Vec<f64>>(), &none);
            self.put(to, &row, &none);
        }
    }
}
