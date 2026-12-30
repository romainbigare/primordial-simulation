//! A record's walk of its month (laws.md 3b), as a whole, to the best of the cells a walk may look at
//! (`fauna::within`), by one quantity: what the best trip from a cell brings an hour away, over the month's working time
//! left after the walk there, less the work of that walk and of the way to liquid. It stays unless another is better; of
//! two others alike it takes the lower cell.

use super::plan::liquid;
use super::tables::Tables;
use super::trips::best;
use crate::contract;
use crate::fauna;
use crate::life::{Parts, Situated};
use crate::units::DAY;
use crate::World;

/// Of the dry samples of a cell, the one a record that comes to it stands on: the middle one in their order.
const STANDS_AT: f64 = 0.5;

/// How far record `g` of cell `own`, whose adults can use `most` J a day and burn the share `theirs` of what the record
/// does, walks in the month, m, and the place on the map it ends at: none where it stays in its own cell. It goes only
/// to a cell with ground that no liquid stands over.
pub(super) fn moved(
    w: &World,
    p: &Parts,
    tables: &Tables,
    (own, g): (usize, &Situated),
    (most, theirs): (f64, f64),
) -> (f64, Option<[f64; 2]>) {
    let worth = |x: usize, metres: f64| worth(w, p, tables, (x, g), metres, (most, theirs));
    let ways = tables.ways(w, own);
    let (mut found, mut walked, mut place) = (worth(own, 0.0), 0.0, None);
    for c in fauna::within(w, own, &g.genes) {
        if c == own || contract::land(w, c) <= 0.0 {
            continue;
        }
        // (A cell that no way over land reaches within a day's walk is not gone to.)
        let Some(&(_, metres)) = ways.iter().find(|x| x.0 == c as u32) else { continue };
        let value = worth(c, metres);
        if value > found {
            if let Some(at) = contract::dry_place(w, c, STANDS_AT) {
                (found, walked, place) = (value, metres, Some(at));
            }
        }
    }
    (walked, place)
}

/// What it is worth to record `g` to live the month from cell `x`, `metres` of walk away, J an adult: the best a trip
/// from there brings an hour away, over the month's working time left after the walk, in the share of it the liquid there
/// allows, less the walk's work and the work of the way to liquid.
fn worth(w: &World, p: &Parts, tables: &Tables, (x, g): (usize, &Situated), metres: f64, (most, theirs): (f64, f64)) -> f64 {
    let kind = tables.kind(g);
    let body = tables.there(w, p, kind, x).body;
    let gets = |c: u32| {
        let there = tables.there(w, p, kind, c as usize);
        (&there.body, there.gets.e)
    };
    let ways = tables.ways(w, x);
    let first = best(ways, gets, (body.busy, most), tables.top(kind));
    let matter = first.map_or(0.0, |(c, _, t)| tables.there(w, p, kind, c as usize).gets.matter * t.eat.min(DAY));
    let (work, way) = liquid(w, p, (g, x), matter, theirs);
    let found = if work < 1.0 { best(ways, gets, (body.busy * work, most), tables.top(kind)) } else { first };
    let days = w.cfg.calendar().month as f64 / DAY;
    let time = (days * body.busy - metres / body.speed).max(0.0) * work;
    found.map_or(0.0, |f| f.2.value) * time - metres * body.per_m - way * days
}
