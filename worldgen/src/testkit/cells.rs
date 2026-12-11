//! What the tests set in a cell: cover, takers, amounts, heat and soil.

use pcore::chem::Phase;
use pcore::store::{Boundary, Class, Node};
use pcore::World;

/// `kg` per m² of the cover of the light-eaters (their genes and label, `life::LIGHT_ROW`) placed in cell `i`
/// (`cover::place`).
pub fn cover(w: &mut World, i: usize, kg: f64) {
    assert!(
        pcore::cover::place(w, i, 0, crate::life::KINDS[crate::life::LIGHT_ROW].genes, crate::life::LIGHT_ROW as u32, kg),
        "no room for cover in cell {i}"
    );
}

/// What a garden's ground holds of each mineral and of the key liquid, mol: far more than a cover takes in a month.
pub(super) const GARDEN_MOL: f64 = 1e9;
/// The depth of a garden's loose ground, m: deeper than any root needs.
pub(super) const GARDEN_LOOSE_M: f64 = 100.0;

/// What a garden offers the cover `c` of a cell of `w` in month `tick` (`cover::Around`, for `cover::live`): its ground
/// at `t` K, `sun` W/m² since the cover's last step, the air all the gas the cover takes and nothing lost through its
/// pores, the ground all minerals and the share `moist` of what it holds for roots (`Soak::moist`; at none, no liquid),
/// its loose ground `GARDEN_LOOSE_M` deep, with the pores of the world's first cell, filled as that share says
/// (`Pores::available` backwards), so every root breathes.
pub fn garden(w: &World, c: &pcore::cover::Cover, (t, moist, sun, tick): (f64, f64, f64, u64)) -> pcore::cover::Around {
    let (wet, pores) = (moist > 0.0, *w.pores(0));
    let mut ground = pcore::mols::Mols::zero(w.chem.ns());
    w.chem.minerals().iter().for_each(|&(k, _)| ground[k] = GARDEN_MOL);
    let month = w.cfg.calendar().month as f64;
    pcore::cover::Around {
        t,
        liquid: if wet { GARDEN_MOL } else { 0.0 },
        soak: pcore::cover::Soak {
            moist,
            filled: pores.wilt + moist * (pores.field - pores.wilt),
            saturated: 0.0,
            loose: GARDEN_LOOSE_M,
            pores,
            breath: 0.0,
            pond: 0.0,
        },
        light: c.mark + sun * month,
        gas: 1.0,
        thirst: 0.0,
        pores: 0.0,
        air: pcore::mols::Mols::from_fn(w.chem.ns(), |_| f64::INFINITY),
        ground,
        tick,
    }
}

/// `members` takers of the starting kind of row `row` of `life::TAKER_KINDS` placed in cell `i`, each with `store` kg of
/// fuel (`fauna::introduce`).
pub fn takers(w: &mut World, i: usize, row: usize, (members, store): (f64, f64)) {
    let genes = crate::life::TAKER_KINDS[row].genes;
    assert!(pcore::fauna::introduce(w, i, (genes, row as u32), (members, store)), "no room for takers in cell {i}");
}

/// A copy of world `w` that the laws can read: a copy holds what Flow built, not its tables of the map (`Scratch::clone`),
/// and `flow::ensure` finds those again.
pub fn copy(w: &World) -> World {
    let mut v = w.clone();
    pcore::flow::ensure(&mut v);
    v
}

/// The takers' month of cell `i` alone, its surroundings as they stand (`fauna::step` on a chunk of that cell).
pub fn takers_month(w: &mut World, i: usize) {
    w.in_cell(i, pcore::fauna::step);
}

/// `mol` of substance `k` put on the ground of cell `i` at its temperature (booked as an edit).
pub fn put(w: &mut World, k: usize, i: usize, mol: f64) {
    let t = w.t_ground(i);
    w.cross((Boundary::Outside, Node::ground(i)), [(k, mol)], 0.0);
    hold_ground(w, i, t);
}

/// `vol` m³ of the liquid poured on cell `i`, warm enough to be liquid.
pub fn pour(w: &mut World, i: usize, vol: f64) {
    let t = w.t_ground(i).max(w.chem.subs[super::LIQUID].melt + 5.0);
    put(w, super::LIQUID, i, vol / w.chem.molar_volume(super::LIQUID, Phase::Liquid));
    hold_ground(w, i, t);
}

