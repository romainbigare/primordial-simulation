//! One level of liquid over floors of heights and areas (laws.md 1.2): over floors in any order (`level_of`), and over
//! the parts of a body of standing liquid together, each over its cell's mean surface (`level_with`).

use super::curve::Part;

/// The level at which `vol` m³ fill floors of heights and areas `floors` (m, m²), sorted here: Σ area × (level -
/// floor) over the floors under it is `vol`, m.
pub fn level_of(floors: &mut [(f64, f64)], vol: f64) -> f64 {
    floors.sort_unstable_by(|p, q| p.0.total_cmp(&q.0));
    let (mut area, mut volume_under) = (0.0, 0.0);
    for (k, &(z, a)) in floors.iter().enumerate() {
        (area, volume_under) = (area + a, volume_under + a * z);
        let level = (vol + volume_under) / area;
        if floors.get(k + 1).is_none_or(|next| level <= next.0) {
            return level;
        }
    }
    f64::NAN
}

/// A level is looked for within this of where it last stood, m, first (`level_with`): most move less in a month.
const NEAR_M: f64 = 0.01;

/// Where a level stands over the parts of a body (`level_with`): between two of their floors, where what they take is
/// the volume (`At`); or at a height of floors where what they take steps over it (`Step(at, over)`: under it at `at`,
/// over it at `over`, the next number up), as the room of pores the level reaches there may.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Level {
    At(f64),
    Step(f64, f64),
}

/// What the floors of parts under a level sum to (`level_with`): the level, m; of each part, how many of its floors lie
/// under it; over all parts, their area, m², their Σ area × height over the lowest floor of them all, m³, and what
/// `extra` takes, m³.
struct Under {
    at: f64,
    count: Vec<usize>,
    area: f64,
    moment: f64,
    extra: f64,
}

