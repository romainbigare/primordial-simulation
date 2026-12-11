//! The two layers of a cell's loose ground (laws.md 1.5): the top layer of depth `Physics::evap_layer`, the only part
//! the air dries, and the rest below it. The layers split the node's liquid, they do not add to it: the books hold
//! the node whole, and `State::layers` says how much of its key liquid lies in the top layer.

use super::Scratch;
use crate::store::Class;
use crate::World;

/// The key liquid, which lies in layers (`Chemistry::life_roles`); none where the chemistry names none.
pub(super) fn key(w: &World) -> Option<usize> {
    w.chem.life_roles().map(|r| r.2)
}

/// The share of the pores of a node whose pores are `pd` deep (m) that lie in its top layer.
pub(super) fn share(w: &World, cell: usize, pd: f64) -> f64 {
    if pd <= 0.0 {
        return 1.0;
    }
    (w.cfg.phys.evap_layer * w.pores(cell).porosity / pd).min(1.0)
}

/// What the top layer of the node `cell`, which holds `held` mol of its key liquid, holds, mol: the saved amount, or
/// its share of the node's before the first step.
pub(super) fn top(layers: &[[f64; 2]], cell: usize, held: f64, share: f64) -> f64 {
    layers.get(cell).map_or(held * share, |l| l[0]).min(held)
}

/// What the two layers of a ground node (top layer first) hold at field capacity and at the wilting point, mol of the
/// key liquid.
struct Cell {
    field: [f64; 2],
    wilt: [f64; 2],
}

impl Cell {
    fn of(w: &World, s: &Scratch, k: usize, i: usize) -> Cell {
        let (p, v) = (w.pores(i), s.sp[k].v[1]);
        let total = s.pd[i] * w.mesh.cells().area()[i] / v;
        let upper = total * share(w, i, s.pd[i]);
        let pores = [upper, total - upper];
        Cell { field: pores.map(|x| p.field * x), wilt: pores.map(|x| p.wilt * x) }
    }
}

/// Bring each node's top layer up to what changed in its liquid since the last air step booked it (`after`): a gain
/// (melt, flow in) fills the top layer first up to field capacity and the rest lies below (the ground's own drainage,
/// `drain::sink`, takes what lies over field capacity); a loss (flow out, drainage, roots) takes first what lies below
/// over field capacity, then from both layers in proportion to what each holds over its wilting point, as roots with
/// the same density at all depths draw (Feddes, Kowalik and Zaradny 1978). The top layer never holds more than the node.
pub(super) fn start(w: &World, s: &mut Scratch) {
    let Some(k) = key(w) else { return };
    let n = w.mesh.cells().n();
    let held = &w.store.amounts(Class::Ground)[k * n..(k + 1) * n];
    let mut layers = std::mem::take(&mut s.state.layers);
    if layers.len() != n {
        layers = (0..n).map(|i| [held[i] * share(w, i, s.pd[i]), held[i]]).collect();
    }
    for (i, l) in layers.iter_mut().enumerate() {
        let (c, d) = (Cell::of(w, s, k, i), held[i] - l[1]);
        if d > 0.0 {
            l[0] = (l[0] + d).min(c.field[0].max(l[0]));
        } else if d < 0.0 {
            let drain = (l[1] - l[0] - c.field[1]).clamp(0.0, -d);
            let have = [(l[0] - c.wilt[0]).max(0.0), (l[1] - l[0] - drain - c.wilt[1]).max(0.0)];
            let by = have[0] + have[1];
            if by > 0.0 {
                l[0] -= (-d - drain).min(by) * have[0] / by;
            }
        }
        l[0] = l[0].clamp(0.0, held[i]);
        l[1] = held[i];
    }
    s.state.layers = layers;
}

/// What the air step booked, per node, mol of the key liquid: the rain `fell` fills the top layer first up to field
/// capacity, but what sank out of it on the days it rained, `passed` (`Soak::day`), went to the lower layer on those
/// days, before the air could take it back (a wet day soaks below the top layer: Noy-Meir 1973); what evaporated, `up`,
/// leaves the top layer first (the air dries only it; the plants' film takes what the top layer holds first).
pub(super) fn after(w: &World, s: &mut Scratch, k: usize, (fell, up, passed): (&[f64], &[f64], &[f64])) {
    let mut layers = std::mem::take(&mut s.state.layers);
    for (i, l) in layers.iter_mut().enumerate() {
        let (c, net) = (Cell::of(w, s, k, i), fell[i] - up[i]);
        l[0] = (l[0] + net - passed[i]).clamp(0.0, c.field[0].max(l[0]));
        l[1] = (l[1] + net).max(0.0);
    }
    s.state.layers = layers;
}
