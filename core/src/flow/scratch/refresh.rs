//! The recheck of what is present, and the tables Flow builds from the chemistry.

use super::{state::Bed, Latent, Scratch, Sp};
use crate::flow::{air, range};
use crate::{bits::Bits, chem::Chemistry, store::Class, World, AIR};

/// What may melt or evaporate until the next refresh is judged at the warmest ground node plus this, K.
const T_MARGIN: f64 = 20.0;
/// A loose substance whose saturation pressure there is over this can evaporate, Pa.
const P_UP: f64 = 1.0;

/// May loose substance `k` evaporate before the next refresh, the warmest ground node at `tmax` K?
pub(in crate::flow) fn may_evaporate(w: &World, k: usize, tmax: f64) -> bool {
    w.chem.p_sat(k, tmax + T_MARGIN) > P_UP
}
/// Least bed volume a mean over the bed is taken over, m³ (a node with no bed).
const V_MIN: f64 = 1e-9;
/// Least heat conductivity of a substance, W/(m K) (the soft cover's resistance divides by it).
const COND_MIN: f64 = 1e-3;

/// Every few months: which substances are present, the slow bonded ground and the fixed solids.
pub(in crate::flow) fn refresh(w: &World, s: &mut Scratch) {
    let (n, na, ns) = (w.mesh.cells().n(), w.mesh.level(AIR).n(), w.chem.ns());
    let any = |v: &[f64], len: usize, k: usize| v[k * len..(k + 1) * len].iter().any(|&x| x > 0.0);
    let tmax = if s.state.tg.len() == n { range(&s.state.tg).1 } else { (0..n).map(|i| w.t_ground(i)).fold(0.0, f64::max) };
    let up = |k: usize| may_evaporate(w, k, tmax);
    s.state.loose = (0..ns).filter(|&k| any(w.store.amounts(Class::Ground), n, k)).collect();
    s.state.fixed = s.state.loose.iter().copied().filter(|&k| s.sp[k].soft > tmax + T_MARGIN && !up(k)).collect();
    s.state.vary = s.state.loose.iter().copied().filter(|k| !s.state.fixed.contains(k)).collect();
    s.state.vary.sort_by(|&a, &b| s.sp[a].melt.total_cmp(&s.sp[b].melt));
    s.state.bedk = (0..ns).filter(|&k| any(w.store.amounts(Class::Bed), n, k)).collect();
    // A substance the air holds less of than the rounding of its sums is no gas of it: the air's step leaves it be.
    let (air, all) = (w.store.amounts(Class::Air), w.store.amounts(Class::Air).iter().sum::<f64>());
    let in_air = |k: usize| air[k * na..(k + 1) * na].iter().sum::<f64>() > f64::EPSILON * all;
    s.state.gas = (0..ns).filter(|&k| in_air(k) || (s.state.loose.contains(&k) && up(k))).collect();
    s.state.fix = vec![[0.0; 2]; n];
    for &k in &s.state.fixed {
        let (v, r) = (s.sp[k].v[0], s.sp[k].refl[0]);
        for (f, &a) in s.state.fix.iter_mut().zip(&w.store.amounts(Class::Ground)[k * n..(k + 1) * n]) {
            f[0] += a * v;
            f[1] += a * v * r;
        }
    }
    s.state.bed = (0..n)
        .map(|i| {
            let (mut v, mut r, mut c) = (0.0, 0.0, 0.0);
            for &k in &s.state.bedk {
                let (b, p) = (w.store.amounts(Class::Bed)[k * n + i], &s.sp[k]);
                (v, r, c) = (v + b * p.v[0], r + b * p.v[0] * p.refl[0], c + b * p.v[0] * p.cond);
            }
            Bed { vol: v, refl: r / v.max(V_MIN), cond: c / v.max(V_MIN) }
        })
        .collect();
}

/// Room for the caches of every ground and air node (`ensure` then builds them).
pub(in crate::flow) fn room(w: &World, s: &mut Scratch) {
    let (n, na) = (w.mesh.cells().n(), w.mesh.level(AIR).n());
    s.latent = vec![Latent { held: 0.0, span: [f64::INFINITY, f64::NEG_INFINITY], lat: [0.0; 2], molten: Bits::empty(w.chem.ns()) }; n];
    s.shift = vec![0.0; n];
    for v in [&mut s.skin, &mut s.cap, &mut s.z, &mut s.head, &mut s.pd, &mut s.alb] {
        *v = vec![0.0; n];
    }
    for v in [&mut s.za, &mut s.vol, &mut s.nt, &mut s.capa, &mut s.mass, &mut s.gam, &mut s.zair, &mut s.ta] {
        *v = vec![0.0; na];
    }
    s.cover = vec![[0.0; 3]; n];
    s.mixed = vec![None; n];
}