/// The level at which the parts `parts`, each over its cell's mean surface (m), take `vol` m³: what stands over the
/// floors under it, Σ area × (level - floor), and what `extra(q, a)` takes over part `q` where `a` m² of it lie under
/// the level (none for none, and growing with `a`). Their lowest floor for none.
///
/// What they take grows with the level, linearly between two heights of floors; so the level is exact, found as one
/// line through the floors under a level `lo` under it (where that line meets `vol` before the next floor, the level is
/// there; else that floor lies under it too), with a halving of the span between `lo` and a level over it at each turn:
/// the line through the floors under `lo` meets `vol` over the level, as what they take only grows faster above. The
/// span starts at the levels `NEAR_M` under and over `near`, where the level last stood (any number, or none: the level
/// is the same, found in fewer turns the nearer it is).
pub(super) fn level_with(parts: &[(&Part, f64)], vol: f64, near: Option<f64>, extra: impl Fn(usize, f64) -> f64) -> Level {
    let (low, high) =
        parts.iter().map(|&(p, z)| p.span(z)).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), s| (l.min(s[0]), h.max(s[1])));
    // What the floors under `x` sum to, `from` the counts of floors under a level at or under `x` (none: count all).
    let under = |x: f64, from: Option<&Under>| {
        debug_assert!(from.is_none_or(|f| f.at <= x), "a level read under the one its counts start from");
        let mut u = Under { at: x, count: Vec::with_capacity(parts.len()), area: 0.0, moment: 0.0, extra: 0.0 };
        for (q, &(p, z)) in parts.iter().enumerate() {
            let (k, s) = from.map_or_else(|| p.below(x - z), |f| p.below_from(x - z, f.count[q]));
            u.count.push(k);
            // (The part's heights are over its own lowest floor.)
            let over = z + p.low() - low;
            (u.area, u.moment, u.extra) = (u.area + s[0], u.moment + s[1] + over * s[0], u.extra + extra(q, s[0]));
        }
        u
    };
    let takes = |u: &Under, x: f64| (x - low) * u.area - u.moment + u.extra;
    // (Each turn takes a floor in or halves the span: it ends over finite numbers, and over no others.)
    assert!(vol.is_finite() && parts.iter().all(|&(_, z)| z.is_finite()), "a level over a volume of {vol} m3 or a surface not finite");
    if vol <= 0.0 || parts.is_empty() {
        return Level::At(low);
    }
    let (mut lo, mut at_lo) = (low, under(low, None));
    let mut hi = high + vol / under(f64::INFINITY, Some(&at_lo)).area;
    for x in near.into_iter().flat_map(|x| [x - NEAR_M, x + NEAR_M]) {
        if x > lo && x < hi {
            let at = under(x, Some(&at_lo));
            if takes(&at, x) <= vol {
                (lo, at_lo) = (x, at);
            } else {
                hi = x;
            }
        }
    }
    loop {
        // The lowest level at which a floor not under `lo` comes under (`entry`): the line through the floors under `lo`
        // holds up to there.
        let next = parts
            .iter()
            .zip(&at_lo.count)
            .filter_map(|(&(p, z), &k)| p.floors().get(k).map(|f| entry(z, f.0)))
            .fold(f64::INFINITY, f64::min);
        if at_lo.area > 0.0 {
            let x = low + (vol - at_lo.extra + at_lo.moment) / at_lo.area;
            if x < next {
                return Level::At(x.max(lo));
            }
            hi = hi.min(x);
        }
        // The floors that come under at `next` taken in: where what they take steps over `vol` there, the level stands
        // at them. Every level read from here on lies over `lo` (`next` is the lowest one over it at which a floor comes
        // under, and `mid` lies between `lo` and `hi`), so the floors under `lo` lie under it too.
        let at_next = under(next, Some(&at_lo));
        if takes(&at_next, next) > vol {
            return Level::Step(next.next_down(), next);
        }
        (lo, at_lo) = (next, at_next);
        let mid = 0.5 * (lo + hi);
        if mid > lo && mid < hi {
            let at_mid = under(mid, Some(&at_lo));
            if takes(&at_mid, mid) <= vol {
                (lo, at_lo) = (mid, at_mid);
            } else {
                hi = mid;
            }
        }
    }
}

/// The lowest level at which a floor `d` over a cell's mean surface at `z` lies under it (`Part::below`: `d < x - z`
/// as rounded), m.
fn entry(z: f64, d: f64) -> f64 {
    let mut x = z + d;
    while x - z <= d {
        x = x.next_up();
    }
    while (x.next_down() - z) > d {
        x = x.next_down();
    }
    x
}

/// `level_with` where only what stands over the floors counts: a level between floors, or at a height of floors.
pub(super) fn level_over(parts: &[(&Part, f64)], vol: f64, near: Option<f64>) -> f64 {
    match level_with(parts, vol, near, |_, _| 0.0) {
        Level::At(x) | Level::Step(x, _) => x,
    }
}

#[cfg(test)]
mod tests {
    use super::{level_over, Part};

    /// A body stands at the same level, bit for bit, wherever its search starts: at no level, near it, on it or far off.
    #[test]
    fn a_level_is_the_same_from_any_start() {
        let mut r = crate::rng::Rng::new(5, 0, 0, crate::rng::Purpose::Weather);
        for _ in 0..50 {
            let parts: Vec<Part> =
                (0..20).map(|_| Part::new(0, (0..64).map(|_| (3.0 * r.normal(), 1e4 * (1.0 + r.f64()))).collect())).collect();
            let over: Vec<(&Part, f64)> = parts.iter().map(|p| (p, 2.0 * r.normal())).collect();
            let vol = 1e8 * r.f64();
            let level = level_over(&over, vol, None);
            for off in [0.0, 1e-4, -0.02, 0.5, -30.0, 1e6] {
                assert_eq!(level_over(&over, vol, Some(level + off)), level, "{vol} m3, from {off} m off");
            }
        }
    }
}
