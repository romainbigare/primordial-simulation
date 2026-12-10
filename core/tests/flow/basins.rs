//! Low basins and the liquid they take up.

use crate::support::{store_m3, DT, LIQUID_STEP};
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::{World, AIR};
use worldgen::testkit::{flow_step, hold_ground, set_amount, set_heat, Books, LIQUID};

/// The height the liquid of cell `i` stands at, m: the level the liquid over what its pores hold reaches over its own
/// ground (its lowest ground where none stands).
fn liquid_top(w: &World, i: usize) -> f64 {
    pcore::flow::levels(w, &[i]).expect("Flow's state")[0][1]
}

/// The low basin of `w` under the level `top`, m: the lowest cell and the cells joined to it through cells whose solid
/// surface lies under it; and that lowest cell.
fn basin_under(w: &World, top: impl Fn(&World, usize) -> f64) -> (Vec<usize>, usize) {
    let n = w.mesh.cells().n();
    let lowest = (0..n).min_by(|&a, &b| w.surface_z(a).total_cmp(&w.surface_z(b))).unwrap();
    let level = top(w, lowest);
    let (mut basin, mut todo) = (vec![false; n], vec![lowest]);
    basin[lowest] = true;
    while let Some(i) = todo.pop() {
        for &j in w.mesh.cells().around(i).1 {
            if !basin[j as usize] && w.surface_z(j as usize) < level {
                basin[j as usize] = true;
                todo.push(j as usize);
            }
        }
    }
    ((0..n).filter(|&i| basin[i]).collect(), lowest)
}

/// The cells of `cells` whose ground lies wholly under the level of their liquid: every sample of the terrain in them
/// under it, so they hold no land (laws.md 1.2: a cell with land in it faces the air with two surfaces and does not mix
/// as one with its body).
fn wholly_under(w: &World, cells: &[usize]) -> Vec<usize> {
    let (s, leaves) = (w.terrain_samples(), w.map.leaves());
    cells
        .iter()
        .copied()
        .filter(|&i| leaves[i].split(pcore::space::terrain::SAMPLE_DEPTH).all(|f| s.h[s.index(&f)] < liquid_top(w, i)))
        .collect()
}

/// The low basin of each air block mixes its heat in a month (laws.md 1.2): an island's low basin (one block) with
/// every other cell warmed by 3 K ends a liquid step with its surface at one temperature, within a millikelvin, over
/// most of its cells that hold no land (those off their plateaus, with no cover, the same phases). Matter and energy
/// are kept.
#[test]
fn a_blocks_low_basin_mixes_its_heat_in_a_month() {
    let mut w = worldgen::testkit::small_world();
    let cells = wholly_under(&w, &basin_under(&w, liquid_top).0);
    for &i in cells.iter().step_by(2) {
        let t = w.t_ground(i) + 3.0;
        hold_ground(&mut w, i, t);
    }
    pcore::flow::state(&mut w, true);
    let books = Books::now(&w);
    pcore::flow::liquid(&mut w, LIQUID_STEP);
    books.assert_within(&w, 1e-9, 1e-9);
    let mut t: Vec<f64> = cells.iter().map(|&i| w.t_surface_last(i)).collect();
    t.sort_by(f64::total_cmp);
    let mid = t[t.len() / 2];
    let one = t.iter().filter(|&&x| (x - mid).abs() < 1e-3).count();
    assert!(one > 3 * t.len() / 4, "{one} of {} cells at {mid} K: {t:?}", t.len());
}

