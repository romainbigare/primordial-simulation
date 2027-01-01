//! A record's plan of its month (laws.md 3b), made at its start from the cells as the month finds them. Its adults' days
//! go out from the cell it lives in to the cells within a day's walk, one part of the month at a time (`trips`), with the
//! holding at its place as their larder (`pile`, `larder`); liquid it cannot have cuts its working time, by the takers'
//! law of thirst (`fauna::work_one`). Every record first plans them from where it stands, each with the whole pile; what
//! those plans eat of it is what each asks (`pile::parts`). Then each decides whether to walk as a whole (`walk`), all on
//! one picture: what the others leave of the cells by those first plans (`others`). One that walks plans its days again,
//! with what the walk leaves of its working time and the load it takes along; one given less of the pile than it asked
//! plans them again with that. Nothing of it is saved.

use super::larder::Larder;
use super::month::{needs, Given, Intake};
use super::others::Others;
use super::pile::{self, Part};
use super::tables::Tables;
use super::trips::{trips, Goers, Takes, Visit};
use super::walk::moved;
use crate::contract;
use crate::fauna::{self, Body, Thirst, Use, Visitor, COAT};
use crate::life::holding::SORTS;
use crate::life::{Gather, Parts, Situated, MATTER, WET_TISSUE};
use crate::units::DAY;
use crate::World;

/// What the plans of a month start from: the tables they share, and every cell that any of them may look at (`sense`).
pub struct Reach {
    pub(super) tables: Option<Tables>,
    pub seen: Vec<u32>,
}

/// A record's plan: its number, the cell it stands in and its place there, the share of its working time that the liquid
/// it can have allows, the cells its days go to, how far it walked as a whole, m, the place on the map its walk ends at,
/// if it left its own, the load it takes along of the holding at its place, kg fresh, and what of that load it does not
/// eat, kg of each sort of the holding.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub id: u64,
    pub own: usize,
    pub at: [f64; 2],
    pub work: f64,
    pub visits: Vec<Visit>,
    pub walked: f64,
    pub to: Option<[f64; 2]>,
    pub load: f64,
    pub along: [f64; SORTS],
}

/// The farthest a body can go and come back in its working time of a day, m.
pub(super) fn day_walk(b: &Body) -> f64 {
    b.speed * b.busy / 2.0
}

/// The tables of a month, empty, for the kinds of `records`, each with the cell it stands in: the days' walks of the
/// tables go as far as the farthest of theirs.
pub(super) fn tables_for<'a>(w: &World, p: &Parts, records: impl Iterator<Item = (usize, &'a Situated)> + Clone) -> Tables {
    let mut tables = Tables::new(w, p, records.clone().map(|x| x.1));
    let walk_of = |(own, g): (usize, &Situated)| day_walk(&tables.grown(w, p, (&g.genes, g.root), own));
    let limit = records.map(walk_of).fold(0.0, f64::max);
    tables.walk_at_most(limit);
    tables
}

/// What the plans start from: the tables, empty, and the cells within a day's walk of the cells a walk of any record
/// may look at. Nothing where no record lives.
pub fn reach(w: &World) -> Reach {
    let records = records(w);
    let Some(p) = Parts::of(&w.chem).filter(|_| !records.is_empty()) else { return Reach { tables: None, seen: Vec::new() } };
    let tables = tables_for(w, &p, records.iter().copied());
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

/// What a record wants of a month: what one of its adults can use a day, the share of the record's burning that is its
/// adults', the holding at its place as a larder (`pile::larder`), and what falls to it of that pile (`pile::parts`).
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Wants {
    pub(super) usable: Use,
    pub(super) theirs: f64,
    pub(super) pile: Larder,
    pub(super) part: Part,
}

impl Wants {
    /// Its larder where it stays: what it may eat of the pile.
    pub(super) fn stays(&self) -> Larder {
        self.pile.at_most(self.part.eats)
    }

    /// Its larder on a walk: of what it takes along, what it may eat.
    pub(super) fn walks(&self) -> Larder {
        self.stays().at_most(self.part.takes)
    }
}

/// A record that decides and plans: the cell it stands in, itself, and what it wants of the month.
#[derive(Clone, Copy)]
struct One<'a> {
    own: usize,
    g: &'a Situated,
    wants: Wants,
}

