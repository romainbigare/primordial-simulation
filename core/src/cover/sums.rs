//! The cover of the world, summed over its cells.

use super::{Cover, Parts, NG, NO_ROOT, NP};
use crate::mols::Mols;

/// The cover of one starting kind (`Cover::root`), summed over the world for the shell: its slots, its cover (kg), its
/// built cover (kg), its capture area (m²), and its genes summed by built cover.
#[derive(Clone, Debug, Default)]
pub struct Sum {
    pub slots: f64,
    pub kg: f64,
    pub built: f64,
    pub leaf: f64,
    pub genes: [f64; NG],
}

/// The cover of the world by starting kind (index: the root), in the order of the cells and their slots.
pub fn sums(w: &crate::World) -> Vec<Sum> {
    let Some(p) = Parts::of(&w.chem) else { return Vec::new() };
    let mm = p.mm(&w.chem);
    let mut out: Vec<Sum> = Vec::new();
    for c in w.life.cells.iter().map(|x| &x.cover) {
        for x in c.held() {
            let r = c.root[x] as usize;
            if r >= out.len() {
                out.resize(r + 1, Sum::default());
            }
            let (s, built) = (&mut out[r], c.built(&mm, x));
            (s.slots, s.kg, s.built, s.leaf) = (s.slots + 1.0, s.kg + c.kg(&mm, x), s.built + built, s.leaf + c.leaf(&w.cfg.phys, &mm, x));
            s.genes.iter_mut().zip(c.genes[x]).for_each(|(a, g)| *a += built * g as f64);
        }
    }
    out
}

/// Each slot of cover in the world, in the order of the cells: its starting kind and its genes.
pub fn slots(w: &crate::World) -> impl Iterator<Item = (u32, &[f32; NG])> {
    w.life.cells.iter().flat_map(|c| c.cover.root.iter().zip(&c.cover.genes)).filter(|x| *x.0 != NO_ROOT).map(|(&r, g)| (r, g))
}

/// The cover of the whole world with its seeds lying, by substance, mol.
pub fn totals(w: &crate::World) -> Mols {
    let mut a = Mols::zero(w.chem.ns());
    let Some(p) = Parts::of(&w.chem) else { return a };
    for c in w.life.cells.iter().map(|x| &x.cover) {
        c.all_mol().for_each(|m| (0..NP).for_each(|q| a[p.sub[q]] += m[q]));
    }
    a
}

/// The seeds lying on the ground of each cell, kg per m² (`Lying::kg`).
pub fn lying(w: &crate::World) -> Vec<f64> {
    let Some(p) = Parts::of(&w.chem) else { return vec![0.0; w.mesh.cells().n()] };
    let (mm, area) = (p.mm(&w.chem), w.mesh.cells().area());
    w.life.cells.iter().enumerate().map(|(i, c)| c.cover.lying.kg(&mm) / area[i]).collect()
}

/// What the cover of each ground cell holds per m², summed over its slots by `of` (`Cover::kg`, its stems, `Cover::leaf`).
pub fn per_m2(w: &crate::World, of: impl Fn(&Cover, &[f64; NP], usize) -> f64) -> Vec<f64> {
    let mut out = vec![0.0; w.mesh.cells().n()];
    let Some(p) = Parts::of(&w.chem) else { return out };
    let (mm, area) = (p.mm(&w.chem), w.mesh.cells().area());
    for (i, c) in w.life.cells.iter().enumerate() {
        out[i] = (0..c.cover.slots(w.cfg.variety)).map(|x| of(&c.cover, &mm, x)).sum::<f64>() / area[i];
    }
    out
}

/// The ground the cover of cell `i` may stand on, m²: all of the cell where the month's start found its levels
/// (`contract::levels`), its land and its ground under the standing liquid; else its land (`contract::land`). Each slot
/// stands on the share of it above its line (`footing`); its leaves layer over that, its plants find their room on it,
/// its seeds lodge on it.
pub fn ground(w: &crate::World, i: usize) -> f64 {
    if crate::contract::levels(w, i).is_empty() {
        crate::contract::land(w, i)
    } else {
        w.mesh.cells().area()[i]
    }
}

impl crate::World {
    /// The second film over ground cell `i` beside the air's, through which its ground's liquid `k` evaporates by the
    /// ground's own law (1.5): its cover's pores (`Cover::film`, mol K/(Pa s) per m²) and the share of the ground's
    /// liquid behind them (`Cover::reach`). None where nothing stands open.
    pub fn second_film(&self, i: usize) -> Option<(usize, f64, f64)> {
        let c = self.life.cover(i);
        (c.film > 0.0).then(|| Parts::of(&self.chem).map(|p| (p.liquid, c.film as f64, c.reach as f64))).flatten()
    }
}
