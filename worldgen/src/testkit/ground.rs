//! The ground the tests flatten, step and measure.

use super::*;
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::World;

/// Cell `i` flat inside: its ground level at its mean (`World::level_inside`).
pub fn flatten(w: &mut World, i: usize) {
    w.level_inside(i);
}

/// Cell `i` and the cells round it made flat land at its height, with its liquid and soil: all flat inside (`flatten`),
/// and each round it holding per m² what `i` holds in its loose ground, its bed and the store under it, and their heat
/// per m² (booked as edits); then Flow's slow ground is rechecked and the state of the ground found again, so each
/// stands as one node (flat inside, it is all land or all under its liquid, laws.md 1.1): no liquid runs off a slope
/// into or out of it sideways.
pub fn flat_round(w: &mut World, i: usize) {
    let (cells, ns) = (w.mesh.cells(), w.chem.ns());
    let round: Vec<usize> = cells.around(i).1.iter().map(|&j| j as usize).collect();
    let area = cells.area().to_vec();
    std::iter::once(i).chain(round.iter().copied()).for_each(|j| flatten(w, j));
    for j in round {
        let f = area[j] / area[i];
        for class in [Class::Ground, Class::Bed, Class::Deep] {
            let held = w.store.amounts(class);
            if held.is_empty() {
                continue;
            }
            let per = held.len() / ns;
            let want: Vec<f64> = (0..ns).map(|k| f * held[k * per + i]).collect();
            want.into_iter().enumerate().for_each(|(k, mol)| set_amount(w, Node::new(class, j), k, mol));
            if let Some(&e) = w.store.heat(class).get(i) {
                set_heat(w, Node::new(class, j), f * e);
            }
        }
    }
    pcore::flow::refresh(w);
    pcore::flow::state(w, true);
}

/// Every part of Flow but creep once, for `dt` seconds, in the clock's order: the state rebuilt in full, the air's step
/// with the sink into the bed's store, liquid, and the refresh; then the state the step leaves. A law of Flow on its own.
pub fn flow_step(w: &mut World, dt: f64) {
    pcore::flow::state(w, true);
    pcore::flow::air(w, dt);
    pcore::flow::liquid(w, dt);
    pcore::flow::refresh(w);
    pcore::flow::state(w, false);
}

/// Heat conducted sideways through the ground and creep for `dt` seconds, from the state of the world now: the yearly
/// part of Flow.
pub fn creep(w: &mut World, dt: f64) {
    pcore::flow::state(w, false);
    pcore::flow::creep(w, dt);
}

/// The volume of the loose solids of cell `i`, m³.
pub fn loose_volume(w: &World, i: usize) -> f64 {
    let t = w.t_ground(i);
    (0..w.chem.ns()).filter(|&k| w.chem.phase(k, t) == Phase::Solid).map(|k| w.g(k, i) * w.chem.molar_volume(k, Phase::Solid)).sum()
}

/// A channel on the dry island `w`, the stores of the bed all empty (`full`: all full): `vol` m³ of liquid poured on its
/// highest cell each month for `months` months, each followed by the whole month of the world (`pcore::step`, which
/// the channels' liquid and what the cells carry as of the last survey need). The highest cell.
pub fn dry_channel(w: &mut World, full: bool, (months, vol): (usize, f64)) -> usize {
    pcore::step(w);
    let (n, p) = (w.mesh.cells().n(), w.cfg.phys);
    let top = (0..n).max_by(|&a, &b| w.surface_z(a).total_cmp(&w.surface_z(b))).expect("a cell");
    let (mv, sub) = (w.chem.molar_volume(LIQUID, Phase::Liquid), w.chem.subs[LIQUID].clone());
    for i in 0..n {
        let m = if full { p.bed_porosity * p.bed_depth * w.mesh.cells().area()[i] / mv } else { 0.0 };
        (0..w.chem.ns()).for_each(|k| set_amount(w, Node::new(Class::Deep, i), k, 0.0));
        set_amount(w, Node::new(Class::Deep, i), LIQUID, m);
        set_heat(w, Node::new(Class::Deep, i), m * (sub.cp * 285.0 + sub.lf));
    }
    for _ in 0..months {
        pour(w, top, vol);
        pcore::step(w);
    }
    top
}
