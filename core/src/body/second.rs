//! The second place of a record's day (laws.md 3b): beside the first outing, the cells are weighed for the diet by body
//! matter, each only where it can still make a better day than the best found, by bounds that no day passes.

use super::outing::{diet, Day, Outing, Weighed};
use super::tables::Top;
use crate::fauna::{self, against, Body, Diet, Use};

/// How far above a sum worked out in rounded numbers a bound of it is set, and how far under the best a bound must stay
/// to be told from it: more than the share the solve of a day allows itself (`against`).
const MARGIN: f64 = 1e-8;

/// The best day with a second place beside the first outing `first` (its diet `x`): the cell of the first, then those of
/// `places` (their ways, m, the nearest first), where one can still be better than the best found (`beyond`); of days as
/// good, the lower cell.
pub(super) fn second<'a>(
    places: &[(u32, f64)],
    gets: impl Fn(u32) -> (&'a Body, &'a fauna::Lone),
    (usable, hours): (Use, f64),
    (first, x): (&Outing, Diet),
    (alone, top): (Weighed, Top),
) -> Day {
    let mut best = (alone, first.cell);
    let mut weigh = |cell: u32, metres: f64| {
        let (b, got) = gets(cell);
        let (marks, y) = (best.0.marks(), diet(&got.matter));
        if no_better(b, (usable, hours), (first, x), (cell, metres, y), marks) {
            return marks;
        }
        let Some(new) = split(b, (usable, hours), (first, x), (cell, metres, y)) else { return marks };
        let order = new.against(best.0.marks());
        if order.is_gt() || (order.is_eq() && cell < best.1) {
            best = (new, cell);
        }
        best.0.marks()
    };
    let mut found = weigh(first.cell, first.metres);
    let per_m = gets(first.cell).0.per_m;
    for &(cell, metres) in places {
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
/// the day or costs more than a gut takes up or than what is left of the day could bring, or the most its day could fill
/// and bring an hour away is less.
fn beyond(metres: f64, (usable, hours): (Use, f64), x: Diet, (per_m, top): (f64, Top), found: (f64, f64, f64)) -> bool {
    let walk = 2.0 * metres / top.speed;
    if walk >= hours || 2.0 * metres * per_m >= usable.most {
        return true;
    }
    let digests = (x.0 + x.1).max(top.matter_all) * (1.0 + 1e-12);
    if digests * (hours - walk) * (1.0 + MARGIN) <= 2.0 * metres * per_m {
        return true;
    }
    let energy = (digests * (hours - walk)).min(usable.energy);
    let matter = (x.1.max(top.matter) * (hours - walk)).min(usable.matter);
    let value = (energy + matter) / (walk + (energy + matter) / digests).max(f64::MIN_POSITIVE);
    against(energy, found.0).then_with(|| against(matter, found.1)).then_with(|| value.total_cmp(&found.2)).is_lt()
}

/// Whether `time` s at work on the diet `y` bring no more than the walk of body `b` to a place `metres` off and back
/// costs: such a place is no second place.
pub(super) fn unpaid(b: &Body, metres: f64, y: Diet, time: f64) -> bool {
    (y.0 + y.1) * time * (1.0 + MARGIN) <= 2.0 * metres * b.per_m
}

/// Whether the second place `cell`, `metres` off with diet `y`, cannot make a better day than `found`, without solving
/// its day: the time it leaves at work, in which it brings no more than the richer of the two diets and no more than a gut
/// takes up, does not pay its walk, or cannot fill as much of the needs.
fn no_better(
    b: &Body,
    (usable, hours): (Use, f64),
    (first, x): (&Outing, Diet),
    (cell, metres, y): (u32, f64, Diet),
    (energy, matter, _): (f64, f64, f64),
) -> bool {
    let same = cell == first.cell;
    let walk = if same { first.walk } else { 2.0 * metres / b.speed };
    let left = (hours - walk).max(0.0);
    if !same && unpaid(b, metres, y, left) {
        return true;
    }
    let time = left * (1.0 + MARGIN);
    let digest = ((x.0 + x.1).max(y.0 + y.1) * time).min(usable.most * (1.0 + MARGIN));
    let most_energy = digest.min(usable.energy);
    let most_matter = (x.1.max(y.1) * time).min(digest).min(usable.matter);
    let under = 1.0 - MARGIN;
    most_energy < energy * under || (most_energy <= energy && most_matter < matter * under)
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

    /// Whatever the diets, the needs, the gut, the time and the ways: a second place passed over unsolved has no day, or
    /// one that does not come up to the best it was weighed against (that of another place).
    #[test]
    fn a_second_place_passed_over_makes_no_better_day() {
        let b = Body { speed: 1.25, per_m: 100.0, ..Body::default() };
        let mut r = crate::rng::Rng::new(1, 1, 1, crate::rng::Purpose::Fauna);
        let mut passed = 0;
        for _ in 0..20000 {
            let usable = Use { energy: r.f64() * 2e6, matter: r.f64() * 1e6, most: 1e6 + r.f64() * 4e6 };
            let mut rate = |most: f64| (r.f64() * most, r.f64() * r.f64() * most);
            let (x, y, z) = (rate(200.0), rate(100.0), rate(100.0));
            let (eat, metres, other) = (r.f64() * 20000.0, r.f64() * r.f64() * 9000.0, r.f64() * r.f64() * 9000.0);
            let got = usable.got([x, (0.0, 0.0)], [eat, 0.0]);
            let first = Outing { cell: 0, metres: 0.0, walk: 0.0, time: [eat, 0.0], usable: got, matter: x.1 * eat };
            let day = |cell, metres, y| split(&b, (usable, 20000.0), (&first, x), (cell, metres, y));
            let Some(best) = day(1, other, z) else { continue };
            if no_better(&b, (usable, 20000.0), (&first, x), (2, metres, y), best.marks()) {
                passed += 1;
                assert!(day(2, metres, y).is_none_or(|new| new.against(best.marks()).is_lt()), "{x:?} {y:?} {usable:?}");
            }
        }
        assert!(passed > 0, "no place passed over among the draws");
    }
}