/// `kg` per m² of substance `k` put on the ground of cell `i` at its temperature (booked as an edit).
pub fn put_kg_m2(w: &mut World, k: usize, i: usize, kg: f64) {
    let mol = kg * w.mesh.cells().area()[i] / w.chem.subs[k].molar_mass;
    put(w, k, i, mol);
}

/// All of substance `k` in the world's ground and the store of its bed, mol.
pub fn in_all(w: &World, k: usize) -> f64 {
    let n = w.mesh.cells().n();
    w.store.amounts(Class::Ground)[k * n..(k + 1) * n].iter().sum::<f64>()
        + w.store.amounts(Class::Deep).get(k * n..(k + 1) * n).map_or(0.0, |v| v.iter().sum::<f64>())
}

/// Thickness of rock-making solids (those that melt above 1000 K, but body matter, which chars before it melts) in the
/// loose ground of cell `i` and the bed below it, m, and the mean softness (1 / (hardness + `Config::hard_min`)) of the loose ones, by
/// volume.
pub fn ground_of(w: &World, i: usize) -> (f64, f64, f64) {
    let (n, area) = (w.mesh.cells().n(), w.mesh.cells().area()[i]);
    let (mut loose, mut bed, mut soft) = (0.0, 0.0, 0.0);
    for k in (0..w.chem.ns()).filter(|&k| w.chem.subs[k].melt > 1000.0 && Some(k) != w.chem.matter()) {
        let v = w.chem.molar_volume(k, Phase::Solid);
        loose += w.store.amounts(Class::Ground)[k * n + i] * v / area;
        bed += w.store.amounts(Class::Bed)[k * n + i] * v / area;
        soft += w.store.amounts(Class::Ground)[k * n + i] * v / area / (w.chem.subs[k].hardness + w.cfg.hard_min);
    }
    (loose, bed, soft / loose.max(1e-300))
}

/// The ground of cell `i` brought to `t` K (booked as an edit), all of it: a mixed cell's land and liquid alike
/// (`World::even_ground`).
pub fn hold_ground(w: &mut World, i: usize, t: f64) {
    let e = w.energy_ground(i, t);
    set_heat(w, Node::ground(i), e);
    w.even_ground(i, t);
}

/// The heat of node `x` of the store set to `e` J (booked as an edit: all it held out, then `e` in, so it holds `e`
/// exactly).
pub fn set_heat(w: &mut World, x: Node, e: f64) {
    w.cross((Boundary::Outside, x), [], -w.store.heat(x.class)[x.index]);
    w.cross((Boundary::Outside, x), [], e);
}

/// Ground node `i` and the bed under it emptied of every substance (booked as an edit; its heat stays).
pub fn empty_cell(w: &mut World, i: usize) {
    for k in 0..w.chem.ns() {
        set_amount(w, Node::ground(i), k, 0.0);
        set_amount(w, Node::new(Class::Bed, i), k, 0.0);
    }
}

/// The amount of substance `k` in node `x` of the store set to `mol` (booked as an edit, as `set_heat`, with no heat:
/// set it after).
pub fn set_amount(w: &mut World, x: Node, k: usize, mol: f64) {
    let at = k * w.store.amounts(x.class).len() / w.chem.ns() + x.index;
    w.cross((Boundary::Outside, x), [(k, -w.store.amounts(x.class)[at])], 0.0);
    w.cross((Boundary::Outside, x), [(k, mol)], 0.0);
}

/// The pores of every cell of `w` (`World::pores`) changed by `f`.
pub fn set_pores(w: &mut World, f: impl Fn(&mut pcore::soil::Pores)) {
    w.soil.iter_mut().for_each(|s| f(&mut s.pores));
}

/// The pores of a loam with no organic matter (`soil::LOAM`, `soil::Pores::of`).
pub fn loam() -> pcore::soil::Pores {
    pcore::soil::Pores::of(&pcore::soil::LOAM)
}

/// Every cell of `w` of a loam's particles (`soil::LOAM`), its organic share as it is, and its pores of that
/// (`soil::Pores::of`; each month's start finds them again as its organic share moves, `soil::month`).
pub fn set_loam(w: &mut World) {
    for s in w.soil.iter_mut() {
        (s.texture.coarse, s.texture.fine) = (pcore::soil::LOAM.coarse, pcore::soil::LOAM.fine);
        s.pores = pcore::soil::Pores::of(&s.texture);
    }
}
