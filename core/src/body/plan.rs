//! A record's plan of its month (laws.md 3b), made at its start from the cells as the month finds them. Its adults'
//! days go out from the cell it lives in to the cells within a day's walk, each weighed for its own adults (`sight`),
//! the days of all records given out together (`trips`), with the holding at its place as their larder (`pile`,
//! `larder`); liquid it cannot have cuts its working time, by the takers' law of thirst (`fauna::work_one`). The
//! records first plan them from where they stand, each with the whole pile; what those plans eat of it is what each
//! asks (`pile::parts`). Then each that is short decides whether to walk as a whole (`walk`), all on one picture: what
//! the others leave of the cells by those first plans (`others`). Where one walks or is given less of the pile than it
//! asked, the days of all are found again, one that walks with what the walk leaves of its working time and with the
//! load it takes along. Nothing of it is saved.

use super::larder::Larder;
use super::left::Kg;
use super::month::{needs, Given, Intake, Need};
use super::others::Others;
use super::pile::{self, Part};
use super::sight::Sight;
use super::tables::Tables;
use super::trips::{trips, Goers, Trips, Visit};
use super::walk::{choose, looks};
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

/// The tables of a month for the records `records`, each with the cell it stands in: the days' walks of the tables go as
/// far as the farthest of their adults'.
pub(super) fn tables_for<'a>(w: &World, p: &Parts, records: impl Iterator<Item = (usize, &'a Situated)>) -> Tables {
    let mut tables = Tables::new(w, p);
    let grown = records.filter(|(_, g)| g.adults.n > 0.0);
    let limit = grown.map(|(own, g)| day_walk(&adult(w, p, &tables, g, own))).fold(0.0, f64::max);
    tables.walk_at_most(limit);
    tables
}

/// What the plans start from: the tables, and the cells within a day's walk of the cell of each record and of the cells
/// a walk may look at of those that look (`walk::looks`). Nothing where no record lives.
pub fn reach(w: &World) -> Reach {
    let records = records(w);
    let Some(p) = Parts::of(&w.chem).filter(|_| !records.is_empty()) else { return Reach { tables: None, seen: Vec::new() } };
    let tables = tables_for(w, &p, records.iter().copied());
    let grown = records.iter().filter(|(_, g)| g.adults.n > 0.0);
    let places = |&(own, g): &(usize, &Situated)| if looks(w, own, g) { fauna::within(w, own, &g.genes) } else { vec![own] };
    let mut walks: Vec<usize> = grown.flat_map(places).collect();
    walks.sort_unstable();
    walks.dedup();
    let ways = crate::par::map_n(walks.len(), crate::par::UNCOUNTED, |k| tables.ways(w, walks[k]));
    let mut seen: Vec<u32> = ways.into_iter().flatten().map(|x| x.0).collect();
    seen.sort_unstable();
    seen.dedup();
    Reach { tables: Some(tables), seen }
}

/// What a record wants of a month: what one of its adults can use a day, the share of the record's burning that is its
/// adults', the work of all its members walking a metre an adult, J, the holding at its place as a larder
/// (`pile::larder`), and what falls to it of that pile (`pile::parts`).
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Wants {
    pub(super) usable: Use,
    pub(super) theirs: f64,
    pub(super) per_m: f64,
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

/// A record that decides and plans: the cell it stands in, itself, an adult's body there, what it wants of the month and
/// what it finds in the cells within a day's walk, as the month found them.
pub(super) struct One<'a> {
    pub(super) own: usize,
    pub(super) g: &'a Situated,
    pub(super) adults: Body,
    pub(super) wants: Wants,
    pub(super) sight: Sight,
}

/// The records `records`, each with the cell it stands in, as they first plan: each with all of the pile at its place.
pub(super) fn ones<'a>(w: &World, p: &Parts, tables: &Tables, records: &[(usize, &'a Situated)]) -> Vec<One<'a>> {
    crate::par::map_n(records.len(), crate::par::UNCOUNTED, |k| {
        let (own, g) = records[k];
        let (adults, sight) = if g.adults.n > 0.0 {
            let adults = adult(w, p, tables, g, own);
            let cells = tables.ways(w, own).iter().map(|x| x.0);
            let mut cells: Vec<u32> = cells.collect();
            cells.sort_unstable();
            (adults, Sight::weigh(w, p, tables, (g, &adults), cells, |_| [], &Sight::default()))
        } else {
            (Body::default(), Sight::default())
        };
        let pile = pile::larder(w, p, tables, (own, g));
        One { own, g, adults, wants: Wants { pile, ..usable(w, g, contract::place(w, own).t) }, sight }
    })
}

/// The days of a record from its cell: the share of its working time the liquid allows, the visits, what they take and
/// what they eat of its larder, kg of each sort.
struct Days {
    work: f64,
    visits: Vec<Visit>,
    takes: Kg,
    eaten: [f64; SORTS],
}

