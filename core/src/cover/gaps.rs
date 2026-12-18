//! Gaps (laws.md 3): a closed forest is a mosaic of gaps, each opened where a canopy tree died and its crown left its
//! ground to the light, and of the stands that grow back in them (Watt 1947; the gap models, Shugart 1984). The canopy
//! plants of a slot that die of an event (frost, drowning, flame, a month its upkeep went unpaid) leave the ground their
//! crowns held (`Cover::fell`); once a year, where the canopy of a patch left a share of the patch's ground in that
//! year that an event makes a patch of (`patches::hit`), a die-off, that share of the patch becomes a patch of its own:
//! the plants under the fallen trees, in full light. A canopy's own turnover, its worn out and crowded out, stays spread over its stand, as its size groups
//! and thinning hold it.

use super::patches::{hit, open_event, point, settle, Hit};
use super::{Cover, Parts, Sizes, GROUPS, NP, SLOTS, WALL};
use crate::rng::Purpose;
use crate::{Physics, World};

/// A gap to open: of patch `k`, the share `s` of its cell, about its sample `point` (`Patch::at`); or the patch whole
/// (`Hit`).
struct Gap {
    k: usize,
    s: f64,
    point: u32,
    hit: Hit,
}

/// The base of the canopy in patch `k`, a mean of the tall groups' crown bases by stem cross-section (as in
/// `patches::sketch`). Each crown uses its own full-leaf area over its footprint in a closed stand.
fn canopy_base(c: &Cover, (ph, mm, rho): (&Physics, &[f64; NP], f64), k: usize) -> f64 {
    let (mut weight, mut moment) = (0.0, 0.0);
    for x in c.held_in(k) {
        let sizes = c.sizes(ph, mm, x);
        let leaf = c.full_leaf(mm, x);
        for g in 0..sizes.held {
            let top = sizes.height(ph, rho, g);
            if top > ph.surface_m {
                let section = sizes.count[g] * top.powi(3);
                let depth = leaf * sizes.leaf[g] / sizes.footprint(ph, g).max(1e-300) / ph.crown_density;
                weight += section;
                moment += section * (top - depth).max(0.0);
            }
        }
    }
    if weight > 0.0 {
        moment / weight
    } else {
        ph.surface_m
    }
}

fn in_canopy(ph: &Physics, top: f64, base: f64) -> bool {
    top > ph.surface_m && top >= base * (1.0 - super::groups::SAME)
}

/// Crown ground lost to an event by each canopy group of a slot, determined before its plants die. Background
/// turnover frees room that the surviving crowns fill (`upkeep`, `thin`).
pub(super) fn fell(c: &mut Cover, at: (&Physics, &[f64; NP], f64), x: usize, (sizes, dead): (&Sizes, &[f64; GROUPS])) {
    let (ph, _, rho) = at;
    let groups = || (0..sizes.held).filter(|&g| dead[g] > 0.0 && sizes.height(ph, rho, g) > ph.surface_m);
    if groups().next().is_none() {
        return;
    }
    let base = canopy_base(c, at, c.patch[x] as usize);
    c.fell[x] += groups().filter(|&g| in_canopy(ph, sizes.height(ph, rho, g), base)).map(|g| sizes.footprint(ph, g) * dead[g]).sum::<f64>();
}

/// The gaps the year's end opens in the cover of cell `i` of `w`, and its ground, m² (`cover::ground`): of each patch
/// whose canopy's crowns that fell this year (`fell`) held a part of its ground (`patches::hit`), that
/// share of the cell; a patch whose canopy fell over all of its ground but less than `EVENT_LEAST` is a gap whole.
fn plan(w: &World, i: usize) -> Vec<Gap> {
    let c = w.life.cover(i);
    if !c.fell.iter().any(|&f| f > 0.0) {
        return Vec::new();
    }
    let ground = super::ground(w, i);
    let mut gaps = Vec::new();
    for k in (0..c.patch_count()).filter(|_| ground > 0.0) {
        let s = c.held_in(k).map(|x| c.fell[x]).sum::<f64>() / ground;
        let share = c.patches[k].share;
        match hit(s / share) {
            Some(Hit::Part) => gaps.push(Gap { k, s, point: point(w, i, k, Purpose::Gap), hit: Hit::Part }),
            Some(Hit::Whole) => gaps.push(Gap { k, s, point: 0, hit: Hit::Whole }),
            None => {}
        }
    }
    gaps
}

/// Patch `k` of cover `c`, on its cell's ground of `ground` m², opens the share `s` of its cell as a gap about its
/// sample `point` (`patches::open_event`, joining the patch most alike to bare ground where `PATCHES` are in use): of
/// every slot of the patch the gap takes the share of its plants that stood on its ground, except canopy cohorts,
/// whose deaths opened it (`fell`). Where it joined a patch in
/// use, its slots settle there (`patches::settle`).
fn open_gap(c: &mut Cover, at: (&Physics, &[f64; NP], f64), variety: usize, Gap { k, s, point, .. }: Gap) {
    let n = c.patch_count();
    let by = |c: &Cover| {
        let (ph, mm, rho) = at;
        let base = canopy_base(c, at, k);
        let mut by = [[s / c.patches[k].share; GROUPS]; SLOTS];
        for x in c.held_in(k) {
            let sizes = c.sizes(ph, mm, x);
            for (g, share) in by[x][..sizes.held].iter_mut().enumerate() {
                if in_canopy(ph, sizes.height(ph, rho, g), base) {
                    *share = 0.0;
                }
            }
        }
        by
    };
    if open_event(c, at, (k, s, point), by).is_some_and(|(into, _)| into < n) {
        settle(c, (at.0, at.1), variety);
    }
}

/// The gaps of every cell at the year's end (`patches::year`): each patch whose canopy's crowns that fell this year
/// held a part of its ground (`patches::hit`) opens it as a gap (`plan`, `open_gap`), and a gap whole is made new (age
/// 0); then every slot's fallen crowns are forgotten, the next year counting its own.
pub(super) fn year(w: &mut World) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let (mm, rho) = (p.mm(&w.chem), w.chem.subs[p.sub[WALL]].density[0]);
    let plans = crate::par::map_n(w.mesh.cells().n(), crate::par::UNCOUNTED, |i| plan(w, i));
    let (ph, variety) = (&w.cfg.phys, w.cfg.variety);
    for (cell, gaps) in w.life.cells.iter_mut().zip(plans) {
        let c = &mut cell.cover;
        c.fell = [0.0; SLOTS];
        for g in gaps {
            match g.hit {
                Hit::Part => open_gap(c, (ph, &mm, rho), variety, g),
                Hit::Whole => c.patches[g.k].age = 0.0,
            }
        }
    }
}

#[cfg(test)]
mod tests;
