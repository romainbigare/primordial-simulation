//! The state of each part of a cell found from how its matter and heat lie.

use super::*;
use crate::flow::land::{dissolved_in, layers, melts, node_state, row_len, take_row, thaw_at};
use crate::flow::scratch::Scratch;
use crate::{
    bits::Bits,
    ground::{skin_cap, Melting},
    mols::Mols,
    store::Class,
    World,
};
use node::{conductance, row};

/// The nodes `anew` (each with whether it thaws, `node_state`) found anew, in parallel with `threads`: a node that is
/// one by `land::node_state`, one of parts from its parts, and with `moving` a node that `node_state` finds with liquid
/// over part of its own ground or deeper than `h_mix` made parts first (`create`) and one whose parts no longer stand
/// apart one again (`solve`). Without it (a build of the caches alone: a loaded world's, which an
/// unbroken world does not make) the parts only find their state, so a world goes on as an unbroken one. A node of
/// parts that nothing moved since its last solve (its parts as that solve left them, and the node's amounts and heat
/// theirs, `moves::unmoved`) takes that solve's row again, unless the build is `full`.
pub(in crate::flow) fn solve_nodes(w: &World, s: &mut Scratch, anew: &[(u32, bool)], (full, moving): (bool, bool)) {
    let mut rows = std::mem::take(&mut s.spare.state);
    let len = row_len(w);
    rows.resize(anew.len() * len, 0.0);
    let sr = &*s;
    crate::par::rows(
        &mut rows,
        len,
        crate::par::UNCOUNTED,
        || (),
        |_, q, row| {
            let (i, thaw) = (anew[q].0 as usize, anew[q].1);
            if !has(sr, i) {
                node_state(w, sr, i, (sr.cap[i], thaw, full), row);
            }
        },
    );
    let same = |i: usize, p: &Parts| !full && sr.mixed(i).is_some_and(|m| m.solved == *p) && moves::unmoved(w, i, p);
    // The nodes to solve, each with its parts where they are new (`create`).
    let mixed: Vec<(usize, Option<Parts>)> = (anew.iter().zip(rows.chunks_exact(len)))
        .filter_map(|(&(i, _), r)| match &sr.state.parts[i as usize] {
            Some(p) if same(i as usize, p) => None,
            Some(_) => Some((i as usize, None)),
            None if moving && r[9] != 0.0 => create(w, sr, i as usize, r).map(|p| (i as usize, Some(p))),
            None => None,
        })
        .collect();
    let solved =
        crate::par::map(&mixed, |(i, made)| made.as_ref().or(sr.state.parts[*i].as_ref()).and_then(|p| solve(w, sr, *i, p, moving)));
    let mut solving = vec![false; s.state.parts.len()];
    mixed.iter().for_each(|m| solving[m.0] = true);
    for (&(i, _), r) in anew.iter().zip(rows.chunks_exact(len)) {
        let i = i as usize;
        if !has(s, i) {
            take_row(s, i, r);
        } else if let Some(m) = s.mixed(i).filter(|_| !solving[i]) {
            let row = m.row.clone();
            take_row(s, i, &row);
        }
    }
    s.spare.state = rows;
    for ((i, _), solved) in mixed.into_iter().zip(solved) {
        match solved {
            Some((p, m)) => {
                take_row(s, i, &m.row);
                s.mixed[i] = Some(Box::new(m));
                // A build of the caches alone keeps the saved parts as they are: the next solve that moves them starts
                // from them, as an unbroken world's does.
                if moving {
                    s.state.parts[i] = Some(p);
                }
            }
            None => {
                (s.state.parts[i], s.mixed[i]) = (None, None);
                let mut row = vec![0.0; len];
                node_state(w, s, i, (s.cap[i], true, true), &mut row);
                take_row(s, i, &row);
            }
        }
    }
}

