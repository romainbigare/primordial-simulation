//! Where a record that comes from outside would live (laws.md 5): the cell the walk's own measure (`walk`) finds best
//! for a month with no walk to get there, on what the records already there leave (`others`). Nothing of the world
//! changes.

use super::introduce::{record, Newcomers};
use super::plan::{adult, left_by, records, tables_for, usable};
use super::walk::{worth, STANDS_AT};
use crate::contract;
use crate::fauna;
use crate::life::{Parts, Situated};
use crate::World;

/// Of the cells with dry ground where no record lives, the one where a month is worth most to one record of `who`, the
/// lower of two alike, and the place on the map it stands on there; `who.at` is not read. None where no cell is worth
/// more than nothing, or the chemistry has no life. The world must be at the start of a month (`month_start`).
pub fn best_place(w: &mut World, who: &Newcomers) -> Option<(usize, [f64; 2])> {
    let p = Parts::of(&w.chem)?;
    // (What a month sees is of the month: the world's own is put back.)
    let month = (std::mem::take(&mut w.life.to_liquid), std::mem::take(&mut w.life.sense));
    let cells: Vec<u32> = (0..w.mesh.cells().n() as u32).collect();
    contract::ways_to_liquid(w);
    fauna::sense(w, &cells);
    let found = search(w, &p, who, &cells);
    (w.life.to_liquid, w.life.sense) = month;
    found
}

/// `best_place` over the cells `seen`, with what a month sees of them found.
fn search(w: &World, p: &Parts, who: &Newcomers, seen: &[u32]) -> Option<(usize, [f64; 2])> {
    let newcomer: Situated = record(who, &fauna::mm(&w.chem, p));
    let free = |&c: &usize| contract::land(w, c) > 0.0 && w.life.cells[c].situated.is_empty();
    let open = seen.iter().map(|&c| c as usize).filter(free);
    let open: Vec<(usize, [f64; 2])> = open.filter_map(|c| Some((c, contract::dry_place(w, c, STANDS_AT)?))).collect();
    let there = records(w);
    let tables = tables_for(w, p, there.iter().copied().chain(open.iter().map(|x| (x.0, &newcomer))));
    if open.is_empty() {
        return None;
    }
    let others = left_by(w, p, &tables, &there);
    // (The newcomer weighs once, for its adults, every cell seen.)
    let known = adult(w, p, &tables, &newcomer, open[0].0);
    let sight = others.sight(w, p, &tables, (&newcomer, &known), seen.to_vec(), (&Default::default(), &Default::default()));
    let values = crate::par::map_n(open.len(), crate::par::UNCOUNTED, |k| {
        let c = open[k].0;
        let adults = adult(w, p, &tables, &newcomer, c);
        let wants = usable(w, &newcomer, contract::place(w, c).t);
        worth(w, p, &tables, &sight, (c, &newcomer, &adults), (0.0, &wants), (wants.stays(), 0.0))
    });
    let mut best = (0.0, None);
    for (value, &at) in values.into_iter().zip(&open) {
        if value > best.0 {
            best = (value, Some(at));
        }
    }
    best.1
}
