//! Controlled air and ground experiments for rain and moisture transport.

use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::units::DAY;
use pcore::World;
use worldgen::testkit::{hold_ground, set_amount, Books, LIQUID, ROCK};

/// Sixteen 2 km squares resolve a ridge with several air nodes on each side.
const SIDE: usize = 16;
/// The ridge rises this far over the level surrounding plain, m.
const RIDGE_M: f64 = 1200.0;
/// One day allows condensation and transport without a long-running integration test.
const STEP: f64 = DAY;

/// Make a level plain or symmetric ridge of uniform booked bed material. Its solid volume sets each
/// cell’s height; temperature is restored after the edit.
fn ground(w: &mut World, ridge: bool) {
    let cells = w.mesh.cells();
    let area = cells.area().to_vec();
    let centre = cells.centre().to_vec();
    let base = 100.0;
    let width = w.map.w as f64 * w.map.side;
    let volume = w.chem.molar_volume(ROCK, Phase::Solid);
    for i in 0..area.len() {
        let x = centre[i][0] / width;
        let hill = if ridge { RIDGE_M * (1.0 - (2.0 * x - 1.0).abs()) } else { 0.0 };
        for k in 0..w.chem.ns() {
            set_amount(w, Node::new(Class::Ground, i), k, 0.0);
            set_amount(w, Node::new(Class::Bed, i), k, 0.0);
        }
        let rock = (base + hill - w.base_z) * area[i] / volume;
        set_amount(w, Node::new(Class::Bed, i), ROCK, rock);
        hold_ground(w, i, WARM_K);
        w.level_inside(i);
    }
    pcore::flow::refresh(w);
}

/// Remove the liquid substance from every physical store; edits are booked before the test's ledger starts.
fn remove_liquid(w: &mut World) {
    let ns = w.chem.ns();
    for class in [Class::Ground, Class::Deep, Class::Bed, Class::Air, Class::Aside] {
        let count = w.store.amounts(class).len() / ns;
        for i in 0..count {
            set_amount(w, Node::new(class, i), LIQUID, 0.0);
        }
    }
    for class in [Class::Air, Class::Aside, Class::Deep] {
        let count = w.store.heat(class).len();
        let stride = w.store.amounts(class).len() / ns;
        for i in 0..count {
            let capacity: f64 = (0..ns).map(|k| w.store.amounts(class)[k * stride + i] * w.chem.subs[k].cp).sum();
            worldgen::testkit::set_heat(w, Node::new(class, i), WARM_K * capacity);
        }
    }
    w.rain.fill(0.0);
}

/// Neither a ridge nor a plain can rain or create the liquid when both ground and air start without it.
#[test]
fn dry_ground_and_air_cannot_make_rain() {
    for ridge in [false, true] {
        let mut w = worldgen::testkit::squares(1, SIDE, SIDE);
        w.planet = None;
        remove_liquid(&mut w);
        ground(&mut w, ridge);
        pcore::flow::state(&mut w, true);
        let books = Books::now(&w);
        pcore::flow::air(&mut w, STEP);
        for class in [Class::Ground, Class::Deep, Class::Bed, Class::Air, Class::Aside] {
            let amount = w.store.amounts(class);
            let count = amount.len() / w.chem.ns();
            let total: f64 = amount[LIQUID * count..(LIQUID + 1) * count].iter().sum();
            assert_eq!(total, 0.0, "liquid appeared in {class:?}, ridge {ridge}");
        }
        assert!(w.rain.iter().all(|&r| r == 0.0), "rain from dry air, ridge {ridge}");
        books.assert_kept(&w, 1e-9);
    }
}

/// A small imposed warmth gradient, K/m: its mirrored sign reverses the actual overturning, not just the slope lift.
const WARMTH_GRAD: f64 = 1e-5;
/// The common ground and mean air temperature, K, before the small east–west contrast.
const WARM_K: f64 = 298.0;

struct Observation {
    rain_west: f64,
    rain_east: f64,
    cross_mol: f64,
    wind: f64,
    rain: f64,
    vapour_before: f64,
}

