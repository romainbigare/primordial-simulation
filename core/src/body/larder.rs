//! A day with a larder (laws.md 3b): what a record has at no walk and no search, of each sort of a holding
//! (`life::holding`), is one more thing to eat in the day. The sorts come by falling energy an hour of chewing; each is eaten
//! only where it brings more an hour than the best day out for what is still needed in the time left, so the zero-one
//! rule of the diet (Charnov 1976) holds between the larder and the places.

use super::outing::{self, Day};
use super::tables::Top;
use crate::fauna::{self, Body, Diet, Use};
use crate::life::holding::SORTS;

/// What there is to eat of each sort, kg, what an adult digests of a kg, J, and the seconds it chews a kg.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(super) struct Larder {
    pub(super) kg: [f64; SORTS],
    pub(super) diet: [Diet; SORTS],
    pub(super) chew: [f64; SORTS],
}

impl Larder {
    /// The larder with the part of each sort that falls to one of `among` (adults times days).
    pub(super) fn one_of(self, among: f64) -> Larder {
        Larder { kg: self.kg.map(|kg| kg / among), ..self }
    }

    /// The larder with no more of each sort than `kg`.
    pub(super) fn at_most(self, kg: [f64; SORTS]) -> Larder {
        Larder { kg: std::array::from_fn(|s| self.kg[s].min(kg[s])), ..self }
    }

    /// What a kg of the sort `sort` brings an hour of chewing, as J a second.
    fn rate(&self, sort: usize) -> f64 {
        (self.diet[sort].0 + self.diet[sort].1) / self.chew[sort]
    }
}

/// An adult's day with a larder: the day out, the needs and the working time the larder leaves for it, s, what it eats of
/// each sort, kg, and what of its needs that fills, with the body matter it eats there, J.
pub(super) struct Fed {
    pub(super) day: Option<Day>,
    pub(super) usable: Use,
    pub(super) hours: f64,
    pub(super) eaten: [f64; SORTS],
    pub(super) got: Use,
    pub(super) matter: f64,
}

/// What a day out brings an hour away, J a second: what it brings over its walks' work, over its walks and work.
fn rate(day: &Option<Day>) -> f64 {
    let time = |d: &Day| d.outings.iter().flatten().map(|o| o.walk + o.time[0] + o.time[1]).sum::<f64>();
    day.as_ref().map_or(0.0, |d| d.net / time(d))
}

