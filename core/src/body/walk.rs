//! A record's walk of its month (laws.md 3b), as a whole, to the best of the cells a walk may look at
//! (`Tables::walks`), by one quantity: what the days from a cell bring that it can use, over their walks' work and with
//! what its larder gives there, over the month's days, less the work of the walk there, of the load it takes along and of
//! the way to liquid, of what the other records leave of the cells (`others`). Where it stays its larder is its part of
//! the pile, and where it walks what it takes along. It stays unless another is better; of two others alike it takes the
//! lower cell.

use super::larder::{self, Fed, Larder};
use super::others::Sight;
use super::plan::{adult_in, liquid, Wants};
use super::tables::Tables;
use crate::contract;
use crate::fauna::{Body, Use};
use crate::life::{Parts, Situated};
use crate::units::DAY;
use crate::World;

/// Of the dry samples of a cell, the one a record that comes to it stands on: the middle one in their order.
pub(super) const STANDS_AT: f64 = 0.5;

/// How far record `g` of cell `own`, whose adults (`adults`, their body there) want `wants`, walks in the month, m, and the
/// place on the map it ends at, as it sees the cells (`sight`): none where it stays in its own. It goes only to a cell with
/// ground that no liquid stands over.
pub(super) fn moved(
    w: &World,
    p: &Parts,
    tables: &Tables,
    sight: &Sight,
    (own, g): (usize, &Situated),
    adults: &Body,
    wants: &Wants,
) -> (f64, Option<[f64; 2]>) {
    let worth = |x: usize, metres: f64, with: (Larder, f64)| worth(w, p, tables, sight, (x, g, adults), (metres, wants), with);
    let (ways, along) = (tables.ways(w, own), (wants.walks(), wants.part.load));
    let (mut found, mut walked, mut place) = (worth(own, 0.0, (wants.stays(), 0.0)), 0.0, None);
    for &c in tables.walks(w, tables.kind(g), own) {
        if c == own || contract::land(w, c) <= 0.0 {
            continue;
        }
        // (A cell that no way over land reaches within a day's walk is not gone to.)
        let Some(&(_, metres)) = ways.iter().find(|x| x.0 == c as u32) else { continue };
        let value = worth(c, metres, along);
        if value > found {
            if let Some(at) = contract::dry_place(w, c, STANDS_AT) {
                (found, walked, place) = (value, metres, Some(at));
            }
        }
    }
    (walked, place)
}

/// What it is worth to record `g` to live the month from cell `x`, `metres` of walk away, with `larder` and a load of
/// `load` kg fresh taken along, J an adult: what the days from there bring over their walks and what its larder gives them
/// (`day`), of the working time left after the walk there in the share of it the liquid there allows, over the month's
/// days, less the work of the walk and of the load, and the work of the way to liquid.
pub(super) fn worth(
    w: &World,
    p: &Parts,
    tables: &Tables,
    sight: &Sight,
    (x, g, adults): (usize, &Situated, &Body),
    (metres, wants): (f64, &Wants),
    (larder, load): (Larder, f64),
) -> f64 {
    let body = tables.there(w, p, tables.kind(g), x).body;
    let days = w.cfg.calendar().month as f64 / DAY;
    let offer = larder.one_of(g.adults.n * days);
    let free = (body.busy - metres / body.speed / days).max(0.0);
    let there = |hours: f64| day(w, p, tables, sight, x, (wants.usable, hours), offer);
    let mut fed = there(free);
    let out = |fed: &Fed| fed.day.map_or(0.0, |d| d.outings.iter().flatten().map(|o| o.matter).sum());
    let matter = (out(&fed) + fed.matter) / tables.gut.matter().max(1e-300);
    let (work, way) = liquid(w, (g, x), p, &adult_in(w, p, tables, g, adults, x), matter, wants.theirs);
    if work < 1.0 {
        fed = there(free * work);
    }
    let net = fed.day.map_or(0.0, |d| d.net) + fed.got.total();
    // (Each adult's part of the load, as a month's walk pays it, `month::bodies`.)
    let carried = if load > 0.0 { metres * adults.per_m * load / (adults.n * adults.m) } else { 0.0 };
    net * days - metres * body.per_m - carried - way * days
}

/// The day of `hours` s of working time from cell `x` of one who can use `usable`, on the cells as it sees them, with
/// `offer` of a larder (`larder::fed`).
fn day(w: &World, p: &Parts, tables: &Tables, sight: &Sight, x: usize, (usable, hours): (Use, f64), offer: Larder) -> Fed {
    let ways = tables.ways(w, x);
    larder::fed(ways, |c| sight.gets(w, p, c), (usable, hours), offer, sight.top())
}