/// A closed plain or ridge under mirrored initial warmth gradients, with uniform gas composition and
/// equal starting pressure. Eddies are disabled; the domain has independent air blocks.
fn humid_step(ridge: bool, direction: f64, humidity: f64, side: usize) -> Observation {
    let mut w = worldgen::testkit::squares(1, side, side);
    w.planet = None;
    w.cfg.rotation = 0.0;
    w.cfg.mix = 0.0;
    w.cfg.phys.eddy_speed = 0.0;
    w.cfg.evap = 0.0;
    let air = w.mesh.level(pcore::AIR);
    let (na, ns) = (air.n(), w.chem.ns());
    let air_area = air.area().to_vec();
    let air_centre = air.centre().to_vec();
    assert!(na >= 4, "the control needs distinct air nodes on both sides");
    remove_liquid(&mut w);
    ground(&mut w, ridge);
    let width = w.map.w as f64 * w.map.side;
    let cells = w.mesh.cells();
    let mut mean_height = vec![0.0; na];
    for (i, &j) in cells.parent().iter().enumerate() {
        mean_height[j as usize] += w.ground_z(i) * cells.area()[i] / air_area[j as usize];
    }
    for (j, &a) in air_area.iter().enumerate() {
        let t = WARM_K + direction * WARMTH_GRAD * (air_centre[j][0] - 0.5 * width);
        // Equal initial ideal-gas pressure despite differing column depths and temperatures.
        let scale = (w.cfg.air_top_m - mean_height[j]) / w.cfg.air_top_m * WARM_K / t;
        let dry = 350_000.0 * a * scale;
        for k in 0..ns {
            set_amount(&mut w, Node::air(j), k, 0.0);
        }
        set_amount(&mut w, Node::air(j), worldgen::testkit::FIX_GAS, dry * 0.79);
        set_amount(&mut w, Node::air(j), worldgen::testkit::OX, dry * 0.21);
        set_amount(&mut w, Node::air(j), LIQUID, dry * humidity);
        let capacity = (0..ns).map(|k| w.store.amounts(Class::Air)[k * na + j] * w.chem.subs[k].cp).sum::<f64>();
        worldgen::testkit::set_heat(&mut w, Node::air(j), t * capacity);
    }
    let centres = w.mesh.cells().centre().to_vec();
    for (i, centre) in centres.iter().enumerate() {
        hold_ground(&mut w, i, WARM_K + direction * WARMTH_GRAD * (centre[0] - 0.5 * width));
    }
    pcore::flow::refresh(&mut w);
    pcore::flow::state(&mut w, true);
    w.scratch.air_observation = Some(pcore::flow::AirObservation::new(LIQUID));
    let before: f64 = w.store.amounts(Class::Air)[LIQUID * na..(LIQUID + 1) * na].iter().sum();
    let books = Books::now(&w);
    pcore::flow::air(&mut w, STEP);
    let record = &w.scratch.air_observation.as_ref().unwrap().steps[0];
    let mut west = 0.0;
    let mut east = 0.0;
    for (i, &rain) in record.rain.iter().enumerate() {
        if centres[i][0] < 0.5 * width {
            west += rain;
        } else {
            east += rain;
        }
    }
    let mut cross = 0.0;
    for ((&a, &b), &mol) in record.a.iter().zip(&record.b).zip(&record.mol) {
        let (x, y) = (air_centre[a as usize][0], air_centre[b as usize][0]);
        if x < 0.5 * width && y >= 0.5 * width {
            cross += mol;
        }
        if y < 0.5 * width && x >= 0.5 * width {
            cross -= mol;
        }
    }
    let winds = &record.lift_wind[0];
    let wind = winds.iter().map(|v| v[0]).sum::<f64>() / winds.len() as f64;
    let rain = record.rain_air.iter().sum();
    books.assert_kept(&w, 1e-9);
    Observation { rain_west: west, rain_east: east, cross_mol: cross, wind, rain, vapour_before: before }
}

/// Mirroring the thermal forcing must reverse the actual lower-air wind and the booked vapour crossing,
/// while the ridge's windward rainfall response is measured against its matching flat control.
#[test]
fn a_ridge_rains_out_the_air_that_crosses_it() {
    let forward = humid_step(true, 1.0, 0.04, SIDE);
    let reverse = humid_step(true, -1.0, 0.04, SIDE);
    let flat_forward = humid_step(false, 1.0, 0.04, SIDE);
    let flat_reverse = humid_step(false, -1.0, 0.04, SIDE);
    for (name, v) in [("ridge east", &forward), ("ridge west", &reverse), ("flat east", &flat_forward), ("flat west", &flat_reverse)] {
        assert!(v.rain > 0.0 && v.rain <= v.vapour_before, "rain must come from the available vapour: {name}");
    }
    assert!(forward.wind * reverse.wind < 0.0, "the representative wind did not reverse");
    assert!(forward.cross_mol * reverse.cross_mol < 0.0, "the booked vapour transport did not reverse");
    let east_response = (forward.rain_west - forward.rain_east) - (flat_forward.rain_west - flat_forward.rain_east);
    let west_response = (reverse.rain_east - reverse.rain_west) - (flat_reverse.rain_east - flat_reverse.rain_west);
    assert!(
        east_response > 0.0 && west_response > 0.0,
        "the windward response must follow the actual reversal: {east_response} {west_response}"
    );
}
