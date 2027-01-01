//! A day of eating solved as one (laws.md 3b): what a body can use and take up in a day (`Use`), and the time it spends on
//! each of two diets for it, the diet by all the energy and the diet by body matter.

use std::cmp::Ordering;

/// Two quantities a day's solve tells apart by less than this share count as one.
const SAME: f64 = 1e-9;

/// What a diet digests a unit of time: J of fuel and split walls, and J of body matter.
pub(crate) type Diet = (f64, f64);

/// What a member can use in a day, or what a sum of members can, J of what is digested: `energy` to burn, to pay the work
/// of building and to store, and body matter to build with, counted as what burning it frees (`Gut::matter`). Body matter
/// fills `matter` first and counts for `energy` over it; fuel and split walls count for `energy` alone. `most` is all their
/// guts take up in a day, used or not (`Body::intake`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Use {
    pub energy: f64,
    pub matter: f64,
    pub most: f64,
}

/// `a` against `b`, equal where they are the `SAME` (an infinite one only to itself).
pub(crate) fn against(a: f64, b: f64) -> Ordering {
    if a == b || ((a - b).is_finite() && (a - b).abs() <= SAME * a.abs().max(b.abs())) {
        Ordering::Equal
    } else {
        a.total_cmp(&b)
    }
}

impl Use {
    /// Both needs together.
    pub(crate) fn total(self) -> f64 {
        self.energy + self.matter
    }

    /// Both needs and the most taken up, `by` times.
    pub(crate) fn scaled(self, by: f64) -> Use {
        Use { energy: self.energy * by, matter: self.matter * by, most: self.most * by }
    }

    /// The time one who eats the diet `x` alone eats it: until both needs are filled where the body matter need is met by
    /// then (the matter over its need counting for energy), else until the fuel fills the energy need, and no longer than
    /// its gut takes up (`most`). Infinite where none of these comes.
    pub(crate) fn filled_in(self, (fuel, matter): Diet) -> f64 {
        let both = self.total() / (fuel + matter);
        let filled = if both.is_finite() && matter * both >= self.matter {
            both
        } else if fuel > 0.0 {
            self.energy / fuel
        } else {
            f64::INFINITY
        };
        filled.min(self.most / (fuel + matter))
    }

    /// The time past which more of the diet `x` fills neither need, for one who eats it alone: past the energy need it
    /// still fills the body matter need (the matter over that need counting for energy), and no longer than its gut takes
    /// up (`most`). Infinite where none of these comes.
    pub(crate) fn full_in(self, (fuel, matter): Diet) -> f64 {
        let filled = if matter > 0.0 { (self.matter / matter).max(self.total() / (fuel + matter)) } else { self.energy / fuel };
        filled.min(self.most / (fuel + matter))
    }

    /// What is left of it after `t` of the diet `x` alone: a need filled to within rounding is filled.
    pub(crate) fn after(self, x: Diet, t: f64) -> Use {
        let got = self.got([x, (0.0, 0.0)], [t, 0.0]);
        let rest = |a: f64, b: f64| if against(a, b).is_gt() { a - b } else { 0.0 };
        Use { energy: rest(self.energy, got.energy), matter: rest(self.matter, got.matter), most: rest(self.most, got.most) }
    }

    /// (`filled_in`) within `time`, and whether the diet `x` alone then meets the body matter need, so that a day has no
    /// use for another.
    pub(crate) fn alone(self, x: Diet, time: f64) -> (f64, bool) {
        let t = self.filled_in(x).min(time);
        (t, x.1 * t >= self.matter * (1.0 - SAME))
    }

    /// What of its needs the times `t` on the `diets` fill, and in `most` all they digest.
    pub(crate) fn got(self, diets: [Diet; 2], t: [f64; 2]) -> Use {
        let fuel = diets[0].0 * t[0] + diets[1].0 * t[1];
        let eaten = diets[0].1 * t[0] + diets[1].1 * t[1];
        let matter = eaten.min(self.matter);
        Use { energy: (fuel + (eaten - matter)).min(self.energy), matter, most: fuel + eaten }
    }

    /// The times on the two `diets` of a day with `time` for both, what one takes counting as far as it can use it:
    /// - the first alone, where it meets both needs;
    /// - else the two times that meet both needs exactly, nothing wasted, where there are such and the time and the gut
    ///   allow them;
    /// - else the energy need first, then the most body matter that the time and the gut allow, past the energy need where
    ///   the diets are that poor in it, then the least digested, then the most on the first;
    /// - and where the first finds nothing and the energy need is unfilled, the time left goes on it, searching.
    pub(crate) fn day(self, diets: [Diet; 2], time: f64) -> [f64; 2] {
        let (t, met) = self.alone(diets[0], time);
        if met {
            return [t, 0.0];
        }
        let mut t = self.exact(diets, time).unwrap_or_else(|| self.most_of_them(diets, time));
        // (One whose first diet finds nothing, its energy need unfilled, searches on for the rest of its time.)
        if diets[0] == (0.0, 0.0) && self.got(diets, t).energy < self.energy {
            t[0] = time - t[1];
        }
        t
    }

    /// The times that meet both needs exactly within `time` and `most`, if any.
    fn exact(self, [a, b]: [Diet; 2], time: f64) -> Option<[f64; 2]> {
        let needs = self.total();
        if needs > self.most {
            return None;
        }
        let t = meet((a.0 + a.1, b.0 + b.1, needs), (a.1, b.1, self.matter))?;
        (t[0] >= 0.0 && t[1] >= 0.0 && t[0] + t[1] <= time).then_some(t)
    }

