//! What the tests of this file share.

use pcore::change::Reactor;
use pcore::chem::{Chemistry, Phase};
use worldgen::testkit::{ABSORBER, AIR_COLUMN, DISSOLVED, FIX_GAS, LIQUID, OX, ROCK};

/// The default world's settings (its year: a reaction too slow to matter over it is frozen).
pub(crate) fn cfg() -> pcore::Config {
    pcore::Config::default()
}

/// Moles of liquid in 1 m³ of it.
pub(crate) const MOL_PER_M3: f64 = 1000.0 / 0.018;

/// The starting air over 1 m², with `ppm` of the heat-absorbing gas, mol.
pub(crate) fn air_over_m2(chem: &Chemistry, ppm: f64) -> Vec<f64> {
    let mut gas = vec![0.0; chem.ns()];
    (gas[FIX_GAS], gas[OX], gas[ABSORBER]) = (0.78 * AIR_COLUMN, 0.21 * AIR_COLUMN, ppm * 1e-6 * AIR_COLUMN);
    gas
}

/// 1 m² of a liquid column `depth` m deep over the rock of the start's loose ground (a tenth of 1 m by volume: the rate
/// goes with it, Law 2's contact), with the air over it at `ppm` of the heat-absorbing gas.
pub(crate) fn column(chem: &Chemistry, depth: f64, ppm: f64) -> (Vec<f64>, Vec<f64>) {
    let mut n = vec![0.0; chem.ns()];
    n[LIQUID] = depth * MOL_PER_M3;
    n[ROCK] = 0.1 / chem.molar_volume(ROCK, Phase::Solid);
    (n, air_over_m2(chem, ppm))
}

/// The dissolved mineral the chemistry holds per m² at balance: `depth` m of liquid, `ppm` of the gas, `t` K.
pub(crate) fn at_balance(chem: &Chemistry, depth: f64, ppm: f64, t: f64) -> f64 {
    let (mut n, gas) = column(chem, depth, ppm);
    let set = Reactor::new(chem, &cfg()).balance(chem, &mut n, &gas, t).expect("a balance");
    set.iter().find(|p| p.0 == DISSOLVED).map_or(0.0, |p| p.1)
}
