//! What the tests of this file share.

use pcore::chem::Phase;
use pcore::store::Class;
use pcore::units::DAY;
use pcore::World;
use worldgen::testkit::{hold_ground, put, LIQUID};

/// One step of radiation and the air.
pub(crate) const DT: f64 = 3.0 * DAY;

/// One liquid step.
pub(crate) const LIQUID_STEP: f64 = 15.0 * DAY;

/// The highest cell of `w`.
pub(crate) fn top(w: &World) -> usize {
    (0..w.mesh.cells().n()).max_by(|&a, &b| w.surface_z(a).total_cmp(&w.surface_z(b))).unwrap()
}

/// Two land cells side by side, both warm, away from the low basin: their own lowest ground and that of the cells round
/// them above 0 m, so the basin's liquid reaches none of them (liquid that one gains under the ground comes from the
/// other or from rain), and neither in a body of standing liquid (what runs off them leaves): the higher first. None
/// where the ground has no such two (`testkit::island_with`).
pub(crate) fn pair(w: &World) -> Option<(usize, usize)> {
    let (n, gw) = (w.mesh.cells().n(), w.map.w);
    let high = |i: usize| pcore::flow::lowest(w, i) > 0.0;
    let warm_land = |i: usize| {
        w.surface_z(i) > 50.0
            && w.t_ground(i) > 280.0
            && high(i)
            && !w.in_body(i)
            && w.mesh.cells().around(i).1.iter().all(|&j| high(j as usize))
    };
    let (a, b) = (0..n).filter(|i| i % gw + 1 < gw).map(|i| (i, i + 1)).find(|&(a, b)| warm_land(a) && warm_land(b))?;
    Some(if w.surface_z(a) >= w.surface_z(b) { (a, b) } else { (b, a) })
}

/// `vol` m³ of the liquid poured on cell `i`, warm enough to be liquid.
pub(crate) fn pour(w: &mut World, i: usize, vol: f64) {
    let t = w.t_ground(i).max(w.chem.subs[LIQUID].melt + 5.0);
    put(w, LIQUID, i, vol / w.chem.molar_volume(LIQUID, Phase::Liquid));
    hold_ground(w, i, t);
}

/// The liquid on the ground of cell `i`, m³.
pub(crate) fn liquid_m3(w: &World, i: usize) -> f64 {
    w.store.amounts(Class::Ground)[LIQUID * w.mesh.cells().n() + i] * w.chem.molar_volume(LIQUID, Phase::Liquid)
}

/// The liquid in the bed's store under cell `i`, m³.
pub(crate) fn store_m3(w: &World, i: usize) -> f64 {
    w.store.amounts(Class::Deep)[LIQUID * w.mesh.cells().n() + i] * w.chem.molar_volume(LIQUID, Phase::Liquid)
}

/// The frozen part of the common liquid on the ground of cell `i`, mol.
pub(crate) fn frozen(w: &World, i: usize) -> f64 {
    let (t, plateau) = w.thaw_last(i);
    w.g(LIQUID, i) * (1.0 - w.molten(LIQUID, i, t, plateau))
}
