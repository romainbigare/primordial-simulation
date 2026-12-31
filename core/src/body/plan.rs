//! A record's plan of its month (laws.md 3b), made at its start from the cells as the month finds them, the records in
//! the order of the cells and their numbers, each on its own. It first walks once as a whole (`walk`), which takes of
//! its working time, then its adults' days go out to the cells within a day's walk, one part of the month at a time
//! (`trips`). Liquid it cannot have cuts its working time, by the takers' law of thirst (`fauna::work_one`). Nothing of it
//! is saved.

use super::month::{needs, Given, Intake};
use super::tables::Tables;
use super::trips::{trips, Goers, Visit};
use super::walk::moved;
use crate::contract;
use crate::fauna::{self, Body, Thirst, Use, Visitor, COAT};
use crate::life::{Gather, Parts, Situated, MATTER, WET_TISSUE};
use crate::units::DAY;
use crate::World;

/// What the plans of a month start from: the tables they share, and every cell that any of them may look at (`sense`).
pub struct Reach {
    tables: Option<Tables>,
    pub seen: Vec<u32>,
}

/// A record's plan: its number, the cell it stands in, the share of its working time that the liquid it can have allows,
/// the cells its days go to, how far it walked as a whole, m, and the place on the map its walk ends at, if it left its
/// own.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub id: u64,
    pub own: usize,
    pub work: f64,
    pub visits: Vec<Visit>,
    pub walked: f64,
    pub to: Option<[f64; 2]>,
}

/// The farthest a body can go and come back in its working time of a day, m.
pub(super) fn day_walk(b: &Body) -> f64 {
    b.speed * b.busy / 2.0
}

/// What the plans start from: the tables, empty, and the cells within a day's walk of the cells a walk of any record may
/// look at. Nothing where no record lives.
pub fn reach(w: &World) -> Reach {
    let records = records(w);
    let Some(p) = Parts::of(&w.chem).filter(|_| !records.is_empty()) else { return Reach { tables: None, seen: Vec::new() } };
    let mut tables = Tables::new(w, &p, records.iter().map(|x| x.1));
    let walk_of = |k: usize| day_walk(&tables.grown(w, &p, (&records[k].1.genes, records[k].1.root), records[k].0));
    let limit = (0..records.len()).map(walk_of).fold(0.0, f64::max);
    tables.walk_at_most(limit);
    let walk_cells = |&(own, g): &(usize, &Situated)| tables.walks(w, tables.kind(g), own).iter().copied();
    let mut walks: Vec<usize> = records.iter().flat_map(walk_cells).collect();
    walks.sort_unstable();
    walks.dedup();
    let ways = crate::par::map_n(walks.len(), crate::par::UNCOUNTED, |k| tables.ways(w, walks[k]));
    let mut seen: Vec<u32> = ways.into_iter().flatten().map(|x| x.0).collect();
    seen.sort_unstable();
    seen.dedup();
    Reach { tables: Some(tables), seen }
}

/// The plans of the records, from `reach`, into `Life`: what each does and who comes to each cell.
pub fn plan(w: &mut World, reach: Reach) {
    let (Some(p), Some(mut tables)) = (Parts::of(&w.chem), reach.tables) else { return };
    tables.bound(w, &p, &reach.seen);
    let records = records(w);
    let planned: Vec<(Plan, Vec<Visitor>)> = crate::par::map_n(records.len(), crate::par::UNCOUNTED, |k| one(w, &p, &tables, records[k]));
    let mut visitors = vec![Vec::new(); w.mesh.cells().n()];
    let mut plans = Vec::with_capacity(planned.len());
    for (plan, coming) in planned {
        plan.visits.iter().zip(coming).for_each(|(v, who)| visitors[v.cell as usize].push(who));
        plans.push(plan);
    }
    w.life.gather = Gather { plans, visitors };
}

/// Every record with the cell it stands in, in the order of the cells and their records.
fn records(w: &World) -> Vec<(usize, &Situated)> {
    w.life.cells.iter().enumerate().flat_map(|(i, c)| c.situated.iter().map(move |g| (i, g))).collect()
}

/// An adult of record `g` on the ground of cell `c`, its `n` the adults.
fn adult(w: &World, p: &Parts, tables: &Tables, g: &Situated, c: usize) -> Body {
    let (kind, held) = (g.kind(&w.cfg.phys), (&g.adults, &tables.mm));
    fauna::body(w, p, &kind, held, contract::place(w, c).t, (tables.gut.per_wall(), 0.0, 0.0))
}

