//! A record's choice of the place it ends its month at (laws.md 3b). Only one that is short where it stands chooses
//! (`looks`). Every place has one number, its worth: what a month there leaves an adult over all it burns, J, at 0
//! where it just lives (`left_over`; by the books of a month it lived, `digested` - `due`). Of its own place, the places
//! a walk of the month may look at and those it remembers beyond them it takes the best. A place in sight is weighed on
//! what the other records leave of the cells (`others`), what they offer judged a little wrong (`Sight::misjudged`),
//! with the load it takes along; one beyond by the memory of it (`life::memory`), over land (`contract::ways_within`).

use super::larder::{self, Fed, Larder};
use super::left::Kg;
use super::others::Others;
use super::plan::{adult_in, liquid, out, One, Wants};
use super::sight::{Sight, Top};
use super::tables::Tables;
use crate::contract;
use crate::fauna::{self, Body, Use};
use crate::life::{memory, Parts, Place, Situated, CARE_YOUNG};
use crate::rng::{Purpose, Rng};
use crate::units::DAY;
use crate::World;

/// Of the dry samples of a cell, the one a record that comes to it stands on: the middle one in their order.
pub(super) const STANDS_AT: f64 = 0.5;

/// What a month leaves an adult over all it burns, J, where it digests `digested` J: less the heat of digesting it, the
/// share `heat` of it, and the `burned` J besides.
pub(super) fn left_over(digested: f64, heat: f64, burned: f64) -> f64 {
    digested * (1.0 - heat) - burned
}

/// What record `g` burns in a month on the ground of cell `x` besides its walks and the heat of digesting, J an adult,
/// its adults out `hours` s a day, as its books count the hours they really search (`month::bodies`).
pub(super) fn burn(w: &World, g: &Situated, x: usize, hours: f64) -> f64 {
    out(w, g, contract::place(w, x).t, hours).burn / g.adults.n * (1.0 - w.cfg.phys.feeding_heat)
}

/// A choice: its worth, the walk to it, m, and where it ends on the map (none: it stays).
type Choice = (f64, f64, Option<[f64; 2]>);

/// Whether record `g` of cell `own` looks for another place: one that has just grown up (its number is not its line's),
/// hungry or not; else only where it lived last month there (`Situated::last`) and that brought less than it burned. Who
/// has just come lives a month there first, whatever it knows of the cell: it came for what it saw.
pub(super) fn looks(w: &World, own: usize, g: &Situated) -> bool {
    let now = w.month();
    g.id != g.line || g.last.is_some_and(|x| x.month + 1 == now && x.worth < 0.0 && w.cell_under(x.at) == own)
}

/// What the record `one` wants of a month where it stays by `first`, the record that began its line (given where it has
/// just grown up in it and that one is there): what it wants alone, and beyond that its care (c) of what `first` went
/// short of in the last month, by `first`'s own last month (`Situated::last`) in whatever cell it lived it, J: what its
/// adults burned that no take paid. What it gathers for them is burned in their guts, which take up as much more, and the
/// heat of digesting it is on top.
fn staying(w: &World, one: &One, first: Option<&Situated>) -> Wants {
    let Some(first) = first else { return one.wants };
    let short = first.last.filter(|x| x.month + 1 == w.month()).map_or(0.0, |x| (-x.worth * first.adults.n).max(0.0));
    let digested = one.g.care[CARE_YOUNG] as f64 * short / (1.0 - w.cfg.phys.feeding_heat);
    // (`usable` is what one adult digests a day.)
    let more = digested * DAY / (one.g.adults.n * w.cfg.calendar().month as f64);
    let Use { energy, matter, most } = one.wants.usable;
    Wants { usable: Use { energy: energy + more, matter, most: most + more }, ..one.wants }
}

