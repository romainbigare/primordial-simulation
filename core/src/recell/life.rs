//! The life of the cells over a cut: where their new cells lie on each old cell's cover (`cover::recell::OnParts`), and
//! their cover, takers, records, holdings and the light not yet used.

use super::CutCells;
use crate::cover::recell::OnParts;
use crate::cover::{Cover, PATCHES};
use crate::fauna::Fauna;
use crate::flow::build::recell::Weights;
use crate::life::{Cell, CoverLight, Life};
use crate::World;

/// Which patch of its old cell's cover each of the terrain's samples lies in, the sample each patch was made at, and
/// the lowest ground of each old cell, m: found before the map changes.
pub(super) struct Ground {
    of: Vec<u8>,
    made: Vec<[usize; PATCHES]>,
    low: Vec<f64>,
}

impl Ground {
    pub(super) fn of(w: &World) -> Ground {
        let s = w.terrain_samples();
        let mut of = vec![0; s.h.len()];
        let mut made = vec![[usize::MAX; PATCHES]; w.map.leaves().len()];
        for (i, l) in w.map.leaves().iter().enumerate() {
            let cover = w.life.cover(i);
            if cover.patch_count() < 2 {
                continue;
            }
            let ks: Vec<usize> = l.split(s.depth()).map(|f| s.index(&f)).collect();
            ks.iter().zip(&crate::inside::patch_ground(w, i).of).for_each(|(&k, &p)| of[k] = p);
            for (k, p) in cover.patches.iter().enumerate().take(cover.patch_count()) {
                made[i][k] = ks.get(p.at as usize).copied().unwrap_or(usize::MAX);
            }
        }
        Ground { of, made, low: lows(w) }
    }
}

/// The lowest sample of each cell, m.
fn lows(w: &World) -> Vec<f64> {
    let s = w.terrain_samples();
    w.map.leaves().iter().map(|l| l.split(s.depth()).map(|f| s.h[s.index(&f)]).fold(f64::INFINITY, f64::min)).collect()
}

/// Where the new cells of `w` lie on their old cells' covers (`OnParts`), the land of each `land`, m².
fn on_parts(w: &World, f: &CutCells, land: &[f64], on: &Ground) -> OnParts {
    let s = w.terrain_samples();
    let ponds = w.pond_levels();
    let mut patch: [Vec<f64>; PATCHES] = std::array::from_fn(|_| vec![0.0; f.n()]);
    let mut at = vec![[0u32; PATCHES]; f.n()];
    for (q, l) in w.map.leaves().iter().enumerate() {
        let ks: Vec<usize> = l.split(s.depth()).map(|x| s.index(&x)).collect();
        for &k in ks.iter().filter(|&&k| crate::flow::dry_at(&s, &ponds, k)) {
            patch[on.of[k] as usize][q] += s.area(k);
        }
        for p in 0..PATCHES {
            let made = on.made[f.parent[q]][p];
            let here = ks.iter().position(|&k| k == made).or_else(|| ks.iter().position(|&k| on.of[k] as usize == p));
            at[q][p] = here.unwrap_or(0) as u32;
        }
    }
    OnParts { land: land.to_vec(), patch, at, low: [on.low.clone(), lows(w)] }
}

/// Give each new cell of `w` its life: its cover, its takers, the records that stand and the holdings that lie on it
/// and its share of the light not yet used.
pub(super) fn share(w: &mut World, f: &CutCells, x: &Weights, on: &Ground) {
    let parts = on_parts(w, f, &x.land, on);
    let old = std::mem::replace(&mut w.life, Life::new(&w.mesh));
    let matter = crate::life::Parts::of(&w.chem);
    let cover_cap = |c: &Cover| matter.as_ref().map_or(0.0, |p| c.cap(&w.chem, p));
    let covers = crate::cover::recell::recell(&old.cells.iter().map(|c| &c.cover).collect::<Vec<_>>(), f, &parts, cover_cap);
    let takers = old.cells.iter().map(|c| &c.fauna).collect::<Vec<_>>();
    let slot_cap = |a: &Fauna, slot| matter.as_ref().map_or(0.0, |p| a.cap(&w.chem, &crate::fauna::sub(p), slot));
    let takers = crate::fauna::recell::recell(&takers, f, &x.land, (w.seed, w.month()), slot_cap);
    w.life.cells = covers.into_iter().zip(takers).map(|(cover, fauna)| Cell { cover, fauna, ..Default::default() }).collect();
    // Each record and holding goes to the new cell under its place (the cells are only cut, so those of a cell keep
    // their order).
    w.life.numbered = old.numbered;
    for g in old.cells.iter().flat_map(|c| &c.situated) {
        let i = w.cell_under(g.at);
        w.life.cells[i].situated.push(g.clone());
    }
    for h in old.cells.iter().flat_map(|c| &c.holdings) {
        let i = w.cell_under(h.at);
        w.life.cells[i].holdings.push(h.clone());
    }
    let light = |of: fn(&CoverLight) -> f64| f.share(&old.cover_light.iter().map(of).collect::<Vec<_>>(), &x.land);
    let (absorbed, ground, aside) = (light(|l| l.absorbed), light(|l| l.ground), light(|l| l.aside));
    w.life.cover_light = (0..absorbed.len()).map(|c| CoverLight { absorbed: absorbed[c], ground: ground[c], aside: aside[c] }).collect();
}
