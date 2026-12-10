//! The parts of a node made from the row it holds, and the dissolved matter of a part.

use super::*;
use crate::flow::land::{column, layers, melts, thaw_at, NONE};
use crate::flow::scratch::{Latent, Scratch};
use crate::{store::Class, World};

/// The parts of cell `i` made from it as one node, its row `row` (`land::node_state`) with a new surface: where what
/// stands over its pores (or, where its pores are not full, what its parts of the bodies held at the last pass,
/// `State::held`) covers part of its ground (`Fill::wet`), land and liquid at its temperature and phases, the liquid
/// holding that and its area's share of the rest, its pores full; where it covers all of it deeper than `h_mix`, all of
/// it the liquid's, whose deep its solve makes (`deep::layer`). None elsewhere.
pub(in crate::flow) fn create(w: &World, s: &Scratch, i: usize, row: &[f64]) -> Option<Parts> {
    let (n, area, por) = (w.mesh.cells().n(), w.mesh.cells().area()[i], w.pores(i).porosity);
    let over = Some((row[11] - row[16] - row[10]).max(0.0) * area).filter(|&v| v > 0.0).unwrap_or_else(|| s.fill(i).held());
    let wet = s.fill(i).wet(over);
    if wet <= 0.0 || (wet >= 1.0 && deep::under(w, s.fill(i), over).is_none()) {
        return None;
    }
    let amt = |k: usize| w.store.amounts(Class::Ground)[k * n + i];
    let (cap, e) = (s.cap[i], w.store.heat(Class::Ground)[i]);
    let melt = melts(w, s, amt);
    let th = thaw_at(s, cap.max(1.0), e, amt, &melt);
    if wet >= 1.0 {
        let amts = (0..w.chem.ns()).map(|k| [0.0, amt(k), 0.0]).collect();
        return Some(with_free(
            w,
            s,
            i,
            Parts { wet: 1.0, heat: [0.0, e, 0.0], amt: amts, t: [th.t; PARTS], on: [th.on; PARTS], dry: 0.0, free: [0.0; PARTS] },
        ));
    }
    let (l, ..) = layers(w, s, (i, 1.0, 1.0), (th.t, s.state.dissolved[i]), amt, |k| th.molten(k), |k| melt[k]);
    // The liquid's volume: what stands over the pores and its area's share of what they hold; where the pores are not
    // full, what its parts of the bodies held over the pores under them, full.
    let (pores, stands) = (por * l[4], l[2] - por * l[4]);
    let top = if stands > 0.0 { stands + wet * (l[2] - stands) } else { (over + wet * pores).min(l[2]) };
    if top <= 0.0 || l[2] <= 0.0 {
        return None;
    }
    // Each liquid's share in the liquid, mixed, and its area's share of the rest.
    let liquid = |k: usize| if s.state.vary.contains(&k) { amt(k) * s.sp[k].liquid(th.t, th.molten(k), s.state.dissolved[i]) } else { 0.0 };
    let amts: Vec<[f64; PARTS]> = (0..w.chem.ns())
        .map(|k| {
            let held = liquid(k) * top / l[2] + wet * (amt(k) - liquid(k));
            [amt(k) - held, held, 0.0]
        })
        .collect();
    let c = s.part_cap(s.skin[i] * wet, |k| amts[k][TOP]);
    let fused: f64 = s.state.vary.iter().map(|&k| amts[k][TOP] * s.sp[k].lf * th.molten(k)).sum();
    let heat = c * th.t + fused;
    Some(with_free(
        w,
        s,
        i,
        Parts { wet, heat: [e - heat, heat, 0.0], amt: amts, t: [th.t; PARTS], on: [th.on; PARTS], dry: 0.0, free: [0.0; PARTS] },
    ))
}

/// The cells of parts among `cells` find the share of the minerals of growth each part keeps dissolved again
/// (`dissolved`), as a full build of the state finds the node's.
pub(in crate::flow) fn find_dissolved(w: &World, s: &mut Scratch, cells: impl Iterator<Item = usize>) {
    let found: Vec<(usize, [f64; PARTS])> = cells.filter_map(|i| s.state.parts[i].as_ref().map(|p| (i, dissolved(w, s, i, p)))).collect();
    for (i, free) in found {
        if let Some(Some(p)) = s.state.parts.get_mut(i) {
            p.free = free;
        }
    }
}

/// `p`, new parts of cell `i`, with the share of the minerals of growth each keeps dissolved (`dissolved`).
pub(super) fn with_free(w: &World, s: &Scratch, i: usize, mut p: Parts) -> Parts {
    p.free = dissolved(w, s, i, &p);
    p
}

/// Part `q` of `p` in cell `i`, its parts found as `f`, as the air's step reads it (`Piece`): the top's reflectance
/// that of its column with its deep under it.
pub(super) fn piece(w: &World, s: &Scratch, i: usize, (p, q): (&Parts, usize), f: &[Found; PARTS]) -> Piece {
    let (share, por, x) = (p.share(q), w.pores(i).porosity, &f[q]);
    let (th, c, area) = (&x.th, x.cap.max(1.0), w.mesh.cells().area()[i] * share);
    let (pk, phi) = th.on.unwrap_or((NONE, 0.0));
    // The span off the plateaus, as temperatures (as `land::node_state` finds it).
    let span = [
        if th.lo > f64::MIN { (th.lo - th.held) / c } else { f64::NEG_INFINITY },
        if th.hi < f64::MAX { (th.hi - th.held) / c } else { f64::INFINITY },
    ];
    let below = if q == TOP { f[DEEP].l } else { [0.0; 6] };
    let per = |v: f64| if area > 0.0 { v / area } else { 0.0 };
    Piece {
        share,
        ground: p.ground(q),
        amt: p.amt.iter().map(|a| a[q]).collect(),
        heat: p.heat[q],
        cap: x.cap,
        tg: th.t,
        pk,
        phi,
        latent: Latent { held: th.held, span, lat: th.lat, molten: th.bits.clone() },
        cover: [x.cover[0], x.cover[1], per(x.l[0])],
        alb: column(w, s, (i, share), &std::array::from_fn(|y| x.l[y] + below[y])),
        pd: per(por * x.l[4]),
        below,
        free: x.free,
    }
}
