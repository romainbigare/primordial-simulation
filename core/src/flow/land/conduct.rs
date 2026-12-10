//! Heat conducted sideways between ground nodes, and the layers of a node.

use super::*;
use crate::flow::{on_land, scratch::Scratch};
use crate::{
    ground::heat_above_floor,
    solve::sweep::{sweep, Net},
    store::{apply, Class, LinkFlux},
    World,
};

/// Heat conducts sideways through the ground's active layer over `dt` seconds: an explicit sweep on the cells' links
/// (`sweep::sweep`; rock passes a 2 km cell's heat to its neighbours in about 70,000 years, so a year is far below the
/// limit there, laws.md 1.7), booked as heat-only link
/// fluxes. A link passes the harmonic mean of its nodes'
/// conductivity × thickness (two half cells in series, Patankar 1980, 4.2) times width over length. A node on a plateau
/// takes its share as if it warmed; the next `ground_state` sets its temperature from its energy.
pub(in crate::flow) fn conduct(w: &mut World, s: &mut Scratch, dt: f64) {
    let (n, cells) = (w.mesh.cells().n(), w.mesh.cells());
    // Conductivity × thickness of each node's active layer, W/K: its bed's skin and its loose ground side by side; none
    // below 0 m (`on_land`), so heat crosses only links between two land cells.
    let on: Vec<bool> = (0..n).map(|i| on_land(s, i)).collect();
    let mut kt: Vec<f64> = s.state.bed.iter().zip(&on).map(|(b, &on)| if on { b.cond * w.cfg.skin_m } else { 0.0 }).collect();
    for &k in &s.state.loose {
        let p = s.sp[k];
        for (i, x) in kt.iter_mut().enumerate() {
            let a = w.store.amounts(Class::Ground)[k * n + i];
            if a > 0.0 && on[i] {
                *x += a * p.volume(s.state.tg[i], molten(s, k, i), s.state.dissolved[i]) * p.cond / cells.area()[i];
            }
        }
    }
    let (mut a, mut b, mut g) = (Vec::new(), Vec::new(), Vec::new());
    for (l, (&i, &j)) in cells.a().iter().zip(cells.b()).enumerate() {
        let (ki, kj) = (kt[i as usize], kt[j as usize]);
        let gl = 2.0 * ki * kj / (ki + kj).max(f64::MIN_POSITIVE) * cells.width()[l] / cells.dist()[l];
        if gl > 0.0 {
            a.push(i);
            b.push(j);
            g.push(gl);
        }
    }
    let (cap, held) = (s.cap.iter().map(|&c| c.max(1.0)).collect::<Vec<f64>>(), w.store.heat(Class::Ground));
    let free: Vec<f64> = (0..n).map(|i| heat_above_floor(held[i], cap[i])).collect();
    let heat = sweep(&Net { a: &a, b: &b, g: &g, cap: &cap }, &s.state.tg, dt, &free);
    apply(w, &[LinkFlux { class: [Class::Ground; 2], a: &a, b: &b, ks: &[], mol: &[], heat: &heat }], &[]);
}

/// Solid surface, head, soft cover and reflectance of node `i` at temperature `t` with the share `molten(k)` of each
/// substance molten and its melting points `melt` (`melts`), from its layers (`layers`): its solid surface and head, m, its soft cover (`Scratch::cover`), its
/// reflectance and its pore space as a depth, m. The pores of the loose ground hold the first liquid. A soft cover holds
/// none: its pores close as it settles, as snow becomes ice (Cuffey and Paterson 2010), so the liquid on it stands and
/// runs off.
pub(super) fn surface_of(w: &World, s: &Scratch, i: usize, t: f64, molten: impl Fn(usize) -> f64, melt: &[f64]) -> [f64; 7] {
    let (n, area) = (w.mesh.cells().n(), w.mesh.cells().area()[i]);
    let amt = |k: usize| w.store.amounts(Class::Ground)[k * n + i];
    let (l, z, [rc, tc]) = layers(w, s, (i, 1.0, 1.0), (t, s.state.dissolved[i]), amt, molten, |k| melt[k]);
    [z, z + l[2] / area, rc, tc, l[0] / area, reflectance(w, s, i, &l), w.pores(i).porosity * l[4] / area]
}

