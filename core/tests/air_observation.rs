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
