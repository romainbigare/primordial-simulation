//! The cover over a cut of the cells (`recell`). A patch lies on samples, so each part takes what a patch holds by its
//! land samples that lie in the patch; what lies on the cell's ground at large, by its land. Kinds, genes and every
//! number per plant or per area are its old cell's; an amount is shared, so the parts add up to the whole.

use super::{Cover, Patch, GROUPS, NP, PATCHES, SLOTS};
use crate::recell::CutCells;

/// Where the new cells lie on their old cell's cover: of each new cell its land, m², and by patch the area of its land
/// samples in the patch, m², and the sample of the patch that stands for it (its index in the new cell); and the
/// lowest ground of the old cells and of the new, m.
pub(crate) struct OnParts {
    pub land: Vec<f64>,
    pub patch: [Vec<f64>; PATCHES],
    pub at: Vec<[u32; PATCHES]>,
    pub low: [Vec<f64>; 2],
}

/// The cover of each new cell of `f` from the covers `old` of the old ones, the new cells lying on them as `on` says.
pub(crate) fn recell(old: &[&Cover], f: &CutCells, on: &OnParts) -> Vec<Cover> {
    let mut new: Vec<Cover> = f.parent.iter().map(|&i| old[i].clone()).collect();
    for (i, c) in old.iter().enumerate().filter(|&(i, _)| f.parts[i].len() > 1) {
        // (A patch with no sample in any part lies on the cell's land at large.)
        let weight: [&[f64]; PATCHES] =
            std::array::from_fn(|k| if f.parts[i].iter().any(|&q| on.patch[k][q] > 0.0) { &on.patch[k][..] } else { &on.land[..] });
        shares(c, f, i, (&on.land, weight), &mut new);
        for &q in &f.parts[i] {
            let line = (on.low[0][i] - on.low[1][q]) as f32;
            new[q].held_lines(line);
            patches(&mut new[q], c, f, (i, q), on);
        }
        heat(c, f, i, &on.land, &mut new);
    }
    new
}

/// Share each amount of the cover `c` of old cell `i` among its parts: a slot's by its patch's weights, a patch's dead
/// walls too; what lies on the ground at large by the land.
fn shares(c: &Cover, f: &CutCells, i: usize, (land, patch): (&[f64], [&[f64]; PATCHES]), new: &mut [Cover]) {
    for x in 0..SLOTS {
        let w = patch[c.patch[x] as usize];
        for q in 0..NP {
            f.share_of(i, c.mol[x][q], w, |p, v| new[p].mol[x][q] = v);
        }
        for g in 0..GROUPS {
            f.share_of(i, c.plants[x][g], w, |p, v| new[p].plants[x][g] = v);
        }
        f.share_of(i, c.fell[x], w, |p, v| new[p].fell[x] = v);
    }
    for q in 0..NP {
        for l in 0..c.lying.mol.len() {
            f.share_of(i, c.lying.mol[l][q], land, |p, v| new[p].lying.mol[l][q] = v);
        }
        f.share_of(i, c.cured[q], land, |p, v| new[p].cured[q] = v);
        for k in 0..PATCHES {
            f.share_of(i, c.patches[k].snag[q], patch[k], |p, v| new[p].patches[k].snag[q] = v);
        }
    }
}

/// The patches of new cell `q` of old cell `i`, cover `c`: each the share of its land whose samples lie in it, those it
/// holds none of dropped with their slots (which hold nothing).
fn patches(part: &mut Cover, c: &Cover, f: &CutCells, (i, q): (usize, usize), on: &OnParts) {
    let none_sampled = |k: usize| f.parts[i].iter().all(|&p| on.patch[k][p] <= 0.0);
    let held: [f64; PATCHES] = std::array::from_fn(|k| {
        let sampled = on.patch[k][q];
        if sampled > 0.0 {
            sampled / on.land[q]
        } else if none_sampled(k) && on.land[q] > 0.0 {
            c.patches[k].share
        } else {
            0.0
        }
    });
    let all: f64 = held.iter().sum();
    if all <= 0.0 {
        return;
    }
    let mut kept: [Patch; PATCHES] = std::array::from_fn(|_| Patch::default());
    let (mut place, mut next) = ([None; PATCHES], 0);
    for k in (0..PATCHES).filter(|&k| held[k] > 0.0) {
        kept[next] = Patch { share: held[k] / all, at: on.at[q][k], ..part.patches[k] };
        (place[k], next) = (Some(next as u8), next + 1);
    }
    part.patches = kept;
    for x in 0..SLOTS {
        match place[part.patch[x] as usize] {
            Some(k) => part.patch[x] = k,
            None => part.clear(x),
        }
    }
}

/// The heat of old cell `i`'s cover `c` shared among its parts by the matter each holds, its land where they hold none.
fn heat(c: &Cover, f: &CutCells, i: usize, land: &[f64], new: &mut [Cover]) {
    let held = |c: &Cover| {
        let lists = c.mol.iter().chain(&c.lying.mol).chain(std::iter::once(&c.cured));
        lists.flatten().sum::<f64>() + c.patches.iter().flat_map(|p| p.snag).sum::<f64>()
    };
    let mut w = vec![0.0; f.n()];
    f.parts[i].iter().for_each(|&q| w[q] = held(&new[q]));
    let w = if f.parts[i].iter().any(|&q| w[q] > 0.0) { &w[..] } else { land };
    f.share_of(i, c.e, w, |p, v| new[p].e = v);
}

impl Cover {
    /// Its slots' lines, over its cell's lowest ground, as that ground lies `up` m higher than its old cell's lies over
    /// it (none below the lowest).
    fn held_lines(&mut self, up: f32) {
        for x in 0..SLOTS {
            if self.root[x] != super::NO_ROOT {
                self.line[x] = (self.line[x] + up).max(0.0);
            }
        }
    }
}