/// The records `records`, each with the cell it stands in, as they first plan: each with all of the pile at its place.
fn ones<'a>(w: &World, p: &Parts, tables: &Tables, records: &[(usize, &'a Situated)]) -> Vec<One<'a>> {
    let one = |&(own, g): &(usize, &'a Situated)| {
        let pile = pile::larder(w, p, tables, (own, g));
        One { own, g, wants: Wants { pile, ..usable(w, g, contract::place(w, own).t) } }
    };
    records.iter().map(one).collect()
}

/// The days of a record from its cell: the share of its working time the liquid allows, the visits, what they take, what
/// they eat of its larder, kg of each sort, and an adult's body there.
struct Days {
    work: f64,
    visits: Vec<Visit>,
    takes: Takes,
    eaten: [f64; SORTS],
    adults: Body,
}

/// The plans of the records, from `reach`, into `Life`: what each does, who comes to each cell and what each is given of
/// the pile at its place.
pub fn plan(w: &mut World, reach: Reach) {
    let (Some(p), Some(mut tables)) = (Parts::of(&w.chem), reach.tables) else { return };
    tables.bound(w, &p, &reach.seen);
    let records = records(w);
    let mut all = ones(w, &p, &tables, &records);
    let (first, others) = first(w, &p, &tables, &all);
    let asked: Vec<[f64; SORTS]> = first.iter().map(|d| d.eaten).collect();
    all.iter_mut().zip(pile::parts(w, &p, &records, &asked)).for_each(|(one, part)| one.wants.part = part);
    let walks = crate::par::map_n(all.len(), crate::par::UNCOUNTED, |k| {
        let (one, days) = (&all[k], &first[k]);
        if one.g.adults.n <= 0.0 {
            return (0.0, None);
        }
        let sight = others.sight(w, &p, &tables, tables.kind(one.g), &days.takes);
        moved(w, &p, &tables, &sight, (one.own, one.g), &days.adults, &one.wants)
    });
    let planned: Vec<(Plan, Vec<Visitor>, [f64; SORTS])> = crate::par::map_n(all.len(), crate::par::UNCOUNTED, |k| {
        let (one, (walked, to)) = (&all[k], walks[k]);
        // (One that walks still gathers from where it stands, with the hours its walk leaves.)
        let short = (0..SORTS).any(|s| first[k].eaten[s] > one.wants.part.eats[s]);
        let larder = match to {
            Some(_) => Some(one.wants.walks()),
            None => short.then(|| one.wants.stays()),
        };
        let again = larder.map(|larder| days(w, &p, &tables, one, (walked, larder)));
        let days = again.as_ref().unwrap_or(&first[k]);
        let (plan, coming) = planned(w, &p, &tables, one, days, (walked, to));
        (plan, coming, days.eaten)
    });
    let mut visitors = vec![Vec::new(); w.mesh.cells().n()];
    let eats: Vec<[f64; SORTS]> = planned.iter().map(|x| x.2).collect();
    let grants = pile::grants(w, &p, &records, &eats);
    let mut plans = Vec::with_capacity(planned.len());
    for (plan, coming, _) in planned {
        plan.visits.iter().zip(coming).for_each(|(v, who)| visitors[v.cell as usize].push(who));
        plans.push(plan);
    }
    w.life.gather = Gather { plans, visitors, grants };
}

/// The first plans of the records `all`, each from the cell it stands in, and what they leave of the cells (`others`).
fn first(w: &World, p: &Parts, tables: &Tables, all: &[One]) -> (Vec<Days>, Others) {
    let whole = |k: usize| days(w, p, tables, &all[k], (0.0, all[k].wants.pile));
    let first = crate::par::map_n(all.len(), crate::par::UNCOUNTED, whole);
    let others = Others::new(w, p, tables, first.iter().map(|d| &d.takes));
    (first, others)
}

/// What the records `there` leave of the cells by their first plans (`first`).
pub(super) fn left_by(w: &World, p: &Parts, tables: &Tables, there: &[(usize, &Situated)]) -> Others {
    first(w, p, tables, &ones(w, p, tables, there)).1
}

/// Every record with the cell it stands in, in the order of the cells and their records.
pub(super) fn records(w: &World) -> Vec<(usize, &Situated)> {
    w.life.cells.iter().enumerate().flat_map(|(i, c)| c.situated.iter().map(move |g| (i, g))).collect()
}

