//! What the ground cells' nodes hold, carried over a cut of the cells (`recell`): the one way the store's arrays
//! change their length. Each old cell's amount and heat are shared among its parts by weights and add up to it; the
//! air's nodes and the boundary's stay as they are.

use super::{Class, Store};
use crate::recell::CutCells;

/// The classes of nodes there is one of for each ground cell.
const PER_CELL: [Class; 4] = [Class::Ground, Class::Bed, Class::Deep, Class::Aside];

impl Store {
    /// The amounts of the ground cells' nodes shared among the parts of `f`, each class's substance `k` by the weights
    /// `w(class, k)` of the new cells.
    pub(crate) fn recell_amounts<'a>(&mut self, f: &CutCells, ns: usize, w: impl Fn(Class, usize) -> &'a [f64]) {
        let n = f.parts.len();
        for class in PER_CELL {
            let old = std::mem::take(&mut self.amounts[class as usize]);
            let mut new = Vec::with_capacity(ns * f.n());
            (0..ns).for_each(|k| new.extend(f.share(&old[k * n..(k + 1) * n], w(class, k))));
            self.amounts[class as usize] = new;
        }
    }

    /// The heat of the ground cells' nodes shared among the parts of `f`, each class's by the weights `w(class)` of the
    /// new cells (the bed holds none).
    pub(crate) fn recell_heat<'a>(&mut self, f: &CutCells, w: impl Fn(Class) -> &'a [f64]) {
        for class in PER_CELL {
            let old = &self.heat[class as usize];
            if !old.is_empty() {
                self.heat[class as usize] = f.share(old, w(class));
            }
        }
    }
}
