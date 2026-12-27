//! The ground nodes over a cut of the cells (`recell`): how much of each old cell's ground each of its parts holds, and
//! Flow's saved state of the new cells. A cell's column stands at the mean of its samples, so each part takes the solids
//! that make its own column stand at the mean of its own. Liquid stands at one level over each pond's samples, so each
//! part takes what lies under its old cell's level over its own samples, and of what the pores hold as its solids.

use super::lay;
use crate::chem::Phase;
use crate::flow::land::{standing, NONE};
use crate::flow::scratch::Holding;
use crate::flow::{curve, dry_at, ensure, Scratch};
use crate::recell::CutCells;
use crate::space::terrain::SAMPLE_DEPTH;
use crate::store::Class;
use crate::World;

/// What the old cells held that their parts take shares of, found before the map changes.
pub(crate) struct Before {
    s: Scratch,
    /// Of each old cell, the mean height of its samples, m
    mean: Vec<f64>,
    /// Of each old cell, the level of each pond's part over that mean, m (`curve::Fill::levels`), and what stands over
    /// its pores, m³
    levels: Vec<Vec<(u32, f64)>>,
    standing: Vec<f64>,
    /// Whether each of the terrain's samples is land
    dry: Vec<bool>,
    /// Of each old cell, the temperature of its ground node with its plateau (`World::thaw`)
    thaw: Vec<(f64, Option<(usize, f64)>)>,
}

/// The weights each new cell takes its old cell's amounts by (`CutCells::share`).
pub(crate) struct Weights {
    /// The area of its land, m² (all its area where its old cell has none)
    pub land: Vec<f64>,
    pub area: Vec<f64>,
    /// The volume of its column, m³, which its solids fill
    solid: Vec<f64>,
    /// What it holds of its old cell's liquid, m³, and of what stands over the pores
    liquid: Vec<f64>,
    stands: Vec<f64>,
    /// Of a mineral of growth: the share of it its old cell keeps dissolved goes as its liquid, the rest, held on the
    /// particles, as its solids
    mineral: Vec<f64>,
}

impl Weights {
    /// The volume of each new cell's column, m³: the weights of what lies with its solids.
    pub(crate) fn solids(&self) -> &[f64] {
        &self.solid
    }

    /// The weights of substance `k` of the nodes of `class`.
    pub(crate) fn of(&self, w: &World, class: Class, k: usize) -> &[f64] {
        match class {
            Class::Ground if w.chem.is_mineral(k) => &self.mineral,
            Class::Ground if !w.holds_up(k) => &self.liquid,
            Class::Ground | Class::Bed => &self.solid,
            Class::Aside => &self.land,
            _ => &self.area,
        }
    }
}

impl Before {
    /// What the cells of `w` hold, its state built; Flow's working memory is taken out of the world.
    pub(crate) fn take(w: &mut World) -> Before {
        ensure(w);
        let thaw = (0..w.mesh.cells().n()).map(|i| w.thaw(i)).collect();
        let (samples, ponds) = (w.terrain_samples(), w.pond_levels());
        let mean = w.map.leaves().iter().map(|&l| samples.over(l, |s, k| s.h[k])).collect();
        let dry = (0..samples.h.len()).map(|k| dry_at(&samples, &ponds, k)).collect();
        let n = w.mesh.cells().n();
        let s = std::mem::take(&mut w.scratch);
        let stands: Vec<f64> = (0..n).map(|i| standing(&s, i)).collect();
        let levels = (0..n)
            .map(|i| {
                let x = s.fill(i).levels(stands[i]);
                s.curves[i].parts.iter().zip(x).map(|(p, x)| (p.pond, x)).collect()
            })
            .collect();
        Before { s, mean, levels, standing: stands, dry, thaw }
    }
}

/// The weights of the cells of `w`, already laid out as `f`'s new cells, whose old cells held what `b` says; and of each
/// new cell what its parts of the bodies hold of what stands over its pores.
fn weights(w: &World, f: &CutCells, b: &Before) -> (Weights, Vec<Holding>) {
    let (s, area) = (w.terrain_samples(), w.mesh.cells().area().to_vec());
    let mut fresh = Scratch::default();
    curve::build(w, &mut fresh);
    let mean: Vec<f64> = w.map.leaves().iter().map(|&l| s.over(l, |s, k| s.h[k])).collect();
    let solid: Vec<f64> = mean.iter().zip(&area).map(|(m, a)| (m - w.base_z) * a).collect();
    let mut land: Vec<f64> =
        w.map.leaves().iter().map(|l| l.split(SAMPLE_DEPTH).map(|x| s.index(&x)).filter(|&k| b.dry[k]).map(|k| s.area(k)).sum()).collect();
    for parts in &f.parts {
        if parts.iter().all(|&c| land[c] == 0.0) {
            parts.iter().for_each(|&c| land[c] = area[c]);
        }
    }
    // What stands on each new cell under its old cell's level of each pond, m³.
    let under: Vec<Vec<f64>> = fresh
        .curves
        .iter()
        .enumerate()
        .map(|(c, curve)| {
            let i = f.parent[c];
            let level = |pond: u32| b.levels[i].iter().find(|l| l.0 == pond);
            curve.parts.iter().map(|p| level(p.pond).map_or(0.0, |l| p.volume(b.mean[i] + l.1 - mean[c]).max(0.0))).collect()
        })
        .collect();
    let mut stands: Vec<f64> = under.iter().map(|u| u.iter().sum()).collect();
    for (i, parts) in f.parts.iter().enumerate() {
        let (all, v) = (parts.iter().map(|&c| stands[c]).sum::<f64>(), b.standing[i]);
        parts.iter().for_each(|&c| stands[c] = if all > 0.0 { v * (stands[c] / all) } else { v * (land[c] / area_of(&land, parts)) });
    }
    let (n, ns) = (f.parts.len(), w.chem.ns());
    let ground = w.store.amounts(Class::Ground);
    let wet = |k: usize| !w.holds_up(k);
    let mut liquid = vec![0.0; f.n()];
    for (i, parts) in f.parts.iter().enumerate() {
        let v: f64 = (0..ns).filter(|&k| wet(k)).map(|k| ground[k * n + i] * w.chem.molar_volume(k, Phase::Liquid)).sum();
        let (pores, column) = ((v - b.standing[i]).max(0.0), area_of(&solid, parts));
        parts.iter().for_each(|&c| liquid[c] = pores * (solid[c] / column) + stands[c]);
        if v <= 0.0 {
            parts.iter().for_each(|&c| liquid[c] = solid[c]);
        }
    }
    let held = fresh
        .curves
        .iter()
        .enumerate()
        .map(|(c, curve)| {
            let all: f64 = under[c].iter().sum();
            let m3 = (0..curve.ponds().len()).map(|q| if all > 0.0 { stands[c] * (under[c][q] / all) } else { 0.0 });
            curve::held_by(curve, m3.collect())
        })
        .collect();
    let mut mineral = vec![0.0; f.n()];
    for (i, parts) in f.parts.iter().enumerate() {
        let (d, wet, column) = (b.s.state.dissolved[i], area_of(&liquid, parts), area_of(&solid, parts));
        parts.iter().for_each(|&c| mineral[c] = d * (liquid[c] / wet) + (1.0 - d) * (solid[c] / column));
    }
    (Weights { land, area, solid, liquid, stands, mineral }, held)
}