    /// The best times of a day in which the needs cannot be met exactly: the best is at a corner of what the time, the gut
    /// and the needs bound, so every corner is tried.
    fn most_of_them(self, diets: [Diet; 2], time: f64) -> [f64; 2] {
        let [a, b] = diets;
        let lines = [
            (1.0, 0.0, 0.0),
            (0.0, 1.0, 0.0),
            (1.0, 1.0, time),
            (a.0 + a.1, b.0 + b.1, self.most),
            (a.0, b.0, self.energy),
            (a.1, b.1, self.matter),
        ];
        let mut best = ([0.0; 2], self.got(diets, [0.0; 2]));
        for (k, &p) in lines.iter().enumerate() {
            for &q in &lines[..k] {
                let Some(t) = meet(p, q) else { continue };
                if t[0] < -SAME || t[1] < -SAME {
                    continue;
                }
                let t = [t[0].max(0.0), t[1].max(0.0)];
                let got = self.got(diets, t);
                if against(t[0] + t[1], time).is_gt() || against(got.most, self.most).is_gt() {
                    continue;
                }
                let order = against(got.energy, best.1.energy)
                    .then_with(|| against(got.matter, best.1.matter))
                    .then_with(|| against(best.1.most, got.most))
                    .then_with(|| against(best.0[1], t[1]));
                if order.is_gt() {
                    best = (t, got);
                }
            }
        }
        best.0
    }
}

/// Where the lines a x + b y = c of `p` and `q` meet, if both have a finite c and they are not alongside.
fn meet((a, b, c): (f64, f64, f64), (d, e, f): (f64, f64, f64)) -> Option<[f64; 2]> {
    let det = a * e - b * d;
    if !c.is_finite() || !f.is_finite() || det.abs() <= SAME * ((a * e).abs() + (b * d).abs()) {
        return None;
    }
    Some([(c * e - b * f) / det, (a * f - c * d) / det])
}

impl std::ops::AddAssign for Use {
    fn add_assign(&mut self, x: Use) {
        (self.energy, self.matter, self.most) = (self.energy + x.energy, self.matter + x.matter, self.most + x.most);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A diet with hardly any body matter in it, whose time for the need overflows, takes no more than the day.
    #[test]
    fn a_diet_with_next_to_no_matter_keeps_within_the_day() {
        let needs = Use { energy: 8.0, matter: 2.0, most: 20.0 };
        for poor in [1e-30, 1e-308, f64::MIN_POSITIVE / 8.0] {
            let t = needs.day([(0.0, 0.0), (0.0, poor)], 1.0);
            assert!(t.iter().all(|x| x.is_finite()) && t[0] + t[1] <= 1.0 + 1e-9, "{t:?} on {poor:e}");
        }
    }

    /// A diet rich in fuel, with both needs unfilled, fills something until its body matter fills that need, past the energy
    /// need that its fuel filled long before, or until the gut is full.
    #[test]
    fn nothing_is_over_while_it_still_fills_a_need() {
        let diet = (9.0, 1.0);
        let needs = Use { energy: 8.0, matter: 2.0, most: 100.0 };
        assert_eq!((needs.filled_in(diet), needs.full_in(diet)), (8.0 / 9.0, 2.0));
        assert_eq!(Use { most: 15.0, ..needs }.full_in(diet), 1.5);
        // (Where the body matter fills first, both needs are filled together.)
        assert_eq!(needs.full_in((1.0, 4.0)), 2.0);
        assert_eq!((needs.full_in((4.0, 0.0)), Use { energy: 0.0, ..needs }.full_in(diet)), (2.0, 2.0));
    }

    /// Whatever the diets, the needs, the time and the gut: the day keeps within the time and the gut, and no pair of
    /// times of a fine grid within them fills more of the energy need, or as much of it and more of the body matter need.
    #[test]
    fn no_times_within_the_day_and_the_gut_do_better() {
        let mut r = crate::rng::Rng::new(1, 1, 1, crate::rng::Purpose::Fauna);
        for _ in 0..3000 {
            let diets = [(r.f64() * 10.0, r.f64() * r.f64() * 5.0), (r.f64() * 5.0, r.f64() * 5.0)];
            let needs = Use { energy: r.f64() * 8.0, matter: r.f64() * 2.0, most: r.f64() * 14.0 };
            let time = 0.2 + r.f64();
            let t = needs.day(diets, time);
            let got = needs.got(diets, t);
            assert!(t[0] >= 0.0 && t[1] >= 0.0 && t[0] + t[1] <= time * (1.0 + 1e-9), "{t:?} of {time}");
            assert!(got.most <= needs.most * (1.0 + 1e-9), "{} over {}", got.most, needs.most);
            // (The first diet alone eats no further than its own fuel and the needs ask.)
            if needs.alone(diets[0], time).1 {
                continue;
            }
            for i in 0..=60 {
                for j in 0..=60 - i {
                    let x = needs.got(diets, [time * i as f64 / 60.0, time * j as f64 / 60.0]);
                    let better = against(x.energy, got.energy).then_with(|| against(x.matter, got.matter));
                    assert!(x.most > needs.most || better.is_le(), "{x:?} against {got:?} of {needs:?} on {diets:?}");
                }
            }
        }
    }
}