/// How far the record `one` walks in the month, m, and the place on the map it ends at: none where it stays in its own.
/// It goes only to a cell with ground that no liquid stands over. It weighs, for its adults, every cell within a day's
/// walk of the places it looks at, on what the records other than itself leave (`others`, its own outings taking
/// `takes`), and takes the best place, of two alike the one seen before the one remembered, the lower cell before the
/// higher. It goes there only for a gain it can tell: one over staying larger than its own mistake (`Physics::misjudge`)
/// on what the place would bring it, its worth and the month's burning there. To stay is weighed by what it wants there
/// (`staying`, `first` of its line).
pub(super) fn choose(
    w: &World,
    p: &Parts,
    tables: &Tables,
    (others, takes): (&Others, &Kg),
    (one, first): (&One, Option<&Situated>),
) -> (f64, Option<[f64; 2]>) {
    let (own, g, adults, wants) = (one.own, one.g, &one.adults, &one.wants);
    let ways = tables.ways(w, own);
    // (A cell that no way over land reaches within a day's walk is not gone to.)
    let way_to = |c: usize| ways.iter().find(|x| x.0 == c as u32).map(|x| (c, x.1));
    let walks = fauna::within(w, own, &g.genes);
    let places: Vec<(usize, f64)> = walks.iter().filter(|&&c| c != own && contract::land(w, c) > 0.0).filter_map(|&c| way_to(c)).collect();
    let from = std::iter::once(own).chain(places.iter().map(|x| x.0));
    let mut cells: Vec<u32> = from.flat_map(|x| tables.ways(w, x).iter().map(|x| x.0)).collect();
    cells.sort_unstable();
    cells.dedup();
    let judge = &mut Rng::new(w.seed, w.month(), g.id, Purpose::Judge);
    let sight = others.sight(w, p, tables, (g, adults), cells, (takes, &one.sight)).misjudged(w.cfg.phys.misjudge, judge);
    let seen =
        |x: usize, (metres, wants): (f64, &Wants), with: (Larder, f64)| worth(w, p, tables, &sight, (x, g, adults), (metres, wants), with);
    let here = staying(w, one, first);
    let stay = (seen(own, (0.0, &here), (here.stays(), 0.0)), 0.0, None);
    let along = (wants.walks(), wants.part.load);
    let dry = places.iter().filter_map(|&(c, metres)| Some((c, metres, contract::dry_place(w, c, STANDS_AT)?)));
    let others_seen = dry.map(|(c, metres, at)| (seen(c, (metres, wants), along), metres, Some(at)));
    let choices = others_seen.chain(recalled(w, one, &walks));
    let best = choices.fold(stay, |best, x| if x.0 > best.0 { x } else { best });
    let told = |at: [f64; 2]| best.0 - stay.0 > w.cfg.phys.misjudge * (best.0 + burn(w, g, w.cell_under(at), 0.0));
    let (_, walked, place) = if best.2.is_some_and(told) { best } else { stay };
    (walked, place)
}

/// The places record `one` remembers beyond those it sees (the cells `seen`) that a way over land reaches in the
/// working time of a month, in the order of their cells, each by its memory: what an adult digested there, what the
/// month left it (as far as that is still trusted, `memory::doubted`) and its burning, in the share of the working time
/// the walk leaves, or what the load it takes along and what lay there would give it (`at_hand`) where that is more;
/// less its burning and the work of the walk. The place is weighed as shared with the others who lived there: what was
/// digested there counts in part where its own adults and those others are more than lived on it then, and what lay there
/// is among them all.
pub(super) fn recalled(w: &World, one: &One, seen: &[usize]) -> Vec<Choice> {
    let (own, g, adults, wants) = (one.own, one.g, &one.adults, &one.wants);
    let (now, half) = (w.month(), w.cfg.phys.memory_half);
    let beyond = |x: &Place| !seen.contains(&w.cell_under(x.at));
    if !g.places.iter().any(beyond) {
        return Vec::new();
    }
    let days = w.cfg.calendar().month as f64 / DAY;
    let time = adults.busy * days;
    let ways = contract::ways_within(w, own, adults.speed * time);
    // (What is remembered has no day planned: its walk and what lies there are weighed by the burning with no search.)
    let (burn, heat) = (burn(w, g, own, 0.0), w.cfg.phys.feeding_heat);
    let memories = g.places.iter().zip(memory::doubted(&g.places, g.usual, now, half)).filter(|x| beyond(x.0));
    let reached = memories.filter_map(|(x, over)| {
        let c = w.cell_under(x.at) as u32;
        let metres = ways.iter().find(|y| y.0 == c)?.1;
        let left = (1.0 - metres / adults.speed / time).max(0.0);
        let kept = memory::trust(now, x.month, half);
        let lay = Larder { kg: x.kg.map(|kg| kg * kept), diet: x.diet, chew: x.chew };
        let sharing = x.others + g.adults.n;
        let lies = at_hand(wants, [(wants.walks(), g.adults.n), (lay, sharing)], (days, adults.busy * left)) * days;
        let moves = metres * wants.per_m + carried(adults, metres, wants.part.load);
        let digested = (over + burn) * ((x.own + x.others) / sharing).min(1.0);
        let worth = (digested * left - burn).max(left_over(lies, heat, burn)) - moves;
        Some((c, (worth, metres, Some(x.at))))
    });
    let mut reached: Vec<_> = reached.collect();
    reached.sort_by_key(|x| x.0);
    reached.into_iter().map(|x| x.1).collect()
}

