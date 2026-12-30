//! The takers over a cut of the cells (`recell`): each part takes its old cell's members by its land. Counts are real
//! (whole below `N_WHOLE`, a mean above it, `members`); what the members hold goes with them, and a slot's heat by the
//! heat capacity each part holds of it.

use super::members::whole;
use super::{Fauna, FS, GROUPS, NF, NG, NO_ROOT, N_WHOLE};
use crate::recell::CutCells;
use crate::rng::{Purpose, Rng};

/// The takers of each new cell of `f` from those `old` of the old ones, shared by the land `land` of the new cells, the
/// draws keyed by the world's `seed` and `month`.
pub(crate) fn recell(
    old: &[&Fauna],
    f: &CutCells,
    land: &[f64],
    (seed, month): (u64, u64),
    cap: impl Fn(&Fauna, usize) -> f64,
) -> Vec<Fauna> {
    let mut new: Vec<Fauna> = f.parent.iter().map(|&i| old[i].clone()).collect();
    let (mut count, mut held) = (vec![0.0; f.n()], vec![0.0; f.n()]);
    for (i, c) in old.iter().enumerate().filter(|&(i, c)| f.parts[i].len() > 1 && c.any()) {
        let parts = &f.parts[i];
        for g in 0..GROUPS {
            members(c.groups[g].n, f, i, land, Rng::new(seed, month, (i * GROUPS + g) as u64, Purpose::Cut), &mut count);
            parts.iter().for_each(|&q| new[q].groups[g].n = count[q]);
            let w = if c.groups[g].n > 0.0 { &count[..] } else { land };
            for k in 0..NF {
                f.share_of(i, c.groups[g].mol[k], w, |p, v| new[p].groups[g].mol[k] = v);
            }
        }
        for x in (0..FS).filter(|&x| c.root[x] != NO_ROOT) {
            parts.iter().for_each(|&q| held[q] = cap(&new[q], x));
            let w = if parts.iter().any(|&q| held[q] > 0.0) { &held[..] } else { land };
            f.share_of(i, c.e[x], w, |p, v| new[p].e[x] = v);
        }
        parts.iter().for_each(|&q| empty_slots(&mut new[q]));
    }
    new
}

/// The `n` members of a group of old cell `i` among its parts, into `count`, by the shares of land. Under `N_WHOLE` the
/// count is whole and each member draws its part. Else each part but the heir takes its share, made whole where that is
/// under `N_WHOLE` (`members::whole`, never more than is left), and the heir takes the rest, made whole the same way: so the
/// parts add up to `n`, save the fraction of a member where the heir too falls under `N_WHOLE` with a fraction.
fn members(n: f64, f: &CutCells, i: usize, land: &[f64], mut draws: Rng, count: &mut [f64]) {
    let parts = &f.parts[i];
    parts.iter().for_each(|&q| count[q] = 0.0);
    let (heir, all) = (f.heir(i, land), parts.iter().map(|&q| land[q]).sum::<f64>());
    if n < N_WHOLE && all > 0.0 {
        for _ in 0..n as u64 {
            let mut x = draws.f64() * all;
            let to = parts.iter().copied().find(|&q| {
                x -= land[q];
                x < 0.0
            });
            count[to.unwrap_or(heir)] += 1.0;
        }
        return;
    }
    let mut left = n;
    for &q in parts.iter().filter(|&&q| q != heir && all > 0.0) {
        let share = n * (land[q] / all);
        count[q] = if share < N_WHOLE { whole(share, &mut draws).min(left.floor()) } else { share };
        left -= count[q];
    }
    count[heir] = whole(left, &mut draws);
}

/// Empty each slot of `c` that no member and no matter is left in.
fn empty_slots(c: &mut Fauna) {
    let held: Vec<usize> = c.held().collect();
    for x in held {
        let none = |g: usize| c.groups[g].n == 0.0 && c.groups[g].mol.iter().all(|&m| m == 0.0);
        if none(x) && none(FS + x) && c.e[x] == 0.0 {
            (c.genes[x], c.root[x], c.net[x]) = ([0.0; NG], NO_ROOT, 0.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A group over `N_WHOLE` whose parts fall under it: each part whole, and their sum the group's members.
    #[test]
    fn a_large_group_cut_into_small_parts_is_whole_in_each() {
        let f = CutCells { parent: vec![0; 16], parts: vec![(0..16).collect()] };
        let land: Vec<f64> = (0..16).map(|q| 1.0 + (q % 3) as f64).collect();
        let mut count = vec![0.0; 16];
        for (n, seed) in [(N_WHOLE, 1), (200.0, 2), (1000.0, 3)] {
            members(n, &f, 0, &land, Rng::new(seed, 0, 0, Purpose::Cut), &mut count);
            assert_eq!(count.iter().sum::<f64>(), n);
            assert!(count.iter().all(|&c| c >= 0.0 && (c >= N_WHOLE || c.fract() == 0.0)), "{count:?}");
        }
    }
}