/// The adult `known` of record `g` on the ground of cell `c` (`adult`), found anew only where its body's temperature
/// or pace differ there.
pub(super) fn adult_in(w: &World, p: &Parts, tables: &Tables, g: &Situated, known: &Body, c: usize) -> Body {
    let t = contract::place(w, c).t;
    known.on_ground(&w.cfg.phys, g.genes[COAT], t).unwrap_or_else(|| adult(w, p, tables, g, c))
}

/// What a record's adults can use a day each, and the share of its month's burning that is theirs.
pub(super) fn usable(w: &World, g: &Situated, t: f64) -> (Use, f64) {
    let intake = Intake { hours: w.cfg.phys.busy * DAY, ..Default::default() };
    let given = Given { intake, cell: 0, t, remains: 0.0, lying: 0.0 };
    let need = needs(w, g, &given);
    let days = w.cfg.calendar().month as f64 / DAY;
    (need.usable.scaled(1.0 / (g.adults.n * days)), if need.burn > 0.0 { need.adults / need.burn } else { 0.0 })
}

/// The plan of record `g` in cell `own`, and who comes to each cell of it.
fn one(w: &World, p: &Parts, tables: &Tables, (own, g): (usize, &Situated)) -> (Plan, Vec<Visitor>) {
    let mut plan = Plan { id: g.id, own, work: 1.0, visits: Vec::new(), walked: 0.0, to: None };
    if g.adults.n <= 0.0 {
        return (plan, Vec::new());
    }
    let days = w.cfg.calendar().month as f64 / DAY;
    let (usable, theirs) = usable(w, g, contract::place(w, own).t);
    let kind = tables.kind(g);
    let body = tables.there(w, p, kind, own).body;
    let adults = adult(w, p, tables, g, own);
    (plan.walked, plan.to) = moved(w, p, tables, (own, g), &adults, (usable, theirs));
    let hours = (body.busy - plan.walked / body.speed / days).max(0.0);
    let who = Goers { kind, adults: g.adults.n, usable, hours, days };
    let ways = tables.ways(w, own);
    let (mut visits, matter) = trips(w, p, tables, ways, who);
    plan.work = liquid(w, (g, own), p, &adults, matter, theirs).0;
    if plan.work < 1.0 {
        visits = trips(w, p, tables, ways, Goers { hours: hours * plan.work, ..who }).0;
    }
    let coming = visits
        .iter()
        .map(|v| {
            let there = adult_in(w, p, tables, g, &adults, v.cell as usize);
            let body = Body { n: g.adults.n * v.share, busy: v.left, ..there };
            Visitor { id: g.id, body, usable: v.usable, share: v.share }
        })
        .collect();
    plan.visits = visits;
    (plan, coming)
}

/// The share of their working time the liquid they can have allows the adults of record `g` in cell `own` (`adults`,
/// their body there), each eating `matter` mol of body matter a day: their need at full work against their share of the
/// open liquid of their cell as the month found it, the liquid of what they eat (their share, `theirs`, of the take) and
/// what they can fetch (`fauna::way::fetch`); and the work of that way an adult a day, J.
pub(super) fn liquid(w: &World, (g, own): (&Situated, usize), p: &Parts, adults: &Body, matter: f64, theirs: f64) -> (f64, f64) {
    let (chem, dt) = (&w.chem, w.cfg.calendar().month as f64);
    let (lv, liquid_mm, days) = (chem.subs[p.liquid].lv, chem.subs[p.liquid].molar_mass, dt / DAY);
    let eaten = matter * chem.subs[p.sub[MATTER]].molar_mass * WET_TISSUE / (1.0 - WET_TISSUE) / liquid_mm;
    let walk = adults.walking * adults.busy / DAY;
    let thirst = Thirst::of(adults, walk, (dt, lv), eaten * g.adults.n * days * theirs);
    let asks = thirst.asks();
    let mut given = asks * fauna::share(asks, contract::open_liquid(w, own));
    let short = (asks - given - thirst.eaten).max(0.0);
    let (way, _) = contract::to_liquid(w, own, short);
    let body = (adults.n, adults.m, adults.speed, adults.per_m);
    let got = fauna::way::fetch(body, (short, liquid_mm, days), way, w.cfg.phys.dry_most);
    given += got.mol;
    (fauna::work_one(adults, &thirst, (walk, given), (dt, lv)).0, got.work / (g.adults.n * days))
}
