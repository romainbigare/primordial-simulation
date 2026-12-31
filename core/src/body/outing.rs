//! The outings of a record's day (laws.md 3b), each from where the record lives: to the trip that brings the most an hour
//! away on the diet by all the energy (central place foraging: Orians and Pearson 1979, from memory), and where that diet
//! alone leaves body matter lacking, part of the day to a place for the diet by body matter, the two times solved as one
//! day (`Use::day`).

use super::tables::Top;
use crate::fauna::{self, against, Body, Diet, Use};
use std::cmp::Ordering;

/// A trip worth making: what it brings an hour away, as J a second, the walk and the time at work of its day, s, and what
/// it brings over the walk's work, J.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Trip {
    pub(super) value: f64,
    pub(super) walk: f64,
    pub(super) eat: f64,
    pub(super) net: f64,
}

/// An outing of a day: the cell, the way, m, the walk, s, the time at work there on the diet by all the energy and on the
/// diet by body matter, s, what of a member's needs it fills and in `most` what the member digests there (`Use`), and the
/// body matter it eats there, J.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Outing {
    pub(super) cell: u32,
    pub(super) metres: f64,
    pub(super) walk: f64,
    pub(super) time: [f64; 2],
    pub(super) usable: Use,
    pub(super) matter: f64,
}

/// A day: its outings, the first on the diet by all the energy, and what they bring that counts over their walks' work, J.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Day {
    pub(super) outings: [Option<Outing>; 2],
    pub(super) net: f64,
}

impl Day {
    /// Each outing with what a member who can use `usable` in a day sets out to get on it: what the plan has it fill there,
    /// and of what the plan leaves unfilled, of the needs and of what its gut takes up, the outing's share by its time at
    /// work. A day of one outing sets out for all of it, so that what a cell holds beyond the forecast is there to take.
    pub(super) fn sets_out(&self, usable: Use) -> impl Iterator<Item = (&Outing, Use)> {
        let outings = || self.outings.iter().flatten();
        let at_work = |o: &Outing| o.time[0] + o.time[1];
        let (mut filled, time) = (Use::default(), outings().map(at_work).sum::<f64>());
        outings().for_each(|o| filled += o.usable);
        let unfilled = Use {
            energy: (usable.energy - filled.energy).max(0.0),
            matter: (usable.matter - filled.matter).max(0.0),
            most: (usable.most - filled.most).max(0.0),
        };
        outings().map(move |o| {
            let mut x = o.usable;
            x += unfilled.scaled(at_work(o) / time);
            (o, x)
        })
    }
}

/// A day weighed: what of the needs it fills, what that brings an hour away, J a second, and the day.
#[derive(Clone, Copy)]
struct Weighed {
    got: Use,
    value: f64,
    day: Day,
}

impl Weighed {
    /// A day is better that fills more of the energy need, then more of the body matter need, then brings more an hour.
    fn against(&self, (energy, matter, value): (f64, f64, f64)) -> Ordering {
        against(self.got.energy, energy).then_with(|| against(self.got.matter, matter)).then_with(|| self.value.total_cmp(&value))
    }

    fn marks(&self) -> (f64, f64, f64) {
        (self.got.energy, self.got.matter, self.value)
    }
}

/// The trip to a cell `metres` off where a second of work brings `e` J that body `b` can use and `fill` s of work bring all
/// it can use, in `hours` s of working time: V = (e t_e − the walk's work) / (t_w + t_e), the walk t_w there and back and
/// the time at work t_e what is left of the day or what fills it, the less. None where the walk fills the day or brings
/// nothing over its work.
pub(super) fn trip(b: &Body, (e, fill): (f64, f64), metres: f64, hours: f64) -> Option<Trip> {
    let walk = 2.0 * metres / b.speed;
    if walk >= hours || e <= 0.0 {
        return None;
    }
    let eat = (hours - walk).min(fill);
    let net = e * eat - 2.0 * metres * b.per_m;
    (net > 0.0).then(|| Trip { value: net / (walk + eat), walk, eat, net })
}

