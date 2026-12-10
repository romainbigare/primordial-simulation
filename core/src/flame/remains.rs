//! What the remains lying on a cell hold, and when they last burnt.

use crate::cover::Parts;
use crate::World;
use super::*;

/// The cured leaves standing on cell `i` (`Cover::cured`), kg a m² of its land (none where it holds no land).
pub fn cured(w: &World, i: usize) -> f64 {
    per_land(w, i, &w.life.cover(i).cured)
}

/// The dead walls flames left standing on cell `i` (`Patch::snag`, of all its patches), kg a m² of its land (none where
/// it holds no land).
pub fn snag(w: &World, i: usize) -> f64 {
    let mut all = [0.0; crate::cover::NP];
    w.life.cover(i).patches.iter().for_each(|p| all.iter_mut().zip(&p.snag).for_each(|(a, m)| *a += m));
    per_land(w, i, &all)
}

/// Of each patch of cell `i`'s cover, the dead walls flames left standing on it (`Patch::snag`), kg a m² of its own
/// land, and the height they stood to, m (0 and 0 for a patch not in use, or where the cell holds no land).
pub fn snag_of_patches(w: &World, i: usize) -> [(f64, f64); crate::cover::PATCHES] {
    let c = w.life.cover(i);
    std::array::from_fn(|k| {
        let p = &c.patches[k];
        if p.share <= 0.0 {
            return (0.0, 0.0);
        }
        (per_land(w, i, &p.snag) / p.share, p.snag_h as f64)
    })
}

/// The mass of the amounts `mol` of the cover's parts on cell `i`, kg a m² of its land (none where it holds no land).
pub(super) fn per_land(w: &World, i: usize, mol: &[f64; crate::cover::NP]) -> f64 {
    let (land, p) = (crate::contract::land(w, i), Parts::of(&w.chem));
    p.filter(|_| land > 0.0).map_or(0.0, |p| mol.iter().zip(p.mm(&w.chem)).map(|(m, kg)| m * kg).sum::<f64>() / land)
}

/// The share of cell `i`'s land flames burnt in the last year's months (a share burnt twice counts twice).
pub fn burnt_year(w: &World, i: usize) -> f64 {
    let m = w.cfg.months_per_year as usize;
    w.counts.burnt_months.get(i * m..(i + 1) * m).map_or(0.0, |v| v.iter().map(|&f| f as f64).sum())
}

/// The whole months since cell `i` last burnt, at most `AGE_MOST` (a cell that never burnt counts as that old).
pub fn since(w: &World, i: usize) -> f64 {
    w.counts.burnt_age.get(i).copied().unwrap_or(AGE_MOST) as f64
}

/// Of cell `i`'s last burn: the share of its land it burnt, and the share of the soft tissue standing there it burnt
/// or killed (both 0 where it never burnt).
pub fn last_burn(w: &World, i: usize) -> [f64; 2] {
    w.counts.burnt_last.get(i).copied().unwrap_or_default().map(f64::from)
}