/// The sum of `v` over the cells `parts`.
fn area_of(v: &[f64], parts: &[usize]) -> f64 {
    parts.iter().map(|&c| v[c]).sum()
}

/// The heat weights of the new cells' ground nodes, their amounts shared already: the heat each one's own matter holds at
/// its old cell's temperature and molten share, so every part comes out as warm as the whole was.
fn heat(w: &World, f: &CutCells, b: &Before) -> Vec<f64> {
    let (ns, n) = (w.chem.ns(), f.n());
    let (ground, bed) = (w.store.amounts(Class::Ground), w.store.amounts(Class::Bed));
    (0..n)
        .map(|c| {
            let (g, (t, plateau)) = (|k: usize| ground[k * n + c], b.thaw[f.parent[c]]);
            let molten: f64 = (0..ns).map(|k| g(k) * w.chem.subs[k].lf * w.molten(k, c, t, plateau)).sum();
            w.heat_cap_of(c, g, |k| bed[k * n + c]) * t + molten
        })
        .collect()
}

/// Share the store's ground cells among the new cells of `w` (already laid out as `f`'s), and give Flow its state of
/// them, its caches left to be built again; the weights their other amounts go by.
pub(crate) fn ground(w: &mut World, f: &CutCells, b: Before) -> Weights {
    let (x, held) = weights(w, f, &b);
    let ns = w.chem.ns();
    let mut store = std::mem::take(&mut w.store);
    store.recell_amounts(f, ns, |class, k| x.of(w, class, k));
    w.store = store;
    let heat = heat(w, f, &b);
    w.store.recell_heat(f, |class| match class {
        Class::Ground => &heat,
        Class::Aside => &x.land,
        _ => &x.area,
    });
    w.scratch = state(f, b, &x, held);
    x
}

/// Flow's working memory of the new cells: its saved state, each temperature and share of a cell copied, each amount
/// shared; a cell's parts of land and liquid are made again from what it holds (`parts::create`).
fn state(f: &CutCells, b: Before, x: &Weights, held: Vec<Holding>) -> Scratch {
    let mut s = Scratch { state: b.s.state, last_fall: f.copy(&b.s.last_fall, 1), ..Default::default() };
    s.transport_wind = b.s.transport_wind;
    let st = &mut s.state;
    // Each part's temperature and plateau are its old node's, whose land and liquid the next solve finds again.
    let node = f.copy(&b.thaw, 1);
    st.tg = node.iter().map(|x| x.0).collect();
    (st.pk, st.phi) = node.iter().map(|x| x.1.unwrap_or((NONE, 0.0))).unzip();
    st.dissolved = f.copy(&st.dissolved, 1);
    st.parts = vec![None; f.n()];
    let share_of = |v: &[f64], w: &[f64]| f.share(v, w);
    let pairs = |v: &[[f64; 2]], w: [&[f64]; 2]| {
        let [a, c] = [0, 1].map(|q| share_of(&v.iter().map(|p| p[q]).collect::<Vec<_>>(), w[q]));
        a.into_iter().zip(c).map(|(a, c)| [a, c]).collect::<Vec<_>>()
    };
    st.fix = pairs(&st.fix, [&x.solid, &x.solid]);
    st.layers = pairs(&st.layers, [&x.liquid, &x.liquid]);
    st.sheet = share_of(&st.sheet, &x.stands);
    let vol = share_of(&st.bed.iter().map(|b| b.vol).collect::<Vec<_>>(), &x.solid);
    st.bed = f.copy(&st.bed, 1);
    st.bed.iter_mut().zip(vol).for_each(|(b, v)| b.vol = v);
    st.held = held;
    s
}

/// Find each new cell's offset from its samples (`Relief::offset`), so the samples built next hold each new cell's
/// samples to its own ground (none where no build made any).
pub(crate) fn offsets(w: &mut World) {
    if !w.relief.offset.is_empty() {
        w.relief.offset = lay::offsets(w, 0..w.mesh.cells().n());
    }
}