/// The plans of the records, from `reach`, into `Life`: what each does, who comes to each cell and what each is given of
/// the pile at its place.
pub fn plan(w: &mut World, reach: Reach) {
    let (Some(p), Some(tables)) = (Parts::of(&w.chem), reach.tables) else { return };
    let records = records(w);
    let mut all = ones(w, &p, &tables, &records);
    let (mut days, others) = first(w, &p, &tables, &all);
    let asked: Vec<[f64; SORTS]> = days.iter().map(|d| d.eaten).collect();
    all.iter_mut().zip(pile::parts(w, &p, &records, &asked)).for_each(|(one, part)| one.wants.part = part);
    let walks = crate::par::map_n(all.len(), crate::par::UNCOUNTED, |k| {
        let one = &all[k];
        if one.g.adults.n <= 0.0 || !looks(w, one.own, one.g) {
            return (0.0, None);
        }
        choose(w, &p, &tables, (&others, &days[k].takes), one)
    });
    // (One that walks still gathers from where it stands, with the hours its walk leaves. The records share the land, so
    // where the time or the larder of one changes, the days of all are found again.)
    let short = |k: usize| (0..SORTS).any(|s| days[k].eaten[s] > all[k].wants.part.eats[s]);
    if (0..all.len()).any(|k| walks[k].1.is_some() || short(k)) {
        days = pass(w, &p, &tables, &all, |k| {
            let wants = &all[k].wants;
            (walks[k].0, if walks[k].1.is_some() { wants.walks() } else { wants.stays() })
        });
    }
    let planned = crate::par::map_n(all.len(), crate::par::UNCOUNTED, |k| planned(w, &p, &tables, &all[k], &days[k], walks[k]));
    let mut visitors = vec![Vec::new(); w.mesh.cells().n()];
    let eats: Vec<[f64; SORTS]> = days.iter().map(|d| d.eaten).collect();
    let grants = pile::grants(w, &p, &records, &eats);
    let mut plans = Vec::with_capacity(planned.len());
    for (plan, coming) in planned {
        plan.visits.iter().zip(coming).for_each(|(v, who)| visitors[v.cell as usize].push(who));
        plans.push(plan);
    }
    w.life.gather = Gather { plans, visitors, grants };
}

/// The first plans of the records `all`, each from the cell it stands in, and what they leave of the cells (`others`).
fn first(w: &World, p: &Parts, tables: &Tables, all: &[One]) -> (Vec<Days>, Others) {
    let first = pass(w, p, tables, all, |k| (0.0, all[k].wants.pile));
    let others = Others::new(w, first.iter().map(|d| &d.takes));
    (first, others)
}

/// What the records `there` leave of the cells by their first plans (`first`).
pub(super) fn left_by(w: &World, p: &Parts, tables: &Tables, there: &[(usize, &Situated)]) -> Others {
    first(w, p, tables, &ones(w, p, tables, there)).1
}

/// The days of all the records `all` together (`trips`), each from its cell after the walk in the month, m, and with the
/// larder that `with` names for it: with all the working time the walk leaves, and where the liquid some can have cuts
/// theirs, all again with what is left of it.
fn pass(w: &World, p: &Parts, tables: &Tables, all: &[One], with: impl Fn(usize) -> (f64, Larder)) -> Vec<Days> {
    let mut goers: Vec<Goers> = all.iter().enumerate().map(|(k, one)| goer(w, one, with(k))).collect();
    let mut found = trips(w, tables, &goers);
    let work = crate::par::map_n(all.len(), crate::par::UNCOUNTED, |k| {
        let one = &all[k];
        if one.g.adults.n > 0.0 {
            liquid(w, (one.g, one.own), p, &one.adults, found[k].matter, one.wants.theirs).0
        } else {
            1.0
        }
    });
    if work.iter().any(|&x| x < 1.0) {
        goers.iter_mut().zip(&work).for_each(|(goer, work)| goer.hours *= work);
        found = trips(w, tables, &goers);
    }
    let of = |(t, work): (Trips, f64)| Days { work, visits: t.visits, takes: t.takes, eaten: t.eaten };
    found.into_iter().zip(work).map(of).collect()
}

/// `one` as it goes from its cell after a walk of `walked` m in the month, with `larder`.
pub(super) fn goer<'a>(w: &World, one: &'a One, (walked, larder): (f64, Larder)) -> Goers<'a> {
    let days = w.cfg.calendar().month as f64 / DAY;
    let hours = (one.adults.busy - walked / one.adults.speed / days).max(0.0);
    let (own, adults, sight) = (one.own, one.g.adults.n, &one.sight);
    Goers { own, adults, usable: one.wants.usable, hours, days, larder, sight }
}

/// The plan of `one` with its days `days` and its walk, and who comes to each cell of it.
fn planned(w: &World, p: &Parts, tables: &Tables, one: &One, days: &Days, (walked, to): (f64, Option<[f64; 2]>)) -> (Plan, Vec<Visitor>) {
    let g = one.g;
    let coming = days
        .visits
        .iter()
        .map(|v| {
            let there = adult_in(w, p, tables, g, &one.adults, v.cell as usize);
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

/// What record `g` needs in a month on ground at `t` K with its adults out `hours` s a day (`month::needs`).
pub(super) fn out(w: &World, g: &Situated, t: f64, hours: f64) -> Need {
    let intake = Intake { hours, ..Default::default() };
    needs(w, g, &Given { intake, cell: 0, t, remains: 0.0, lying: 0.0 })
}

/// What a record's adults can use a day each, the share of its month's burning that is theirs and the work its members
/// walk by, with no pile.
pub(super) fn usable(w: &World, g: &Situated, t: f64) -> Wants {
    let need = out(w, g, t, w.cfg.phys.busy * DAY);
    let days = w.cfg.calendar().month as f64 / DAY;
    let theirs = if need.burn > 0.0 { need.adults / need.burn } else { 0.0 };
    Wants { usable: need.usable.scaled(1.0 / (g.adults.n * days)), theirs, per_m: need.per_m / g.adults.n, ..Wants::default() }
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
