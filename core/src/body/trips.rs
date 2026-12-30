//! Where the days of a record go (laws.md 3b), by one quantity, what a trip brings an hour away (central place foraging:
//! Orians and Pearson 1979, from memory), taken one part of the month at a time, the best first: the zero-one rule of the
//! diet (Charnov 1976) on places. It does not depend on how finely the cells are cut.

use super::tables::{Tables, There};
use crate::fauna::{self, Body, Gut};
use crate::life::Parts;
use crate::units::DAY;
use crate::World;
use std::collections::BTreeMap;

/// The parts the month's days are given out in, one at a time, as the take is found (`fauna::take::SUBSTEPS`).
const PARTS: usize = fauna::take::SUBSTEPS;

/// A day a record spends in a cell: the share of the month's days that go there, the way there, m, and the working time a
/// day left after the walk, s.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Visit {
    pub cell: u32,
    pub share: f64,
    pub metres: f64,
    pub left: f64,
}

/// Who goes: the kind (`Tables::kind`), its adults, the most one can use a day, J, its working time a day, s, and the
/// days of the month.
#[derive(Clone, Copy)]
pub(super) struct Goers {
    pub(super) kind: usize,
    pub(super) adults: f64,
    pub(super) most: f64,
    pub(super) hours: f64,
    pub(super) days: f64,
}

/// A trip worth making: what it brings an hour away, as J a second, and the walk and the time at work of its day, s.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Trip {
    pub(super) value: f64,
    pub(super) walk: f64,
    pub(super) eat: f64,
}

/// The trip to a cell `metres` off where a second of work brings `e` J to body `b`, of `hours` s of working time a day, by
/// one that can use `most` J a day: V = (e t_e − the walk's work) / (t_w + t_e), the walk t_w there and back and the time
/// at work t_e what is left of the day or what brings the most, the less. None where the walk fills the day or brings
/// nothing over its work.
pub(super) fn trip(b: &Body, e: f64, metres: f64, (hours, most): (f64, f64)) -> Option<Trip> {
    let walk = 2.0 * metres / b.speed;
    if walk >= hours || e <= 0.0 {
        return None;
    }
    let eat = (hours - walk).min(most / e);
    let net = e * eat - 2.0 * metres * b.per_m;
    (net > 0.0).then(|| Trip { value: net / (walk + eat), walk, eat })
}

/// What no trip to a cell `metres` off or farther can pass, where a second of work brings at most `e` J and none walks
/// faster than `speed` m/s (a hair above, for rounding): more brought a second, and less walk, never lowers a trip.
fn most_beyond((e, speed): (f64, f64), metres: f64, (hours, most): (f64, f64)) -> f64 {
    let walk = 2.0 * metres / speed;
    let eat = (hours - walk).max(0.0).min(most / e);
    e * eat / (walk + eat).max(f64::MIN_POSITIVE) * (1.0 + 1e-12)
}

/// The best trip over the cells `ways`, the nearest first, of the lower cell where two are as good: the cell, the way and
/// the trip, what is there as `gets` finds it, `top` the most `e` and speed of any of them (`most_beyond`).
pub(super) fn best<'a>(
    ways: &[(u32, f64)],
    gets: impl Fn(u32) -> (&'a Body, f64),
    day: (f64, f64),
    top: (f64, f64),
) -> Option<(u32, f64, Trip)> {
    let mut found: Option<(u32, f64, Trip)> = None;
    for &(c, metres) in ways {
        if found.is_some_and(|f| most_beyond(top, metres, day) < f.2.value) {
            break;
        }
        let (b, e) = gets(c);
        if let Some(t) = trip(b, e, metres, day) {
            if found.is_none_or(|f| t.value > f.2.value || (t.value == f.2.value && c < f.0)) {
                found = Some((c, metres, t));
            }
        }
    }
    found
}

/// A cell the record has worked in this month: the share of each layer it left, and what is found there of what is left.
struct Used {
    left: Vec<f64>,
    gets: fauna::Lone,
}

