//! The state of the ground nodes: heat capacity, temperature on the melting plateaus, and the row each node writes.

use super::*;
use crate::flow::{
    parts,
    scratch::{Latent, Scratch},
};
use crate::{
    bits::Bits,
    chem::Phase,
    ground::{melting, skin_of, Melting},
    mols::Mols,
    store::Class,
    World,
};

/// Heat capacity, temperature, surface, head and reflectance of every ground node: each takes its heat capacities from
/// the amounts now (`capacities`; other laws move matter between liquid steps, and a stale capacity would read a node
/// far too hot or cold) and its temperature by its energy alone (`steady`); a node off its plateaus whose temperature
/// left the span between them, or that is on one, is found anew, and one whose surface moved (`moved`) gets a new
/// surface (`parts::solve_nodes`, with `moving` as it says), in parallel with `threads`. A full build finds every node
/// anew, with the share of the minerals the exchange sites leave dissolved (`dissolved`), the bodies of standing liquid
/// (`basin::find`) and the gases that dissolve in the month (`air::henry`).
pub(in crate::flow) fn ground_state(w: &World, s: &mut Scratch, (full, moving): (bool, bool)) {
    let n = w.mesh.cells().n();
    if full {
        s.state.dissolved = crate::par::map_n(n, crate::par::UNCOUNTED, |i| dissolved(w, s, i));
        parts::find_dissolved(w, s, 0..n);
    }
    let caps = capacities(w, s, 0..n);
    let mut anew = Vec::new();
    for (i, &cap) in caps.iter().enumerate() {
        let thaw = !steady(w, s, i, cap) || full;
        if thaw || moved(w, s, i) {
            anew.push((i as u32, thaw));
        }
    }
    parts::solve_nodes(w, s, &anew, (full, moving));
    if full {
        crate::flow::basin::find(w, s);
        s.henry = crate::flow::air::henry(w, s, crate::flow::range(&s.state.tg).0);
    }
}

/// The state of the ground nodes `cells` alone brought up to date, as `ground_state` does it; with `all`, each of them,
/// as a node whose pores changed (`flow::new_pores`), with the share its exchange sites leave dissolved (`dissolved`),
/// and the bodies found again over them.
pub(in crate::flow) fn cells_state(w: &World, s: &mut Scratch, cells: &[u32], all: bool) {
    if all {
        cells.iter().for_each(|&i| s.state.dissolved[i as usize] = dissolved(w, s, i as usize));
        parts::find_dissolved(w, s, cells.iter().map(|&i| i as usize));
    }
    let caps = capacities(w, s, cells.iter().map(|&i| i as usize));
    let mut anew = Vec::new();
    for (&i, &cap) in cells.iter().zip(&caps) {
        let thaw = !steady(w, s, i as usize, cap);
        if all || thaw || moved(w, s, i as usize) {
            anew.push((i, thaw));
        }
    }
    parts::solve_nodes(w, s, &anew, (false, true));
    if all {
        crate::flow::basin::find(w, s);
    }
}

/// A ground node's surface is found again once its solid surface and its head have moved since it was last found
/// (`Scratch::shift`) by this share of the depth that hides half of what lies under a soft solid (`hide`) and the liquid
/// standing on it: then its reflectance may have moved by about this share.
pub(super) const SURFACE_SHARE: f64 = 1e-2;

/// Has the surface of ground node `i` moved enough to be found again (`SURFACE_SHARE`)?
pub(super) fn moved(w: &World, s: &Scratch, i: usize) -> bool {
    s.shift[i] >= SURFACE_SHARE * (w.cfg.phys.hide[0] + (s.head[i] - s.pd[i] - s.z[i]).max(0.0))
}

/// The heat capacity of the skin of the bed of each ground node of `cells` and its own, J/K (`ground::skin_cap`, and
/// that with its loose amounts, `ground::ground_cap`), summed substance by substance over the nodes.
pub(super) fn capacities(w: &World, s: &Scratch, cells: impl Iterator<Item = usize> + Clone) -> Vec<[f64; 2]> {
    let (n, area) = (w.mesh.cells().n(), w.mesh.cells().area());
    // Per node the heat capacity of its bonded amounts, J/K, and their volume, m³.
    let mut bed = vec![[0.0; 2]; cells.clone().count()];
    for &k in &s.state.bedk {
        let (cp, v, b) = (w.chem.subs[k].cp, w.chem.molar_volume(k, Phase::Solid), &w.store.amounts(Class::Bed)[k * n..(k + 1) * n]);
        cells.clone().zip(&mut bed).for_each(|(i, x)| (x[0], x[1]) = (x[0] + b[i] * cp, x[1] + b[i] * v));
    }
    let mut loose = vec![0.0; bed.len()];
    for &k in &s.state.loose {
        let (cp, a) = (s.sp[k].cp, &w.store.amounts(Class::Ground)[k * n..(k + 1) * n]);
        cells.clone().zip(&mut loose).for_each(|(i, c)| *c += a[i] * cp);
    }
    cells
        .zip(bed.iter().zip(loose))
        .map(|(i, (x, c))| {
            let skin = skin_of(&w.cfg, area[i], x[0], x[1]);
            [skin, skin + c]
        })
        .collect()
}