/// The parts of every cell of parts whose node was moved since their last solve (`moves::unmoved`) are solved again,
/// so they share what moved (`moves::reconcile`); the others stand as they are (`solve_nodes`).
pub(in crate::flow) fn catch_up(w: &World, s: &mut Scratch) {
    let cells: Vec<(u32, bool)> = (0..w.mesh.cells().n()).filter(|&i| has(s, i)).map(|i| (i as u32, false)).collect();
    solve_nodes(w, s, &cells, (false, true));
}

/// A part as one solve finds it: its heat capacity, J/K, where it stands on its melting plateaus (`land::thaw_at`), the
/// share of the minerals of growth that stays dissolved in it (`Parts::free`), and its layers, solid surface and soft
/// cover (`land::layers`).
pub(super) struct Found {
    pub(super) cap: f64,
    pub(super) th: Melting,
    pub(super) free: f64,
    pub(super) l: [f64; 6],
    pub(super) z: f64,
    pub(super) cover: [f64; 2],
}

impl Found {
    /// Part `q` of `p` in cell `i`, whose bed's skin holds `skin` J/K: its share of that and the heat capacity of its
    /// loose amounts; a part that is not there holds nothing (`none`).
    pub(super) fn of(w: &World, s: &Scratch, (i, skin): (usize, f64), p: &Parts, q: usize) -> Found {
        let Some((cap, melt, th)) = thawed(w, s, skin, p, q) else { return Found::none(w.base_z, w.chem.ns()) };
        let (share, ground, free, amt) = (p.share(q), p.ground(q), p.free[q], |k: usize| p.amt[k][q]);
        let (l, z, cover) = layers(w, s, (i, share, ground), (th.t, free), amt, |k| th.molten(k), |k| melt[k]);
        Found { cap, th, free, l, z, cover }
    }
    /// A part that is not there, its surface at `z`.
    pub(super) fn none(z: f64, ns: usize) -> Found {
        let th = Melting { t: 0.0, on: None, held: 0.0, lo: f64::MIN, hi: f64::MAX, lat: [0.0; 2], bits: Bits::empty(ns) };
        Found { cap: 0.0, th, free: 0.0, l: [0.0; 6], z, cover: [0.0, f64::INFINITY] }
    }
    /// What its pores hold when full, m³ (porosity `por`).
    pub(super) fn pores(&self, por: f64) -> f64 {
        por * self.l[4]
    }
    /// The liquid over its pores, m³ (none: under them).
    pub(super) fn over(&self, por: f64) -> f64 {
        self.l[2] - self.pores(por)
    }
}

/// Part `q` of `p`, whose cell's bed's skin holds `skin` J/K: its heat capacity (its share of that and that of its loose
/// amounts), J/K, its melting points (`land::melts`) and where it stands on them (`land::thaw_at`); none for a part
/// that is not there.
pub(super) fn thawed(w: &World, s: &Scratch, skin: f64, p: &Parts, q: usize) -> Option<(f64, Mols, Melting)> {
    if p.share(q) <= 0.0 || (q == DEEP && !p.deep()) {
        return None;
    }
    let amt = |k: usize| p.amt[k][q];
    let cap = s.part_cap(skin * p.ground(q), amt);
    let melt = melts(w, s, amt);
    let th = thaw_at(s, cap.max(1.0), p.heat[q], amt, &melt);
    Some((cap, melt, th))
}

/// The heat capacity of the bed's skin of cell `i`, J/K (`ground::skin_cap`).
pub(super) fn skin_of(w: &World, s: &Scratch, i: usize) -> f64 {
    let n = w.mesh.cells().n();
    skin_cap(&w.chem, &w.cfg, w.mesh.cells().area()[i], s.state.bedk.iter().copied(), |k| w.store.amounts(Class::Bed)[k * n + i])
}