/// The day of one who can use `usable` with `hours` s of working time and `offer` kg of each sort at hand, from a cell of
/// ways `ways`, what is in a cell as `gets` finds it, the most of it `top` (`outing::day`). Of each sort that brings more
/// an hour than the day out, as much is eaten as fills a need and the time allows, and the day out is found again for
/// what is left; where no day out pays, that is all that fills a need.
pub(super) fn fed<'a>(
    ways: &[(u32, f64)],
    gets: impl Fn(u32) -> (&'a Body, &'a fauna::Lone),
    (usable, hours): (Use, f64),
    offer: Larder,
    top: Top,
) -> Fed {
    let out = |usable: Use, hours: f64| outing::day(ways, &gets, (usable, hours), top);
    let mut fed = Fed { day: out(usable, hours), usable, hours, eaten: [0.0; SORTS], got: Use::default(), matter: 0.0 };
    let mut order: [usize; SORTS] = std::array::from_fn(|sort| sort);
    order.sort_by(|&a, &b| offer.rate(b).total_cmp(&offer.rate(a)));
    for sort in order.into_iter().filter(|&sort| offer.kg[sort] > 0.0) {
        if offer.rate(sort) <= rate(&fed.day) {
            break;
        }
        let (diet, chew) = (offer.diet[sort], offer.chew[sort]);
        let kg = offer.kg[sort].min(fed.usable.filled_in(diet)).min(fed.hours / chew);
        if kg <= 0.0 {
            continue;
        }
        let left = fed.usable.after(diet, kg);
        fed.got += Use { energy: fed.usable.energy - left.energy, matter: fed.usable.matter - left.matter, most: 0.0 };
        (fed.usable, fed.hours, fed.eaten[sort]) = (left, fed.hours - kg * chew, kg);
        fed.matter += diet.1 * kg;
        fed.day = out(fed.usable, fed.hours);
    }
    fed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::life::holding::{OPEN, SHUT};

    /// One cell at no walk where a second of work brings `rate` J, half of it body matter, and the larder of an adult:
    /// `kg` of each sort, 10 MJ a kg half of it body matter, chewed in 10 s (1 MJ/s) the open and in 100000 s (100 J/s)
    /// the shut.
    fn day_of(rate: f64, kg: f64, usable: Use, hours: f64) -> Fed {
        let b = Body { speed: 1.25, per_m: 100.0, ..Body::default() };
        let got = fauna::Got { fuel: 0.5 * rate, matter: 0.5 * rate, take: Vec::new() };
        let lone = fauna::Lone { all: got.clone(), matter: got };
        let top = Top { all: rate, matter: 0.5 * rate, matter_all: rate, speed: 1.25 };
        let larder = Larder { kg: [kg; SORTS], diet: [(5e6, 5e6); SORTS], chew: [10.0, 1e5] };
        fed(&[(0, 0.0)], |_| (&b, &lone), (usable, hours), larder, top)
    }

    const NEEDS: Use = Use { energy: 8e6, matter: 2e6, most: 2e7 };

    /// Out brings 1000 J/s: the open, at 1 MJ/s, is eaten and the day out fills what it leaves; the shut, at 100 J/s, is
    /// left, plenty as it is.
    #[test]
    fn a_sort_is_eaten_only_where_it_brings_more_an_hour_than_the_day_out() {
        let fed = day_of(1000.0, 0.4, NEEDS, 50000.0);
        assert_eq!((fed.eaten[OPEN], fed.eaten[SHUT]), (0.4, 0.0));
        let out: Use = fed.day.expect("a day out").outings[0].expect("an outing").usable;
        assert!((fed.got.energy + fed.got.matter + out.energy + out.matter - 1e7).abs() < 1.0, "{out:?} {:?}", fed.got);
        assert!((fed.hours - (50000.0 - 4.0)).abs() < 1e-9, "{} s left", fed.hours);
    }

    /// With nothing to go out for, the shut is eaten too: as much as fills a need, and no more than the time allows.
    #[test]
    fn where_no_day_out_pays_the_larder_fills_the_needs() {
        let all = day_of(0.0, 0.4, NEEDS, 50000.0);
        assert!(all.day.is_none() && all.eaten[OPEN] == 0.4 && (all.eaten[SHUT] - 0.4).abs() < 1e-12, "{:?}", all.eaten);
        let short = day_of(0.0, 5.0, NEEDS, 50000.0);
        assert_eq!(short.eaten[SHUT], 0.0, "the open fills the needs");
        let slow = day_of(0.0, 0.4, NEEDS, 10004.0);
        assert!((slow.eaten[SHUT] - 0.1).abs() < 1e-9, "{:?}", slow.eaten);
    }

    /// A need the larder fills is filled to the bit: nothing of it is left to go out for.
    #[test]
    fn a_need_the_larder_fills_is_filled() {
        // (Of many diets, some give the need back short of the bit by the kg found for it.)
        for k in 0..200 {
            let diet = (4.9e6 + 7.3e3 * k as f64, 1.3e5);
            let usable = Use { energy: 1.1e7, matter: 3e6, most: 1e9 };
            let larder = Larder { kg: [100.0, 0.0], diet: [diet; SORTS], chew: [10.0; SORTS] };
            let none = |_| unreachable!("no way out");
            let fed = fed(&[], none, (usable, 40000.0), larder, Top::default());
            assert_eq!(fed.usable.energy, 0.0, "diet {k}");
        }
    }
}