/// The layers of the share `part` of the area of ground node `i` holding the share `ground` of its bed and its fixed
/// solids (1 and 1: the node; a part of a mixed cell, `parts`) at temperature `t` with amounts `amt(k)`, of which the share `molten(k)`
/// is molten (of it liquid its share by `Sp::liquid`): the volume and volume × reflectance of each of [soft solid,
/// liquid, loose solid] top down, m³; its solid surface, m; and of its soft cover the heat resistance, m² K/W, and the melting point, K: its solids' melting points
/// `melt(k)` (lowered by what is dissolved, `Chemistry::melt_in`), a mean by volume; infinite with no cover.
pub(in crate::flow) fn layers(
    w: &World,
    s: &Scratch,
    (i, part, ground): (usize, f64, f64),
    (t, free): (f64, f64),
    amt: impl Fn(usize) -> f64,
    molten: impl Fn(usize) -> f64,
    melt: impl Fn(usize) -> f64,
) -> ([f64; 6], f64, [f64; 2]) {
    let (area, fix) = (w.mesh.cells().area()[i] * part, s.state.fix[i].map(|v| v * ground));
    let mut l = [0.0, 0.0, 0.0, 0.0, fix[0], fix[1]];
    let (mut z, mut cover) = (w.base_z + (s.state.bed[i].vol * ground + fix[0]) / area, [0.0; 2]);
    for &k in &s.state.vary {
        let p = &s.sp[k];
        let Some([soft, liquid, loose]) = p.volumes(t, amt(k), molten(k), free) else { continue };
        let (o, vs) = if p.soft_at(t) { (0, soft) } else { (4, loose) };
        (l[o], l[o + 1]) = (l[o] + vs, l[o + 1] + vs * p.refl[0]);
        (l[2], l[3]) = (l[2] + liquid, l[3] + liquid * p.refl[1]);
        z += vs / area;
        if o == 0 {
            (cover[0], cover[1]) = (cover[0] + vs / area / p.cond, cover[1] + vs * melt(k));
        }
    }
    cover[1] = if l[0] > 0.0 { cover[1] / l[0] } else { f64::INFINITY };
    (l, z, cover)
}

/// Reflectance of ground node `i` with `layers` `l`, over its own ground: the share of it under the level of what stands
/// over its pores (`curve::Curve::wet`) a column of its layers with that liquid over the share, the rest one whose liquid
/// is what its pores hold (`column`), by area.
pub(in crate::flow) fn reflectance(w: &World, s: &Scratch, i: usize, l: &[f64; 6]) -> f64 {
    let pores = w.pores(i).porosity * l[4];
    let (pore, stands) = (l[2].min(pores), (l[2] - pores).max(0.0));
    let wet = crate::flow::curve::with_fill(w, s, i, |f| f.wet(stands));
    if wet == 0.0 || wet == 1.0 {
        return column(w, s, (i, 1.0), l);
    }
    // The liquid of each part, m³ over the cell's area, with its reflectance by volume.
    let with = |liquid: f64| {
        let mut x = *l;
        (x[2], x[3]) = (liquid, l[3] / l[2] * liquid);
        column(w, s, (i, 1.0), &x)
    };
    (1.0 - wet) * with(pore) + wet * with(pore + stands / wet)
}

/// Reflectance of one column of the share `part` of the area of ground node `i` with `layers` `l`: soft solid, liquid
/// and loose solid, top down, each cover depth / (depth + `hide`) of what lies below, and its bed the rest.
pub(in crate::flow) fn column(w: &World, s: &Scratch, (i, part): (usize, f64), l: &[f64; 6]) -> f64 {
    let area = w.mesh.cells().area()[i] * part;
    let (mut a, mut seen) = (0.0, 1.0);
    for c in 0..3 {
        if l[2 * c] > 0.0 {
            let d = l[2 * c] / area;
            let cover = d / (d + w.cfg.phys.hide[c]);
            a += seen * cover * l[2 * c + 1] / l[2 * c];
            seen *= 1.0 - cover;
        }
    }
    a + seen * s.state.bed[i].refl
}