/// The share of the minerals of growth that stays dissolved in each part of `p` in cell `i` (`Parts::free`): what the
/// exchange sites of the particles it holds (the cell's `Soil::holds` by its share of the cell's ground,
/// `Parts::ground`) leave in its liquid (`land::dissolved_in`); none in a part that is not there.
pub(in crate::flow) fn dissolved(w: &World, s: &Scratch, i: usize, p: &Parts) -> [f64; PARTS] {
    let skin = skin_of(w, s, i);
    [LAND, TOP, DEEP].map(|q| {
        thawed(w, s, skin, p, q)
            .map_or(0.0, |(_, _, th)| dissolved_in(s, w.soil[i].holds * p.ground(q), th.t, |k| p.amt[k][q], |k| th.molten(k)))
    })
}

/// What stands over the pores of the ground under the liquid of the parts found as `f` (its top and deep, porosity
/// `por`), liquid and soft solid, m³: what the share of the cell under the liquid is found from.
pub(super) fn stands(f: &[Found; PARTS], por: f64) -> f64 {
    let (t, d) = (&f[TOP], &f[DEEP]);
    t.l[0] + d.l[0] + liquid(f, por)
}

/// The liquid that stands over those pores, m³.
pub(super) fn liquid(f: &[Found; PARTS], por: f64) -> f64 {
    let (t, d) = (&f[TOP], &f[DEEP]);
    (t.l[2] + d.l[2] - t.pores(por) - d.pores(por)).max(0.0)
}

/// The parts of cell `i` found anew from `kept` (`Parts`): first what other laws moved since is shared between them
/// (`moves::reconcile`), each is found (`Found`); with `moving`, the liquid over the land's pores runs to the liquid
/// (`moves::settle`), then the share of the cell under the liquid follows what stands on it (`Curve::wet`), with the
/// ground it gains or gives (`moves::strip`), and the deep holds what stands deeper than `h_mix` (`deep::layer`). The
/// parts, as the air's step reads them with the node's row (`row`). With `moving`, none where nothing stands, or it
/// covers the whole cell no deeper than `h_mix`: the cell is one; without it the parts stay as they are.
pub(in crate::flow) fn solve(w: &World, s: &Scratch, i: usize, kept: &Parts, moving: bool) -> Option<(Parts, Mixed)> {
    let por = w.pores(i).porosity;
    let mut p = kept.clone();
    moves::reconcile(w, s, i, &mut p);
    let skin = skin_of(w, s, i);
    let mut f = [LAND, TOP, DEEP].map(|q| Found::of(w, s, (i, skin), &p, q));
    if moving && moves::settle(s, &mut p, &f, por) {
        for q in [LAND, TOP] {
            f[q] = Found::of(w, s, (i, skin), &p, q);
        }
    }
    let (to, deep) = if moving {
        (moves::covers(s, i, &p, &f, (stands(&f, por), por)), deep::under(w, s.fill(i), liquid(&f, por)))
    } else {
        (p.wet, None)
    };
    if moving && (to <= 0.0 || (to >= 1.0 && deep.is_none())) {
        return None;
    }
    let to = to.min(1.0);
    if to != p.wet {
        let b = p.bottom();
        moves::strip(s, i, &mut p, (&f[b], por), to);
        for q in [LAND, b] {
            f[q] = Found::of(w, s, (i, skin), &p, q);
        }
        // Changing the wet share also changes the top's share when the deep is the bottom.
        if b == DEEP {
            f[TOP] = Found::of(w, s, (i, skin), &p, TOP);
        }
    }
    if moving && deep::layer(s, i, &mut p, &f, (deep, por)) {
        for q in [TOP, DEEP] {
            f[q] = Found::of(w, s, (i, skin), &p, q);
        }
    }
    p.t = f.each_ref().map(|x| x.th.t);
    p.on = f.each_ref().map(|x| x.th.on);
    let piece = [LAND, TOP, DEEP].map(|q| piece(w, s, i, (&p, q), &f));
    let link = conductance(w, s, i, &p, &f);
    let row = row(w, s, i, &p, &f);
    p.dry = (-f[LAND].over(por)).max(0.0);
    Some((p.clone(), Mixed { piece, link, solved: p, row }))
}
