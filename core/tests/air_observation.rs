//! Observed transfers are the booked air amounts and do not alter the law.

use pcore::flow::AirObservation;
use pcore::store::Class;
use pcore::units::DAY;
use worldgen::testkit::LIQUID;

#[test]
fn observed_air_transfers_close_and_leave_the_world_unchanged() {
    let mut observed = worldgen::testkit::small_world();
    pcore::flow::state(&mut observed, true);
    let mut plain = observed.clone();
    let na = observed.mesh.level(pcore::AIR).n();
    let air = |w: &pcore::World| w.store.amounts(Class::Air)[LIQUID * na..(LIQUID + 1) * na].iter().sum::<f64>();
    let before = air(&observed);
    observed.scratch.air_observation = Some(AirObservation::new(LIQUID));
    pcore::flow::air(&mut observed, 3.0 * DAY);
    pcore::flow::air(&mut plain, 3.0 * DAY);
    let step = &observed.scratch.air_observation.as_ref().unwrap().steps[0];
    let net = step.evap.iter().sum::<f64>() - step.rain.iter().sum::<f64>() + step.outside_mol.iter().sum::<f64>();
    let change = air(&observed) - before;
    assert!((change - net).abs() <= before.abs() * 1e-10, "air change {change:e}, booked net {net:e}");
    assert_eq!(observed.store.amounts(Class::Air), plain.store.amounts(Class::Air));
    assert_eq!(observed.store.heat(Class::Air), plain.store.heat(Class::Air));
    assert_eq!(step.daily_weather.len(), 3);
}

/// A three-day step holds its first draw for two days, then uses day three for only the remaining day.
#[test]
fn reduced_weather_keeps_the_last_odd_day() {
    use pcore::{job::Job, space::terrain::Shape};
    use worldgen::terrain::{banded, island};

    let mut job = worldgen::island::NewIsland::on(1, island(8, 8).reduced(), Shape::Highlands, banded((20.0, 65.0)), true);
    job.run(&mut ());
    let mut w = job.world();
    pcore::flow::state(&mut w, true);
    w.scratch.air_observation = Some(AirObservation::new(LIQUID));
    pcore::flow::air(&mut w, 3.0 * DAY);
    let wind = &w.scratch.air_observation.as_ref().unwrap().steps[0].daily_weather;
    assert_eq!(wind.len(), 3);
    assert_eq!(wind[0], wind[1]);
    assert_ne!(wind[1], wind[2]);
}
