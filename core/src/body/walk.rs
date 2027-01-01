//! A record's walk of its month (laws.md 3b), as a whole, to the best of the cells a walk may look at
//! (`fauna::within`), by one quantity: what the days from a cell bring that it can use, over their walks' work and with
//! what its larder gives there, over the month's days, less the work of the walk there, of the load it takes along and of
//! the way to liquid, of what the other records leave of the cells (`others`). Where it stays its larder is its part of
//! the pile, and where it walks what it takes along. It stays unless another is better; of two others alike it takes the
//! lower cell.

use super::larder::{self, Fed, Larder};
use super::left::Kg;
use super::others::Others;
use super::plan::{adult_in, liquid, Wants};
use super::sight::Sight;
use super::tables::Tables;
use crate::contract;
use crate::fauna::{self, Body, Use};
use crate::life::{Parts, Situated};
use crate::units::DAY;
use crate::World;

/// Of the dry samples of a cell, the one a record that comes to it stands on: the middle one in their order.
pub(super) const STANDS_AT: f64 = 0.5;

/// How far record `g` of cell `own`, whose adults (`adults`, their body there) want `wants`, walks in the month, m, and the
/// place on the map it ends at, as it sees the cells: none where it stays in its own. It goes only to a cell with ground
/// that no liquid stands over. It weighs, for its adults, every cell within a day's walk of the places it looks at, on
/// what the records other than itself leave (`others`, its own outings taking `takes`).
pub(super) fn moved(
    w: &World,
    p: &Parts,
    tables: &Tables,
    (others, takes): (&Others, &Kg),
    (own, g): (usize, &Situated),
    adults: &Body,
    wants: &Wants,
) -> (f64, Option<[f64; 2]>) {
    let ways = tables.ways(w, own);
    // (A cell that no way over land reaches within a day's walk is not gone to.)
    let way_to = |c: usize| ways.iter().find(|x| x.0 == c as u32).map(|x| (c, x.1));
    let walks = fauna::within(w, own, &g.genes).into_iter();
    let places: Vec<(usize, f64)> = walks.filter(|&c| c != own && contract::land(w, c) > 0.0).filter_map(way_to).collect();
    let from = std::iter::once(own).chain(places.iter().map(|x| x.0));
    let mut cells: Vec<u32> = from.flat_map(|x| tables.ways(w, x).iter().map(|x| x.0)).collect();
    cells.sort_unstable();
    cells.dedup();
    let sight = others.sight(w, p, tables, (g, adults), cells, takes);
    let worth = |x: usize, metres: f64, with: (Larder, f64)| worth(w, p, tables, &sight, (x, g, adults), (metres, wants), with);
    let along = (wants.walks(), wants.part.load);
    let (mut found, mut walked, mut place) = (worth(own, 0.0, (wants.stays(), 0.0)), 0.0, None);
    for (c, metres) in places {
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
    let body = adult_in(w, p, tables, g, adults, x);
    let days = w.cfg.calendar().month as f64 / DAY;
    let offer = larder.one_of(g.adults.n * days);
    let free = (body.busy - metres / body.speed / days).max(0.0);
    let there = |hours: f64| day(w, tables, sight, x, (wants.usable, hours), offer);
    let mut fed = there(free);
    let out = |fed: &Fed| fed.day.map_or(0.0, |d| d.outings.iter().flatten().map(|o| o.matter).sum());
    let matter = (out(&fed) + fed.matter) / tables.gut.matter().max(1e-300);
    let (work, way) = liquid(w, (g, x), p, &body, matter, wants.theirs);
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
fn day(w: &World, tables: &Tables, sight: &Sight, x: usize, (usable, hours): (Use, f64), offer: Larder) -> Fed {
    let ways = tables.ways(w, x);
    larder::fed(ways, |c| sight.gets(c), (usable, hours), offer, sight.top())
}
