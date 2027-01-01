//! What is left of the cells (laws.md 3b): of each layer of each cell that records work in, the share of what the month
//! found that they have left, and for each kind what is got of it. The days of a month are given out on it in steps
//! (`trips`), and the walk weighs the cells on it (`others`).

use super::tables::{Tables, Top};
use crate::fauna::{self, Body};
use crate::life::Parts;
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

/// What is left: by cell the share of each layer (a cell not named is whole), by kind what is got in those cells, and by
/// kind the most a second of work gets in any cell, as the month found them or as they are left (`Top`).
pub(super) struct Left {
    shares: Kg,
    gets: Vec<BTreeMap<u32, fauna::Lone>>,
    tops: Vec<Top>,
}

impl Left {
    /// Every cell as the month found it.
    pub(super) fn full(tables: &Tables) -> Left {
        let kinds = tables.kinds();
        Left { shares: Kg::new(), gets: vec![BTreeMap::new(); kinds], tops: (0..kinds).map(|k| tables.top(k)).collect() }
    }

    /// The kg of layer `l` of cell `c` that lie.
    pub(super) fn lies(&self, w: &World, c: u32, l: usize) -> f64 {
        fauna::layer_kg(w, c as usize, l) * self.shares.get(&c).map_or(1.0, |x| x[l])
    }

    /// Takes `kg` of it, and weighs each cell they are taken of again for each kind.
    pub(super) fn take(&mut self, w: &World, p: &Parts, tables: &Tables, kg: &Kg) {
        for (&c, kg) in kg {
            let shares = self.shares.entry(c).or_insert_with(|| vec![1.0; kg.len()]);
            for (l, (share, &kg)) in shares.iter_mut().zip(kg).enumerate() {
                *share = remaining(fauna::layer_kg(w, c as usize, l), *share, kg);
            }
        }
        let cells: Vec<u32> = kg.keys().copied().collect();
        for (k, (gets, top)) in self.gets.iter_mut().zip(&mut self.tops).enumerate() {
            let found = crate::par::map_n(cells.len(), crate::par::UNCOUNTED, |j| {
                let (c, body) = (cells[j], tables.there(w, p, k, cells[j] as usize).body);
                (fauna::lone(w, c as usize, &tables.gut, &body, &self.shares[&c]), body.speed)
            });
            for (&c, (got, speed)) in cells.iter().zip(found) {
                *top = top.with(&got, speed);
                gets.insert(c, got);
            }
        }
    }

    /// The body of kind `kind` in cell `c` and what a second of its work there gets of what is left.
    pub(super) fn gets<'a>(&'a self, w: &World, p: &Parts, tables: &'a Tables, kind: usize, c: u32) -> (&'a Body, &'a fauna::Lone) {
        let there = tables.there(w, p, kind, c as usize);
        (&there.body, self.gets[kind].get(&c).unwrap_or(&there.gets))
    }

    /// (`Top`) of kind `kind`.
    pub(super) fn top(&self, kind: usize) -> Top {
        self.tops[kind]
    }
}