/// The numbers of each substance Flow reads often (`Sp`).
pub(in crate::flow) fn substances(chem: &Chemistry, phys: &crate::Physics) -> Vec<Sp> {
    let mean = |v: [f32; 3]| v.iter().map(|&x| x as f64).sum::<f64>() / 3.0;
    (chem.subs.iter().enumerate())
        .map(|(k, b)| Sp {
            cp: b.cp,
            mm: b.molar_mass,
            lf: b.lf,
            lv: b.lv,
            cond: b.conductivity.max(COND_MIN),
            v: [b.molar_mass / b.density[0], b.molar_mass / b.density[1]],
            melt: b.melt,
            boil: b.boil,
            refl: [mean(b.refl[0]), mean(b.refl[1])],
            soft: phys.soft * b.melt,
            mineral: chem.is_mineral(k),
        })
        .collect()
}

/// Tables of the map and the chemistry alone (not saved): substance constants, and the four air nodes each cell reads.
pub(in crate::flow) fn tables(w: &World, s: &mut Scratch) {
    s.sp = substances(&w.chem, &w.cfg.phys);
    // A sample of the map (`Square::samples`: a square, or a cell finer than one) reads its air node and the three next
    // to it on its side of the node's centre, bilinearly on the map (round a globe's wrap); along an axis with no node
    // on its side, its own alone, paired with the node on the other side. A cell reads what its samples read, by their
    // areas, so each node's air is read once in all.
    let (mesh, air, samples) = (&w.mesh, w.mesh.level(AIR), w.map.samples());
    let squares = World::mesh_of(&samples, &w.cfg);
    let reads: Vec<([u32; 4], [f64; 4])> = (0..squares.cells().n())
        .map(|i| {
            let p = squares.up(i, 0, AIR);
            let o = squares.on_map((AIR, p), (0, i));
            // The node next to `p` in compass direction `d` (none: `p`).
            let node = |d: Option<usize>| d.and_then(|d| air.way(p, d)).map_or(p, |e| air.adj_cell()[e] as usize);
            // Along axis `x` (0 east, 1 south): the directions from `p` of the nodes before and after the cell (none:
            // `p`), and the share of the way from the first to the second that the cell lies at.
            let axis = |x: usize| {
                let (ahead, back) = (2 * x, 2 * x + 4);
                let part = |d: usize| o[x].abs() / mesh.on_map((AIR, p), (AIR, node(Some(d))))[x].abs();
                match (o[x] >= 0.0, air.way(p, ahead).is_some(), air.way(p, back).is_some()) {
                    (true, true, _) => ([None, Some(ahead)], part(ahead)),
                    (true, false, true) => ([Some(back), None], 1.0),
                    (false, _, true) => ([Some(back), None], 1.0 - part(back)),
                    (false, true, false) => ([None, Some(ahead)], 0.0),
                    _ => ([None, None], 0.0),
                }
            };
            let ((xs, tx), (ys, ty)) = (axis(0), axis(1));
            let at = |ew: Option<usize>, ns: Option<usize>| {
                node(match (ew, ns) {
                    (Some(0), Some(6)) => Some(7),
                    (Some(a), Some(b)) => Some((a + b) / 2),
                    (a, b) => a.or(b),
                }) as u32
            };
            (
                [at(xs[0], ys[0]), at(xs[1], ys[0]), at(xs[0], ys[1]), at(xs[1], ys[1])],
                [(1.0 - tx) * (1.0 - ty), tx * (1.0 - ty), (1.0 - tx) * ty, tx * ty],
            )
        })
        .collect();
    (s.near, s.wt) = (0..mesh.cells().n()).map(|i| ([mesh.up(i, 0, AIR) as u32; air::SEES], [0.0; air::SEES])).unzip();
    let mut used = vec![0; mesh.cells().n()];
    for (sq, (nodes, wts)) in reads.iter().enumerate() {
        let i = mesh.tree().cell_at(samples.leaves()[sq].corner());
        let (near, wt, share) = (&mut s.near[i], &mut s.wt[i], squares.cells().area()[sq] / mesh.cells().area()[i]);
        for (&q, &x) in nodes.iter().zip(wts).filter(|r| *r.1 > 0.0) {
            let c = (0..used[i]).find(|&c| near[c] == q).unwrap_or(used[i]);
            assert!(c < air::SEES, "a cell reads at most `SEES` air nodes");
            (near[c], wt[c], used[i]) = (q, wt[c] + share * x, used[i].max(c + 1));
        }
    }
    s.seen = (0..mesh.cells().n()).map(|i| air::lerp(s, air.area(), i)).collect();
    s.corners = air::Corners::of(air, &s.near, &s.wt);
}