/// The days of the goers `who` from the cell whose ways are `ways`: the month in `PARTS`, each to the best trip given what
/// they themselves took in the parts before, found again only of the cell just used. Returns the visits and the body
/// matter an adult eats a day in the mean, mol.
pub(super) fn trips(w: &World, p: &Parts, tables: &Tables, ways: &[(u32, f64)], who: Goers) -> (Vec<Visit>, f64) {
    let mut used: BTreeMap<u32, Used> = BTreeMap::new();
    let (mut visits, mut matter): (Vec<Visit>, f64) = (Vec::new(), 0.0);
    for _ in 0..PARTS {
        let gets = |c: u32| {
            let there = tables.there(w, p, who.kind, c as usize);
            (&there.body, used.get(&c).map_or(there.gets.e, |u| u.gets.e))
        };
        let top = tables.top(who.kind);
        let top = (used.values().fold(top.0, |a, u| a.max(u.gets.e)), top.1);
        let Some((c, metres, t)) = best(ways, gets, (who.hours, who.most), top) else { break };
        let there: &There = tables.there(w, p, who.kind, c as usize);
        let now = used.get(&c).map_or(&there.gets, |u| &u.gets);
        matter += now.matter * t.eat / PARTS as f64;
        let time = t.eat * who.adults * who.days / PARTS as f64;
        let left = eaten(w, c, (used.get(&c).map(|u| &u.left[..]), &now.take), time);
        let gets = fauna::lone(w, c as usize, &Gut::of(&w.chem, p, &w.cfg.phys), &there.body, &left);
        used.insert(c, Used { left, gets });
        let share = 1.0 / PARTS as f64;
        match visits.binary_search_by_key(&c, |v| v.cell) {
            Ok(k) => visits[k].share += share,
            Err(k) => visits.insert(k, Visit { cell: c, share, metres, left: (who.hours - t.walk).min(DAY) }),
        }
    }
    (visits, matter)
}

/// The share of each layer of cell `c` left after `time` s of work by one that takes `take` kg of it a second, from the
/// share `before` (all of it where none).
fn eaten(w: &World, c: u32, (before, take): (Option<&[f64]>, &[f64]), time: f64) -> Vec<f64> {
    take.iter()
        .enumerate()
        .map(|(l, &rate)| {
            let left = before.map_or(1.0, |x| x[l]);
            let kg = fauna::layer_kg(w, c as usize, l) * left;
            if kg > 0.0 {
                left * (1.0 - (rate * time / kg).min(1.0))
            } else {
                left
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An adult that walks 1.25 m/s at 100 J a metre.
    fn walker() -> Body {
        Body { speed: 1.25, per_m: 100.0, ..Body::default() }
    }

    /// Of 20000 s a day, 100 J a second of work: on its own cell 2 MJ take 20000 s, 100 J/s. 5 km off the walk is 8000 s and
    /// 1 MJ, the work what is left, 12000 s: (1.2 MJ − 1 MJ) / 20000 s = 10 J/s. Beyond a day's walk nothing.
    #[test]
    fn a_trip_brings_less_an_hour_away_by_the_walk() {
        let b = walker();
        let at = |metres| trip(&b, 100.0, metres, (20000.0, 2e6));
        assert_eq!(at(0.0), Some(Trip { value: 100.0, walk: 0.0, eat: 20000.0 }));
        assert_eq!(at(5000.0), Some(Trip { value: 10.0, walk: 8000.0, eat: 12000.0 }));
        assert_eq!((at(13000.0), trip(&b, 40.0, 5000.0, (20000.0, 2e6))), (None, None));
    }

    /// A near cell that fills the need beats a far one that fills it too, and a day filled sooner counts.
    #[test]
    fn a_near_place_that_fills_the_need_beats_a_far_one() {
        let b = walker();
        let bodies = [b, b];
        let ways = [(1, 0.0), (0, 5000.0)];
        let gets = |c: u32| (&bodies[c as usize], if c == 0 { 400.0 } else { 200.0 });
        assert_eq!(best(&ways, gets, (20000.0, 2e6), (400.0, 1.25)).map(|x| x.0), Some(1));
    }
}
