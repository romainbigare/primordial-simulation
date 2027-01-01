//! What is left of the cells (laws.md 3b): of each layer of each cell that records work in, the share of what the month
//! found that they have left. The days of a month are given out on it in steps (`trips`), and the walk weighs the cells
//! on it (`others`).

use crate::fauna;
use crate::World;
use std::collections::BTreeMap;

/// Kg of each layer, by cell.
pub(super) type Kg = BTreeMap<u32, Vec<f64>>;

/// Adds `kg` of each layer of cell `c` to `sum`.
pub(super) fn add_kg(sum: &mut Kg, c: u32, kg: &[f64]) {
    let held = sum.entry(c).or_default();
    held.resize(held.len().max(kg.len()), 0.0);
    held.iter_mut().zip(kg).for_each(|(a, b)| *a += b);
}

/// The share of a layer that is left where `kg` are taken of a layer that shows `shows` kg, `share` of them left: none of
/// it where that is all that lies or more.
pub(super) fn remaining(shows: f64, share: f64, kg: f64) -> f64 {
    let lies = shows * share;
    if kg <= 0.0 {
        share
    } else if kg >= lies {
        0.0
    } else {
        share * (1.0 - kg / lies)
    }
}

/// What is left: by cell the share of each layer (a cell not named is whole).
#[derive(Default)]
pub(super) struct Left {
    shares: BTreeMap<u32, Vec<f64>>,
}

impl Left {
    /// The share of each layer of cell `c` that is left, none named where all of it is (`fauna::lone`).
    pub(super) fn share(&self, c: u32) -> &[f64] {
        self.shares.get(&c).map_or(&[], |x| x)
    }

    /// The kg of layer `l` of cell `c` that lie.
    pub(super) fn lies(&self, w: &World, c: u32, l: usize) -> f64 {
        fauna::layer_kg(w, c as usize, l) * self.share(c).get(l).copied().unwrap_or(1.0)
    }

    /// Takes `kg` of it.
    pub(super) fn take(&mut self, w: &World, kg: &Kg) {
        for (&c, kg) in kg {
            let shares = self.shares.entry(c).or_insert_with(|| vec![1.0; kg.len()]);
            for (l, (share, &kg)) in shares.iter_mut().zip(kg).enumerate() {
                *share = remaining(fauna::layer_kg(w, c as usize, l), *share, kg);
            }
        }
    }
}