/// What no trip to a cell `metres` off or farther can pass, where a second of work brings at most `e` J, a trip at most
/// `most` J that can be used, and none walks faster than `speed` m/s (a hair above, for rounding): more brought a second,
/// and less walk, never lowers a trip.
fn most_beyond((e, speed): (f64, f64), metres: f64, (hours, most): (f64, f64)) -> f64 {
    let walk = 2.0 * metres / speed;
    let eat = (hours - walk).max(0.0).min(most / e);
    e * eat / (walk + eat).max(f64::MIN_POSITIVE) * (1.0 + 1e-12)
}

/// The best trip over the cells `ways`, the nearest first, of the lower cell where two are as good: the cell, the way and
/// the trip, what is there as `gets` finds it (`trip`), `top` the most `e` and speed of any of them and `most` the most a
/// trip brings that can be used (`most_beyond`).
pub(super) fn best<'a>(
    ways: &[(u32, f64)],
    gets: impl Fn(u32) -> (&'a Body, (f64, f64)),
    (hours, most): (f64, f64),
    top: (f64, f64),
) -> Option<(u32, f64, Trip)> {
    let mut found: Option<(u32, f64, Trip)> = None;
    for &(c, metres) in ways {
        if found.is_some_and(|f| most_beyond(top, metres, (hours, most)) < f.2.value) {
            break;
        }
        let (b, got) = gets(c);
        if let Some(t) = trip(b, got, metres, hours) {
            if found.is_none_or(|f| t.value > f.2.value || (t.value == f.2.value && c < f.0)) {
                found = Some((c, metres, t));
            }
        }
    }
    found
}

/// The diet of what a second of work brings.
fn diet(got: &fauna::Got) -> Diet {
    (got.fuel, got.matter)
}

/// The day of one who can use `usable` with `hours` s of working time, what is in a cell as `gets` finds it, the most of
/// it `top`. The first outing goes to the best trip on the diet by all the energy, until that diet fills what it can
/// (`Use::filled_in`) or the day is over. Where that leaves body matter lacking, every cell is weighed for the diet by
/// body matter beside it (`split`).
pub(super) fn day<'a>(
    ways: &[(u32, f64)],
    gets: impl Fn(u32) -> (&'a Body, &'a fauna::Lone),
    (usable, hours): (Use, f64),
    top: Top,
) -> Option<Day> {
    let there = |c: u32| {
        let (b, got) = gets(c);
        let x = diet(&got.all);
        (b, (x.0 + x.1, usable.filled_in(x)))
    };
    let (cell, metres, trip) = best(ways, there, (hours, usable.total().min(usable.most)), (top.all, top.speed))?;
    let x = diet(&gets(cell).1.all);
    let got = usable.got([x, (0.0, 0.0)], [trip.eat, 0.0]);
    let first = Outing { cell, metres, walk: trip.walk, time: [trip.eat, 0.0], usable: got, matter: x.1 * trip.eat };
    let alone = Day { outings: [Some(first), None], net: trip.net };
    if got.matter >= usable.matter || usable.alone(x, hours - trip.walk).1 {
        return Some(alone);
    }
    let alone = Weighed { got, value: trip.value, day: alone };
    Some(second(ways, gets, (usable, hours), (&first, x), (alone, top)))
}

/// The best day with a second place beside the first outing `first` (its diet `x`): the cell of the first, then the
/// others from the nearest, where one can still be better than the best found (`beyond`); of days as good, the lower cell.
fn second<'a>(
    ways: &[(u32, f64)],
    gets: impl Fn(u32) -> (&'a Body, &'a fauna::Lone),
    (usable, hours): (Use, f64),
    (first, x): (&Outing, Diet),
    (alone, top): (Weighed, Top),
) -> Day {
    let mut best = (alone, first.cell);
    let mut weigh = |cell: u32, metres: f64| {
        let (b, got) = gets(cell);
        let Some(new) = split(b, (usable, hours), (first, x), (cell, metres, diet(&got.matter))) else { return best.0.marks() };
        let order = new.against(best.0.marks());
        if order.is_gt() || (order.is_eq() && cell < best.1) {
            best = (new, cell);
        }
        best.0.marks()
    };
    let mut found = weigh(first.cell, first.metres);
    let per_m = gets(first.cell).0.per_m;
    for &(cell, metres) in ways {
        if beyond(metres, (usable, hours), x, (per_m, top), found) {
            break;
        }
        if cell != first.cell {
            found = weigh(cell, metres);
        }
    }
    best.0.day
}

