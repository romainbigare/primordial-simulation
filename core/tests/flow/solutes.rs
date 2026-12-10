//! Dissolved solids and minerals in the liquid.

use crate::support::DT;
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::units::DAY;
use pcore::{World, AIR};
use worldgen::testkit::{ground_of, hold_ground, set_amount, DISSOLVED, LIQUID};

/// How far below its lowest neighbour the pit of the evaporation test is dug, m.
const PIT_M: f64 = 10.0;

/// The dissolved mineral stays where it is when its liquid evaporates (it is no gas): liquid in the pores of warm ground in
/// dry air, in a pit dug in dry land that holds no part of a body of standing liquid, among dry land that holds none
/// either (lower than all its neighbours, so nothing runs off it, and no pore liquid flows into it).
#[test]
fn a_dissolved_mineral_stays_when_its_liquid_evaporates() {
    let near = |w: &World, i: usize| {
        Some(w.mesh.cells().around(i).1).filter(|c| c.len() == 8).map(|c| c.iter().map(|&j| w.surface_z(j as usize)).collect::<Vec<f64>>())
    };
    let dry = |w: &World, i: usize| {
        w.store.amounts(Class::Ground)[LIQUID * w.mesh.cells().n() + i] == 0.0 && w.surface_z(i) > 20.0 && !w.in_body(i)
    };
    let among = |w: &World| {
        (0..w.mesh.cells().n())
            .find(|&i| dry(w, i) && near(w, i).is_some() && w.mesh.cells().around(i).1.iter().all(|&j| dry(w, j as usize)))
    };
    let (mut w, i) = worldgen::testkit::island_with(3, among);
    let (n, na, ns) = (w.mesh.cells().n(), w.mesh.level(AIR).n(), w.chem.ns());
    let (area, lowest) = (w.mesh.cells().area()[i], near(&w, i).unwrap().into_iter().fold(f64::INFINITY, f64::min));
    let bed: f64 = (0..ns).map(|k| w.store.amounts(Class::Bed)[k * n + i] * w.chem.molar_volume(k, Phase::Solid)).sum::<f64>() / area;
    let keep = 1.0 - (w.surface_z(i) - lowest + PIT_M) / bed;
    for k in 0..ns {
        let mol = keep * w.store.amounts(Class::Bed)[k * n + i];
        set_amount(&mut w, Node::new(Class::Bed, i), k, mol);
    }
    assert!(near(&w, i).unwrap().iter().all(|&z| z > w.surface_z(i)), "a pit");
    // The liquid fills its pores halfway between the wilting point, under which the air takes none, and field capacity,
    // over which it sinks to the bed's store.
    let soil = w.pores(i);
    let film = (soil.wilt + soil.field) / 2.0 * soil.porosity * ground_of(&w, i).0 * area / w.chem.molar_volume(LIQUID, Phase::Liquid);
    set_amount(&mut w, Node::ground(i), LIQUID, film);
    set_amount(&mut w, Node::ground(i), DISSOLVED, 1e3);
    hold_ground(&mut w, i, 330.0);
    (0..na).for_each(|j| set_amount(&mut w, Node::air(j), LIQUID, 0.0));
    let (liquid0, mineral0) = (w.store.amounts(Class::Ground)[LIQUID * n + i], w.store.amounts(Class::Ground)[DISSOLVED * n + i]);
    for _ in 0..4 {
        worldgen::testkit::flow_step(&mut w, DT);
    }
    assert!(
        w.store.amounts(Class::Ground)[LIQUID * n + i] < 0.99 * liquid0,
        "the liquid did not evaporate: {} of {liquid0}",
        w.store.amounts(Class::Ground)[LIQUID * n + i]
    );
    assert_eq!(w.store.amounts(Class::Ground)[DISSOLVED * n + i], mineral0);
    assert_eq!(w.store.amounts(Class::Air)[DISSOLVED * na..(DISSOLVED + 1) * na].iter().sum::<f64>(), 0.0);
}

/// The diffusivity of a metre of the starting loose ground is the measured one: creep x softness x 1 m = 3e-3 m²/yr
/// (hillslope soil diffusivities are 1e-3 to 1e-2 m²/yr), within a tenth.
#[test]
fn the_starting_ground_creeps_at_a_measured_diffusivity() {
    let w = worldgen::testkit::squares(1, 16, 16);
    let cell = (0..w.mesh.cells().n()).find(|&i| w.surface_z(i) > 0.0).expect("land");
    let (h, _, soft) = ground_of(&w, cell);
    let d = w.cfg.creep * soft * w.days_per_year() as f64 * DAY;
    println!("loose ground {h:.2} m thick, softness {soft:.2}: diffusivity of a metre {d:.2e} m2/yr");
    assert!(h > 0.0, "{h} m of loose ground");
    assert!(d > 2.7e-3 && d < 3.3e-3, "{d} m2/yr");
}