/// What an adult who wants `wants` digests in a day of `hours` s from what is at hand alone, J: from each of `larders` in
/// turn, each as it lies, whole, with the adults who share it: the part of it that falls to one of them a day of `days`.
fn at_hand(wants: &Wants, larders: [(Larder, f64); 2], (days, hours): (f64, f64)) -> f64 {
    let none = |_: u32| -> (&Body, &fauna::Lone) { unreachable!("no way out") };
    let (mut usable, mut hours, mut got) = (wants.usable, hours, 0.0);
    for (larder, among) in larders {
        let fed = larder::fed(&[], none, (usable, hours), larder.one_of(among * days), Top::default());
        (usable, hours, got) = (fed.usable, fed.hours, got + fed.got.total());
    }
    got
}

/// The work of carrying `load` kg `metres` far, J an adult of `adults`: each adult's part of it, as a month's walk pays
/// it (`month::bodies`).
fn carried(adults: &Body, metres: f64, load: f64) -> f64 {
    if load > 0.0 {
        metres * adults.per_m * load / (adults.n * adults.m)
    } else {
        0.0
    }
}

/// The worth to record `g` of living the month from cell `x` as it sees it, `metres` of walk away, with `larder` and a
/// load of `load` kg fresh taken along: what the days from there digest and what its larder gives them (`day`), of the
/// working time left after the walk there in the share of it the liquid there allows, over the month's days, less the
/// heat of digesting, the work of the days' walks, of the walk there of all its members, of the load and of the way to
/// liquid, and what it burns besides on that cell's ground with its adults out for the time the day is at work.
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
    let at_work = fed.day.map_or(0.0, |d| d.outings.iter().flatten().map(|o| o.time[0] + o.time[1]).sum());
    // (A day's `net` is what its outings digest less their walks there and back.)
    let there_and_back = |d: &super::outing::Day| d.outings.iter().flatten().map(|o| 2.0 * o.metres * body.per_m).sum::<f64>();
    let (net, walks) = fed.day.map_or((0.0, 0.0), |d| (d.net, there_and_back(&d)));
    let moves = metres * wants.per_m + carried(adults, metres, load) + way * days;
    let digested = (net + walks + fed.got.total()) * days;
    left_over(digested, w.cfg.phys.feeding_heat, burn(w, g, x, at_work) + walks * days + moves)
}

/// The day of `hours` s of working time from cell `x` of one who can use `usable`, on the cells as it sees them, with
/// `offer` of a larder (`larder::fed`).
fn day(w: &World, tables: &Tables, sight: &Sight, x: usize, (usable, hours): (Use, f64), offer: Larder) -> Fed {
    let ways = tables.ways(w, x);
    larder::fed(ways, |c| sight.gets(c), (usable, hours), offer, sight.top())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A month's worth by the plan is its worth by the books: what it digested less what it had to burn, its walks and
    /// the heat of digesting among it.
    #[test]
    fn the_plan_and_the_books_give_a_month_one_worth() {
        let (burn, heat) = (3.1e8, 0.1);
        for walks in [0.0, 1.0e7, 2.5e8] {
            for digested in [1.0e8, (burn + walks) / (1.0 - heat), 9.0e8] {
                let due = burn + walks + heat * digested;
                let planned = left_over(digested, heat, burn + walks);
                assert!((planned - (digested - due)).abs() < 1e-6, "{planned} for {digested} digested of {due} due");
            }
        }
    }
}