/// Whether no second place `metres` off or farther can make a better day than `found` (`Weighed::marks`): its walk fills
/// the day or costs more than a gut takes up, or the most its day could fill and bring an hour away is less.
fn beyond(metres: f64, (usable, hours): (Use, f64), x: Diet, (per_m, top): (f64, Top), found: (f64, f64, f64)) -> bool {
    let walk = 2.0 * metres / top.speed;
    if walk >= hours || 2.0 * metres * per_m >= usable.most {
        return true;
    }
    let digests = (x.0 + x.1).max(top.matter_all) * (1.0 + 1e-12);
    let energy = (digests * (hours - walk)).min(usable.energy);
    let matter = (x.1.max(top.matter) * (hours - walk)).min(usable.matter);
    let value = (energy + matter) / (walk + (energy + matter) / digests).max(f64::MIN_POSITIVE);
    against(energy, found.0).then_with(|| against(matter, found.1)).then_with(|| value.total_cmp(&found.2)).is_lt()
}

/// The day of body `b` that splits between the first outing `first` (its diet `x`) and the diet by body matter `y` of
/// cell `cell`, `metres` off: the walks take from the day, and the times on the two are solved as one day (`Use::day`). Of
/// the first outing's own cell it is one outing with both diets; where no time is left for the first, the day is the second
/// outing alone. None where the second is not worth its walk.
fn split(b: &Body, (usable, hours): (Use, f64), (first, x): (&Outing, Diet), (cell, metres, y): (u32, f64, Diet)) -> Option<Weighed> {
    let same = cell == first.cell;
    let walk = if same { 0.0 } else { 2.0 * metres / b.speed };
    let (mut x, mut walks) = (x, [first.walk, walk]);
    if hours - walks[0] - walks[1] <= 0.0 {
        return None;
    }
    let mut t = usable.day([x, y], hours - walks[0] - walks[1]);
    if t[0] <= 0.0 && !same {
        (x, walks) = ((0.0, 0.0), [0.0, walk]);
        t = [0.0, usable.day([x, y], hours - walk)[1]];
    }
    let brings = (y.0 + y.1) * t[1];
    let work = |metres: f64| 2.0 * metres * b.per_m;
    if t[1] <= 0.0 || (!same && brings <= work(metres)) {
        return None;
    }
    let got = usable.got([x, y], t);
    let way = if walks[0] > 0.0 { work(first.metres) } else { 0.0 } + if same { 0.0 } else { work(metres) };
    let net = got.total() - way;
    if net <= 0.0 {
        return None;
    }
    let by_first = usable.got([x, y], [t[0], 0.0]);
    let rest = Use { energy: got.energy - by_first.energy, matter: got.matter - by_first.matter, most: brings };
    let outings = if same {
        [Some(Outing { time: t, usable: got, matter: x.1 * t[0] + y.1 * t[1], ..*first }), None]
    } else {
        let start = (t[0] > 0.0).then(|| Outing { time: [t[0], 0.0], usable: by_first, matter: x.1 * t[0], ..*first });
        [start, Some(Outing { cell, metres, walk, time: [0.0, t[1]], usable: rest, matter: y.1 * t[1] })]
    };
    let value = net / (walks[0] + walks[1] + t[0] + t[1]);
    Some(Weighed { got, value, day: Day { outings, net } })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An adult that walks 1.25 m/s at 100 J a metre.
    fn walker() -> Body {
        Body { speed: 1.25, per_m: 100.0, ..Body::default() }
    }

    fn lone(all: Diet, matter: Diet) -> fauna::Lone {
        let got = |(fuel, matter)| fauna::Got { fuel, matter, take: Vec::new() };
        fauna::Lone { all: got(all), matter: got(matter) }
    }

    fn tops(cells: &[fauna::Lone]) -> Top {
        cells.iter().fold(Top { speed: 1.25, ..Top::default() }, |a, x| Top {
            all: a.all.max(x.all.fuel + x.all.matter),
            matter: a.matter.max(x.matter.matter),
            matter_all: a.matter_all.max(x.matter.fuel + x.matter.matter),
            ..a
        })
    }

    /// Of 20000 s a day, 100 J a second of work: on its own cell 2 MJ take 20000 s, 100 J/s. 5 km off the walk is 8000 s and
    /// 1 MJ, the work what is left, 12000 s: (1.2 MJ − 1 MJ) / 20000 s = 10 J/s. Beyond a day's walk nothing.
    #[test]
    fn a_trip_brings_less_an_hour_away_by_the_walk() {
        let b = walker();
        let at = |metres| trip(&b, (100.0, 2e4), metres, 20000.0);
        assert_eq!(at(0.0), Some(Trip { value: 100.0, walk: 0.0, eat: 20000.0, net: 2e6 }));
        assert_eq!(at(5000.0), Some(Trip { value: 10.0, walk: 8000.0, eat: 12000.0, net: 2e5 }));
        assert_eq!((at(13000.0), trip(&b, (40.0, 5e4), 5000.0, 20000.0)), (None, None));
    }

    /// A near cell that fills the need beats a far one that fills it too, and a day filled sooner counts.
    #[test]
    fn a_near_place_that_fills_the_need_beats_a_far_one() {
        let b = walker();
        let bodies = [b, b];
        let ways = [(1, 0.0), (0, 5000.0)];
        let gets = |c: u32| (&bodies[c as usize], if c == 0 { (400.0, 5e3) } else { (200.0, 1e4) });
        assert_eq!(best(&ways, gets, (20000.0, 2e6), (400.0, 1.25)).map(|x| x.0), Some(1));
    }

    /// The bounds that end a scan of the cells early are exact: the day found is that of the scan of all of them, whatever
    /// their rates, their fuel and body matter, what can be used and what a gut takes up.
    #[test]
    fn the_scan_that_ends_early_finds_the_day_of_the_scan_of_all_cells() {
        let b = walker();
        let mut r = crate::rng::Rng::new(1, 1, 1, crate::rng::Purpose::Fauna);
        let mut split_days = 0;
        for _ in 0..2000 {
            let usable = Use { energy: r.f64() * 2e6, matter: r.f64() * 1e6, most: 1e6 + r.f64() * 4e6 };
            let mut rate = |most: f64| (r.f64() * most, r.f64() * r.f64() * most);
            let cells: Vec<fauna::Lone> = (0..30).map(|_| lone(rate(200.0), rate(100.0))).collect();
            let mut ways: Vec<(u32, f64)> = (0..30).map(|c| (c, if c == 0 { 0.0 } else { r.f64() * r.f64() * 12000.0 })).collect();
            ways.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
            let gets = |c: u32| (&b, &cells[c as usize]);
            let top = tops(&cells);
            let open = Top { all: 1e30, matter: 1e30, matter_all: 1e30, speed: 1e30 };
            let cut = day(&ways, gets, (usable, 20000.0), top);
            assert_eq!(cut, day(&ways, gets, (usable, 20000.0), open));
            let outings = cut.map_or([None, None], |d| d.outings);
            split_days += usize::from(outings[1].is_some());
            let eaten: f64 = outings.iter().flatten().map(|o| o.usable.most).sum();
            assert!(eaten <= usable.most * (1.0 + 1e-9), "{eaten:e} over {:e}", usable.most);
        }
        assert!(split_days > 0, "no day of two outings among the draws");
    }

    /// A record that lives on a cell of plants, nearly all fuel, with prey 100 m off: the day is split so that both needs
    /// are met with nothing over, most of it on the plants and on the prey what brings the body matter.
    #[test]
    fn a_record_beside_plants_and_prey_goes_to_both() {
        let b = walker();
        let cells = [lone((1000.0, 1.0), (1000.0, 1.0)), lone((50.0, 400.0), (50.0, 400.0))];
        let gets = |c: u32| (&b, &cells[c as usize]);
        let usable = Use { energy: 8e6, matter: 2e6, most: f64::INFINITY };
        let found = day(&[(0, 0.0), (1, 100.0)], gets, (usable, 40000.0), tops(&cells)).expect("a day");
        let [Some(first), Some(second)] = found.outings else { panic!("two outings: {found:?}") };
        assert_eq!((first.cell, second.cell), (0, 1));
        let eaten = first.usable.most + second.usable.most;
        assert!((eaten / usable.total() - 1.0).abs() < 1e-9, "{found:?}");
        assert!((first.usable.matter + second.usable.matter - usable.matter).abs() < 1e-3, "{found:?}");
        assert!((first.usable.energy + second.usable.energy - usable.energy).abs() < 1e-3, "{found:?}");
    }
}