/// An adult of record `g` on the ground of cell `c`, its `n` the adults.
pub(super) fn adult(w: &World, p: &Parts, tables: &Tables, g: &Situated, c: usize) -> Body {
    let (kind, held) = (g.kind(&w.cfg.phys), (&g.adults, &tables.mm));
    fauna::body(w, p, &kind, held, contract::place(w, c).t, (tables.gut.per_wall(), 0.0, 0.0))
}

/// The adult `known` of record `g` on the ground of cell `c` (`adult`), found anew only where its body's temperature
/// or pace differ there.
pub(super) fn adult_in(w: &World, p: &Parts, tables: &Tables, g: &Situated, known: &Body, c: usize) -> Body {
    let t = contract::place(w, c).t;
    known.on_ground(&w.cfg.phys, g.genes[COAT], t).unwrap_or_else(|| adult(w, p, tables, g, c))
}

/// What a record's adults can use a day each, and the share of its month's burning that is theirs, with no pile.
pub(super) fn usable(w: &World, g: &Situated, t: f64) -> Wants {
    let intake = Intake { hours: w.cfg.phys.busy * DAY, ..Default::default() };
    let given = Given { intake, cell: 0, t, remains: 0.0, lying: 0.0 };
    let need = needs(w, g, &given);
    let days = w.cfg.calendar().month as f64 / DAY;
    let theirs = if need.burn > 0.0 { need.adults / need.burn } else { 0.0 };
    Wants { usable: need.usable.scaled(1.0 / (g.adults.n * days)), theirs, ..Wants::default() }
}

/// The days of `one` from its cell after a walk of `walked` m in the month, with `larder`.
fn days(w: &World, p: &Parts, tables: &Tables, one: &One, (walked, larder): (f64, Larder)) -> Days {
    let (g, own) = (one.g, one.own);
    if g.adults.n <= 0.0 {
        return Days { work: 1.0, visits: Vec::new(), takes: Vec::new(), eaten: [0.0; SORTS], adults: Body::default() };
    }
    let days = w.cfg.calendar().month as f64 / DAY;
    let kind = tables.kind(g);
    let body = tables.there(w, p, kind, own).body;
    let adults = adult(w, p, tables, g, own);
    let Wants { usable, theirs, .. } = one.wants;
    let free = (body.busy - walked / body.speed / days).max(0.0);
    let who = Goers { kind, adults: g.adults.n, usable, hours: free, days, larder };
    let ways = tables.ways(w, own);
    let mut found = trips(w, p, tables, ways, who);
    let work = liquid(w, (g, own), p, &adults, found.matter, theirs).0;
    if work < 1.0 {
        found = trips(w, p, tables, ways, Goers { hours: free * work, ..who });
    }
    Days { work, visits: found.visits, takes: found.takes, eaten: found.eaten, adults }
}

/// The plan of `one` with its days `days` and its walk, and who comes to each cell of it.
fn planned(w: &World, p: &Parts, tables: &Tables, one: &One, days: &Days, (walked, to): (f64, Option<[f64; 2]>)) -> (Plan, Vec<Visitor>) {
    let g = one.g;
    let coming = days
        .visits
        .iter()
        .map(|v| {
            let there = adult_in(w, p, tables, g, &days.adults, v.cell as usize);
            let body = Body { n: g.adults.n * v.share, busy: v.left, ..there };
            Visitor { id: g.id, body, usable: v.usable, share: v.share }
        })
        .collect();
    let part = one.wants.part;
    let (load, along) = match to {
        Some(_) => (part.load, std::array::from_fn(|s| (part.takes[s] - days.eaten[s]).max(0.0))),
        None => (0.0, [0.0; SORTS]),
    };
    let (own, at) = (one.own, g.at);
    (Plan { id: g.id, own, at, work: days.work, visits: days.visits.clone(), walked, to, load, along }, coming)
}

/// The share of their working time the liquid they can have allows the adults of record `g` in cell `own` (`adults`,
/// their body there), each eating `matter` mol of body matter a day: their need at full work against their share of the
/// open liquid of their cell as the month found it, the liquid of what they eat (their share, `theirs`, of the take)
/// and what they can fetch (`fauna::way::fetch`); and the work of that way an adult a day, J.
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