/// The low basin under one air node takes up a gas as one liquid (laws.md 1.5): with none of it dissolved, after a
/// liquid step its cells under that node that mix as one each hold the same share of their liquid (most of the cells of
/// the node's basin that hold no land), so a cell of little liquid does not reach balance before a deep one. Matter and
/// energy are kept.
#[test]
fn the_low_basin_under_one_air_node_takes_up_gas_as_one_liquid() {
    let (_, init) = worldgen::chemistry0();
    let mut w = worldgen::testkit::small_world();
    w.cfg.dissolve = 1.0;
    let (n, c) = (w.mesh.cells().n(), &w.chem);
    let k = init
        .air
        .iter()
        .map(|p| p.0)
        .filter(|&k| c.subs[k].boil < 250.0)
        .max_by(|&a, &b| c.subs[a].solubility.total_cmp(&c.subs[b].solubility))
        .unwrap();
    let basin = basin_under(&w, liquid_top).0;
    let cells = wholly_under(&w, &basin);
    let j = (0..w.mesh.level(AIR).n()).max_by_key(|&j| cells.iter().filter(|&&i| w.mesh.up(i, 0, AIR) == j).count()).unwrap();
    let under: Vec<usize> = cells.iter().copied().filter(|&i| w.mesh.up(i, 0, AIR) == j).collect();
    assert!(under.len() > 4, "{} cells of the basin under one node", under.len());
    // None dissolved anywhere: the liquid that runs into the basin brings none.
    for i in 0..n {
        set_amount(&mut w, Node::ground(i), k, 0.0);
        set_amount(&mut w, Node::new(Class::Deep, i), k, 0.0);
    }
    pcore::flow::state(&mut w, true);
    let books = Books::now(&w);
    pcore::flow::liquid(&mut w, DT);
    books.assert_within(&w, 1e-9, 1e-9);
    // Each cell's liquid, mol, as Flow counts it (`flow::liquid_share`).
    let liquid: Vec<f64> = under
        .iter()
        .map(|&i| {
            let (t, plateau) = w.thaw_node_last(i);
            (0..w.chem.ns()).map(|q| w.g(q, i) * pcore::flow::liquid_share(&w, q, i, t, plateau)).sum()
        })
        .collect();
    let mut share: Vec<f64> = under.iter().zip(&liquid).map(|(&i, &l)| w.store.amounts(Class::Ground)[k * n + i] / l).collect();
    share.sort_by(f64::total_cmp);
    let mid = share[share.len() / 2];
    let one = share.iter().filter(|&&x| (x / mid - 1.0).abs() < 1e-9).count();
    assert!(mid > 0.0 && one > share.len() / 2, "{one} of {} cells at {mid:e} per mol: {share:?}", share.len());
}

/// Under the low basin the loose ground's pores are full and the bed's store is not drained: over a year of Flow no
/// liquid sinks into, flows through or comes up from the stores of its cells that hold no land (all their ground under
/// its liquid, their mean a metre under its level), while the stores of the land take rain and drain.
#[test]
fn nothing_sinks_or_seeps_under_the_low_basin() {
    let mut w = worldgen::testkit::small_world();
    let cells = wholly_under(&w, &basin_under(&w, |w, i| liquid_top(w, i) - 1.0).0);
    assert!(!cells.is_empty(), "no cell all under the basin");
    let land: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect();
    let (under, on_land) =
        (cells.iter().map(|&i| store_m3(&w, i)).collect::<Vec<f64>>(), land.iter().map(|&i| store_m3(&w, i)).collect::<Vec<f64>>());
    for _ in 0..12 {
        worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
    }
    assert!(cells.iter().zip(&under).all(|(&i, &v)| store_m3(&w, i) == v), "a store under the basin changed");
    assert!(land.iter().zip(&on_land).any(|(&i, &v)| store_m3(&w, i) != v), "no store on the land changed");
}

/// Moving liquid wears its bed only with the work its load leaves free (the cover effect, Sklar and Dietrich 2004).
/// Once rain runs off (the pores of the land are full after three months), the land under its loose ground keeps its
/// bed in the next liquid step; stripped of its loose solids (at the temperature it had), over a full store, it breaks
/// bonded ground at each of the next eight.
#[test]
fn liquid_wears_its_bed_with_the_work_its_load_leaves_free() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..3).for_each(|_| pcore::step(&mut w));
    let n = w.mesh.cells().n();
    let land: Vec<usize> = (0..n).filter(|&i| w.surface_z(i) > 0.0).collect();
    let bed = |w: &World| land.iter().map(|&i| (0..w.chem.ns()).map(|k| w.store.amounts(Class::Bed)[k * n + i]).sum::<f64>()).sum::<f64>();
    let mut covered = w.clone();
    flow_step(&mut covered, LIQUID_STEP);
    assert_eq!(bed(&covered), bed(&w), "the land under its loose ground wore its bed");
    for &i in &land {
        let t = w.t_ground(i);
        let solids: Vec<usize> = (0..w.chem.ns()).filter(|&k| w.chem.phase(k, t) == Phase::Solid).collect();
        solids.into_iter().for_each(|k| set_amount(&mut w, Node::ground(i), k, 0.0));
        hold_ground(&mut w, i, t);
        // A full store under it, so the rain runs off rather than sinking.
        let full = w.cfg.phys.bed_porosity * w.cfg.phys.bed_depth * w.mesh.cells().area()[i] / w.chem.molar_volume(LIQUID, Phase::Liquid);
        set_amount(&mut w, Node::new(Class::Deep, i), LIQUID, full);
        let warm = full * (w.chem.subs[LIQUID].cp * t + w.chem.subs[LIQUID].lf);
        set_heat(&mut w, Node::new(Class::Deep, i), warm);
    }
    for step in 0..8 {
        let before = bed(&w);
        flow_step(&mut w, LIQUID_STEP);
        assert!(bed(&w) < before, "step {step}: the bed on bare land kept {} of {before} mol", bed(&w));
    }
}