/// Ground node `i` takes its heat capacities `[skin, own]` (`capacities`) and its temperature by its energy and the
/// fusion enthalpy it holds (`Scratch::note` keeps it as matter moves). Does it stay off its plateaus, its temperature
/// in the span between the melting points of the last solve (`Latent::span`)?
pub(super) fn steady(w: &World, s: &mut Scratch, i: usize, [skin, cap]: [f64; 2]) -> bool {
    let (e, held, span) = (w.store.heat(Class::Ground)[i], s.latent[i].held, s.latent[i].span);
    let t = (e - held) / cap.max(1.0);
    (s.skin[i], s.cap[i], s.state.tg[i]) = (skin, cap, t);
    s.state.pk[i] == NONE && t >= span[0] && t < span[1]
}

/// Ground node `i` takes its row of `node_state` (`STATE_ROW`).
pub(in crate::flow) fn take_row(s: &mut Scratch, i: usize, r: &[f64]) {
    (s.state.tg[i], s.state.pk[i], s.state.phi[i]) = (r[0], r[1] as usize, r[2]);
    s.latent[i] = Latent { held: r[3], span: [r[4], r[5]], lat: [r[6], r[7]], molten: Bits::import(r[8], &r[STATE_ROW..]) };
    if r[9] != 0.0 {
        (s.z[i], s.head[i], s.cover[i], s.alb[i], s.pd[i]) = (r[10], r[11], [r[12], r[13], r[14]], r[15], r[16]);
        s.shift[i] = 0.0;
    }
}

/// The numbers of a node's row in `node_state`: its temperature, K; its plateau's substance (`NONE` as is) and molten
/// share, and its `Latent` (the bits of what is molten as an f64's bits); whether it has a new surface, then its solid
/// surface and head, m, its soft cover (`Scratch::cover`), its reflectance and its pore space as a depth, m. A
/// chemistry of more than 64 substances adds the rest of the bits of what is molten (`row_len`).
pub(in crate::flow) const STATE_ROW: usize = 17;

/// The length of a node's row of a world: `STATE_ROW` and the words of the molten bits beyond the first.
pub(in crate::flow) fn row_len(w: &World) -> usize {
    STATE_ROW + Bits::extra_words(w.chem.ns())
}

/// The row of ground node `i` of heat capacity `cap`, J/K (`STATE_ROW`): with `thaw`, where it stands on its plateaus
/// found anew (`thaw_at`), else as it is; with a new surface where its phases changed, its surface moved (`moved`), or
/// with `full` (`surface_of`).
pub(in crate::flow) fn node_state(w: &World, s: &Scratch, i: usize, (cap, thaw, full): (f64, bool, bool), row: &mut [f64]) {
    let n = w.mesh.cells().n();
    let amt = |k: usize| w.store.amounts(Class::Ground)[k * n + i];
    let melt = melts(w, s, amt);
    let (t, pk, phi, l) = if thaw {
        let c = cap.max(1.0);
        let th = thaw_at(s, c, w.store.heat(Class::Ground)[i], amt, &melt);
        let (pk, phi) = th.on.unwrap_or((NONE, s.state.phi[i]));
        // The span off the plateaus, as temperatures: `melting` gives the energies at the points below and above.
        let span = [
            if th.lo > f64::MIN { (th.lo - th.held) / c } else { f64::NEG_INFINITY },
            if th.hi < f64::MAX { (th.hi - th.held) / c } else { f64::INFINITY },
        ];
        (th.t, pk, phi, Latent { held: th.held, span, lat: th.lat, molten: th.bits })
    } else {
        (s.state.tg[i], NONE, s.state.phi[i], s.latent[i].clone())
    };
    row[..10].copy_from_slice(&[t, pk as f64, phi, l.held, l.span[0], l.span[1], l.lat[0], l.lat[1], 0.0, 0.0]);
    row[8] = l.molten.export(&mut row[STATE_ROW..]);
    if full || s.state.pk[i] != NONE || pk != NONE || l.molten != s.latent[i].molten || moved(w, s, i) {
        let molten = |k: usize| if k == pk { phi } else { l.molten.has(k) as u8 as f64 };
        row[9] = 1.0;
        row[10..STATE_ROW].copy_from_slice(&surface_of(w, s, i, t, molten, &melt));
    }
}

/// The melting point of each substance that varies in a ground node of amounts `amt(k)`, mol, lowered by what is
/// dissolved (`Chemistry::melt_in`, laws.md 2.4), K, by substance.
pub(in crate::flow) fn melts(w: &World, s: &Scratch, amt: impl Fn(usize) -> f64) -> Mols {
    let (mut melt, solvents) = (Mols::zero(w.chem.ns()), w.chem.solvents());
    for &k in &s.state.vary {
        // Only a substance others dissolve in melts below its own point (`Chemistry::lowers_melt`).
        melt[k] = if solvents.has(k) { w.chem.melt_in(k, &amt) } else { s.sp[k].melt };
    }
    melt
}

/// Where a ground node of heat capacity `c`, J/K, energy `e`, J, and amounts `amt(k)`, mol, stands on the melting
/// plateaus of the substances that vary (`ground::melting`), each at its point `melt[k]`, K (`melts`).
pub(in crate::flow) fn thaw_at(s: &Scratch, c: f64, e: f64, amt: impl Fn(usize) -> f64, melt: &[f64]) -> Melting {
    // The substances by their melting points here.
    let mut ord = s.state.vary.clone();
    ord.sort_by(|&a, &b| melt[a].total_cmp(&melt[b]));
    melting(c, e, s.sp.len(), ord.iter().map(|&k| (melt[k], k, amt(k) * s.sp[k].lf)))
}
