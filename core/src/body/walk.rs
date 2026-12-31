//! A record's walk of its month (laws.md 3b), as a whole, to the best of the cells a walk may look at
//! (`Tables::walks`), by one quantity: what the outings of a day from a cell bring that it can use, over their walks' work,
//! over the month's days, less the work of the walk there and of the way to liquid. It stays unless another is better; of
//! two others alike it takes the lower cell.

use super::outing;
use super::plan::{adult_in, liquid};
use super::tables::Tables;
use crate::contract;
use crate::fauna::{Body, Use};
use crate::life::{Parts, Situated};
use crate::units::DAY;
use crate::World;

/// Of the dry samples of a cell, the one a record that comes to it stands on: the middle one in their order.
const STANDS_AT: f64 = 0.5;

/// How far record `g` of cell `own`, whose adults (`adults`, their body there) can use `usable` a day and burn the
/// share `theirs` of what the record does, walks in the month, m, and the place on the map it ends at: none where it
/// stays in its own cell. It goes only to a cell with ground that no liquid stands over.
pub(super) fn moved(
    w: &World,
    p: &Parts,
    tables: &Tables,
    (own, g): (usize, &Situated),
    adults: &Body,
    (usable, theirs): (Use, f64),
) -> (f64, Option<[f64; 2]>) {
    let worth = |x: usize, metres: f64| worth(w, p, tables, (x, g, adults), metres, (usable, theirs));
    let ways = tables.ways(w, own);
    let (mut found, mut walked, mut place) = (worth(own, 0.0), 0.0, None);
    for &c in tables.walks(w, tables.kind(g), own) {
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

/// What it is worth to record `g` to live the month from cell `x`, `metres` of walk away, J an adult: what the outings of a
/// day from there bring over their walks (`day`), of the working time left after the walk there in the share of it the
/// liquid there allows, over the month's days, less the walk's work and the work of the way to liquid.
fn worth(
    w: &World,
    p: &Parts,
    tables: &Tables,
    (x, g, adults): (usize, &Situated, &Body),
    metres: f64,
    (usable, theirs): (Use, f64),
) -> f64 {
    let kind = tables.kind(g);
    let body = tables.there(w, p, kind, x).body;
    let days = w.cfg.calendar().month as f64 / DAY;
    let hours = (body.busy - metres / body.speed / days).max(0.0);
    let (net, matter) = day(w, p, tables, (x, kind), (usable, hours));
    let matter = matter / tables.gut.matter().max(1e-300);
    let (work, way) = liquid(w, (g, x), p, &adult_in(w, p, tables, g, adults, x), matter, theirs);
    let net = if work < 1.0 { day(w, p, tables, (x, kind), (usable, hours * work)).0 } else { net };
    net * days - metres * body.per_m - way * days
}

/// The day of `hours` s of working time from cell `x` of one of kind `kind` who can use `usable`, on the cells as the
/// month finds them (`outing::day`): what it brings over its walks' work, J, and the body matter it eats, J.
fn day(w: &World, p: &Parts, tables: &Tables, (x, kind): (usize, usize), (usable, hours): (Use, f64)) -> (f64, f64) {
    let gets = |c: u32| {
        let there = tables.there(w, p, kind, c as usize);
        (&there.body, &there.gets)
    };
    let cells = (tables.ways(w, x), tables.places(w, p, kind, x));
    let found = outing::day(cells, gets, (usable, hours), tables.top(kind));
    found.map_or((0.0, 0.0), |d| (d.net, d.outings.iter().flatten().map(|o| o.matter).sum()))
}
