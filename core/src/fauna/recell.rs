//! The takers over a cut of the cells (`recell`): each part takes its old cell's members by its land. Counts are real:
//! a whole count goes member by member, each to a part drawn by its land, a count held as a mean by the shares of land;
//! what the members hold goes with them.

use super::{Fauna, FS, GROUPS, NF, NG, NO_ROOT};
use crate::recell::CutCells;
use crate::rng::{Purpose, Rng};

/// The takers of each new cell of `f` from those `old` of the old ones, shared by the land `land` of the new cells, the
/// draws keyed by the world's `seed` and `month`.
pub(crate) fn recell(old: &[&Fauna], f: &CutCells, land: &[f64], (seed, month): (u64, u64)) -> Vec<Fauna> {
    let mut new: Vec<Fauna> = f.parent.iter().map(|&i| old[i].clone()).collect();
    let (mut count, mut held) = (vec![0.0; f.n()], vec![0.0; f.n()]);
    for (i, c) in old.iter().enumerate().filter(|&(i, c)| f.parts[i].len() > 1 && c.any()) {
        let parts = &f.parts[i];
        for g in 0..GROUPS {
            members(c.n[g], f, i, land, Rng::new(seed, month, (i * GROUPS + g) as u64, Purpose::Cut), &mut count);
            parts.iter().for_each(|&q| new[q].n[g] = count[q]);
            let w = if c.n[g] > 0.0 { &count[..] } else { land };
            for k in 0..NF {
                f.share_of(i, c.mol[g][k], w, |p, v| new[p].mol[g][k] = v);
            }
        }
        for x in (0..FS).filter(|&x| c.root[x] != NO_ROOT) {
            parts.iter().for_each(|&q| held[q] = new[q].mol[x].iter().chain(&new[q].mol[FS + x]).sum());
            let w = if parts.iter().any(|&q| held[q] > 0.0) { &held[..] } else { land };
            f.share_of(i, c.e[x], w, |p, v| new[p].e[x] = v);
        }
        parts.iter().for_each(|&q| empty_slots(&mut new[q]));
    }
    new
}

/// The `n` members of a group of old cell `i` among its parts, into `count`: a whole count member by member, by `draws`;
/// else by the shares of land.
fn members(n: f64, f: &CutCells, i: usize, land: &[f64], mut draws: Rng, count: &mut [f64]) {
    let parts = &f.parts[i];
    parts.iter().for_each(|&q| count[q] = 0.0);
    let all: f64 = parts.iter().map(|&q| land[q]).sum();
    if n.fract() != 0.0 || all <= 0.0 {
        f.share_of(i, n, land, |p, v| count[p] = v);
        return;
    }
    for _ in 0..n as u64 {
        let mut x = draws.f64() * all;
        let last = f.heir(i, land);
        let to = parts.iter().copied().find(|&q| {
            x -= land[q];
            x < 0.0
        });
        count[to.unwrap_or(last)] += 1.0;
    }
}

/// Empty each slot of `c` that no member and no matter is left in.
fn empty_slots(c: &mut Fauna) {
    let held: Vec<usize> = c.held().collect();
    for x in held {
        let none = |g: usize| c.n[g] == 0.0 && c.mol[g].iter().all(|&m| m == 0.0);
        if none(x) && none(FS + x) && c.e[x] == 0.0 {
            (c.genes[x], c.root[x], c.net[x]) = ([0.0; NG], NO_ROOT, 0.0);
        }
    }
}
