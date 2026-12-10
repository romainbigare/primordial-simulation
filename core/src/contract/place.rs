//! Where a taker stands and what it stands on: the ground's temperature, the liquid, the height and the soft solid of a
//! cell (`place`, `Place`), found at the month's start (`surroundings`), and the land of each cell (`land`, `lands`).

use crate::cover::Parts;
use crate::World;

/// Where a taker stands: the ground's temperature, K, the depth of the liquid standing on it, m, its surface's height,
/// m, and the depth of the soft solid lying on its land, m (at the solid's density), as the month's start left them
/// (`surroundings`).
#[derive(Clone, Copy, Debug)]
pub struct Place {
    pub t: f64,
    pub liquid: f64,
    pub z: f64,
    pub snow: f64,
}

/// The place of cell `i` (`Place`).
pub fn place(w: &World, i: usize) -> Place {
    let [t, liquid, z, snow] = w.life.env.get(i).copied().unwrap_or([0.0; 4]);
    Place { t, liquid, z, snow }
}

/// The ground's temperature, the depth of the liquid standing on it, its surface's height and the depth of the soft
/// solid lying on it (a cell of parts' land, `flow::parts`) of cell `i`, as Flow's last step left them (once Flow's
/// working memory is built, `flow::ensure`).
pub fn env_of(w: &World, i: usize) -> [f64; 4] {
    let (d, z) = w.scratch.standing_land(i);
    [w.t_ground_last(i), d, z, w.scratch.soft_land(i)]
}

/// At a month's start (and when the places were never found): Flow's state rebuilt in full, so a resumed run reads what
/// an unbroken one does, and the place of each cell from it (`place`).
pub fn surroundings(w: &mut World) {
    let n = w.mesh.cells().n();
    if w.time.is_multiple_of(w.cfg.calendar().month) || w.life.env.len() != n || w.life.land.len() != n {
        crate::flow::state(w, true);
        w.life.env = (0..n).map(|i| env_of(w, i)).collect();
        (w.life.land, w.life.levels) = grounds_now(w);
    }
}

/// At the start of life's month, after Flow's: where the soil's liquid saturates the land of each cell and how full its
/// pores are (`inside::wet_land`), by Flow's state as its month left it, its land's share of its area found by that
/// state too (`flow::land_shares`), so the cover, the flames, Change's decomposers and the shells read one moment.
/// None where a cell holds no land or life has no key liquid.
pub fn wet_grounds(w: &mut World) {
    crate::inside::sort_samples(w);
    let (all, area): (Vec<usize>, _) = ((0..w.mesh.cells().n()).collect(), w.mesh.cells().area());
    let shares = crate::flow::land_shares(w, &all).unwrap_or_else(|| all.iter().map(|&i| land(w, i) / area[i]).collect());
    let p = Parts::of(&w.chem);
    w.life.wet = crate::par::map_n(all.len(), crate::par::UNCOUNTED, |i| {
        p.as_ref().filter(|_| shares[i] > 0.0).map(|p| crate::inside::wet_land(w, p, i, shares[i]))
    });
}

/// The land of every cell, m², and the levels of its parts (`flow::shores`), by which its ground under the liquid is
/// found by height (`flow::Shore`); before Flow first built its state, the land as `lands_now` gives it and no levels.
fn grounds_now(w: &World) -> (Vec<f64>, Vec<Vec<f64>>) {
    let (all, area): (Vec<usize>, _) = ((0..w.mesh.cells().n()).collect(), w.mesh.cells().area());
    let Some(shores) = crate::flow::shores(w, &all) else { return (lands_now(w), Vec::new()) };
    let land = all.iter().map(|&i| area[i] * shores[i].0).collect();
    (land, shores.into_iter().map(|s| s.1).collect())
}

/// The levels of the parts of cell `i` over its mean surface, m, as the month's start found them (`surroundings`,
/// `flow::shores`); none where they were not found.
pub fn levels(w: &World, i: usize) -> &[f64] {
    w.life.levels.get(i).map_or(&[], |l| &l[..])
}

/// The land of every cell, m²: its area times the share of it out of the liquid that stands over its pores
/// (`flow::land_shares`), by Flow's state now; before Flow first built its state, all of a cell whose mean ground
/// stands above the level and none of the others.
fn lands_now(w: &World) -> Vec<f64> {
    let (all, area): (Vec<usize>, _) = ((0..w.mesh.cells().n()).collect(), w.mesh.cells().area());
    let share = crate::flow::land_shares(w, &all).unwrap_or_else(|| all.iter().map(|&i| w.is_land(i) as u8 as f64).collect());
    all.iter().map(|&i| area[i] * share[i]).collect()
}

/// The land of cell `i`, m², as the month's start found it (`surroundings`, `lands_now`): what the land offers life.
/// The cover lives on it.
pub fn land(w: &World, i: usize) -> f64 {
    w.life.land.get(i).copied().unwrap_or(0.0)
}

/// The land of every cell, m² (`land`): as the month's start found it, or where the places are not found yet (a world
/// just loaded), by Flow's state now.
pub fn lands(w: &World) -> Vec<f64> {
    if w.life.land.len() == w.mesh.cells().n() {
        w.life.land.clone()
    } else {
        lands_now(w)
    }
}
