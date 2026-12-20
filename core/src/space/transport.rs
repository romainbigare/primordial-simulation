//! Monthly potential movement of loose ground by the low wind. This is a capacity, not a transfer of matter.

use crate::{chem::Phase, cover::Parts, units::R_GAS, World};
use serde::{Deserialize, Serialize};

/// Representative diameter of the mobile coarse particles, m (Bagnold 1941).
const PARTICLE_M: f64 = 0.00025;
/// Threshold coefficient for dry loose particles (Bagnold 1941).
const THRESHOLD: f64 = 0.1;
/// Bagnold's transport coefficient for a broadly graded bed.
const TRANSPORT: f64 = 1.8;
/// Fraction of the mean low wind used as friction speed; a neutral logarithmic profile with z/z0 about 10,000.
const DRAG: f64 = 0.4 / 9.210340371976184;
/// Root-available liquid below which loose ground is considered dry for this capacity screen.
const DRY_ROOTS: f64 = 0.2;
/// Consecutive dry months before the deeper store is considered persistently dry.
const DRY_MONTHS: u32 = 3;

/// Potential transport integrated since it was last consumed; dry months survive a build.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Drift {
    /// Net potential solid volume per width, m² [east, south].
    pub vector_m2: [f64; 2],
    /// Sum of the magnitudes before opposing winds cancel, m².
    pub gross_m2: f64,
    /// Doubled-angle sum of potential, m², retaining the axis under reversed winds.
    pub axis_m2: [f64; 2],
    /// Consecutive months meeting the dry-ground screen.
    pub dry_months: u32,
}

/// Instantaneous capacity and whether the cell meets the dry-ground screen.
#[derive(Clone, Copy, Debug, Default)]
pub struct Potential {
    /// Potential solid volume per width over one month, m² [east, south].
    pub vector_m2: [f64; 2],
    /// Potential before opposing winds cancel, m².
    pub gross_m2: f64,
    /// Doubled-angle sum of potential, m².
    pub axis_m2: [f64; 2],
    /// Whether the current land and liquid permit a dry month.
    pub dry: bool,
}

/// Potential of a dry bed over `seconds`, m² per width. Winds below threshold produce none.
fn capacity(speed: f64, air: f64, particle: f64, gravity: f64, seconds: f64) -> f64 {
    if air <= 0.0 || particle <= air || gravity <= 0.0 {
        return 0.0;
    }
    let u = speed * DRAG;
    let threshold = THRESHOLD * ((particle - air) * gravity * PARTICLE_M / air).sqrt();
    if u <= threshold {
        return 0.0;
    }
    TRANSPORT * air / (particle * gravity) * u * (u * u - threshold * threshold) * seconds
}

/// The density of loose solids that support the ground, kg/m³; none if there are none.
fn particle_density(w: &World, i: usize) -> f64 {
    let (mut mass, mut volume) = (0.0, 0.0);
    for k in 0..w.chem.ns() {
        if w.holds_up(k) {
            let amount = w.g(k, i).max(0.0);
            mass += amount * w.chem.subs[k].molar_mass;
            volume += amount * w.chem.molar_volume(k, Phase::Solid);
        }
    }
    if volume > 0.0 {
        mass / volume
    } else {
        0.0
    }
}

/// Density of the model's gases at the ground, kg/m³, from their partial pressures and air temperature.
fn air_density(w: &World, i: usize, j: usize) -> f64 {
    let t = w.t_air(j).max(1.0);
    (0..w.chem.ns()).filter_map(|k| w.near_ground(i, k).map(|p| p * w.chem.subs[k].molar_mass / (R_GAS * t))).sum()
}

/// One month's potential from the current snapshot, without consuming or changing the accumulated forcing.
/// A saved snapshot has no Flow scratch; its clone rebuilds that state before measuring.
pub fn estimate(w: &World) -> Vec<Potential> {
    let cells: Vec<usize> = (0..w.mesh.cells().n()).collect();
    if crate::flow::means(w, &cells).is_none() {
        let mut copy = w.clone();
        crate::flow::state(&mut copy, true);
        return estimate_ready(&copy, &cells);
    }
    estimate_ready(w, &cells)
}

fn estimate_ready(w: &World, cells: &[usize]) -> Vec<Potential> {
    let Some(means) = crate::flow::means(w, cells) else { return vec![Potential::default(); cells.len()] };
    let lands = crate::contract::lands(w);
    let parts = Parts::of(&w.chem);
    let seconds = w.cfg.calendar().month as f64;
    cells
        .iter()
        .map(|&i| {
            let m = means[i];
            let land = lands[i];
            let area = w.mesh.cells().area()[i];
            let filled = crate::inside::land_filled(w, i).unwrap_or(m.pore / m.pores.max(1e-9));
            let dry = land > 0.0 && m.pores > 0.0 && w.pores(i).available(filled) < DRY_ROOTS;
            if !dry {
                return Potential { dry, ..Potential::default() };
            }
            let j = w.mesh.up(i, 0, crate::AIR);
            let caught = parts
                .as_ref()
                .and_then(|p| w.life.cells.get(i).map(|c| c.cover.stand(&w.chem, &w.cfg.phys, p, land).caught))
                .unwrap_or(0.0);
            let shelter = (1.0 - caught).clamp(0.0, 1.0) * (1.0 - crate::inside::saturated_share(w, i)).clamp(0.0, 1.0);
            let share = shelter * w.soil[i].texture.coarse.clamp(0.0, 1.0) * (land / area).clamp(0.0, 1.0);
            let air = air_density(w, i, j);
            let particle = particle_density(w, i);
            let fallback = w.low_wind.get(j).map_or([0.0; 2], |v| v.map(f64::from));
            let winds = &w.scratch.transport_wind;
            let count = winds.len().max(1);
            let mut result = Potential { dry, ..Potential::default() };
            for day in 0..count {
                let wind = if winds.is_empty() { fallback } else { winds[day].get(j).copied().unwrap_or([0.0; 2]) };
                let speed = wind[0].hypot(wind[1]);
                if speed == 0.0 {
                    continue;
                }
                let q = capacity(speed, air, particle, w.cfg.gravity, seconds / count as f64) * share;
                let x = wind[0] / speed;
                let y = wind[1] / speed;
                result.vector_m2[0] += q * x;
                result.vector_m2[1] += q * y;
                result.gross_m2 += q;
                result.axis_m2[0] += q * (x * x - y * y);
                result.axis_m2[1] += q * (2.0 * x * y);
            }
            result
        })
        .collect()
}

/// Accumulate one month after Flow and life have recorded that month's wind and wet ground.
pub fn observe(w: &mut World) {
    if w.map.wrap {
        return;
    }
    w.relief.gust.clear();
    if let Some(latest) = w.scratch.transport_wind.last() {
        w.relief.gust.extend(latest.iter().map(|v| v.map(|x| x as f32)));
    }
    let cells: Vec<usize> = (0..w.mesh.cells().n()).collect();
    let now = estimate_ready(w, &cells);
    w.relief.drift.resize_with(now.len(), Drift::default);
    for (d, p) in w.relief.drift.iter_mut().zip(now) {
        d.dry_months = if p.dry { d.dry_months.saturating_add(1) } else { 0 };
        if d.dry_months >= DRY_MONTHS {
            d.vector_m2[0] += p.vector_m2[0];
            d.vector_m2[1] += p.vector_m2[1];
            d.gross_m2 += p.gross_m2;
            d.axis_m2[0] += p.axis_m2[0];
            d.axis_m2[1] += p.axis_m2[1];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn threshold_stops_motion() {
        assert_eq!(capacity(0.0, 1.2, 2650.0, 9.81, 1.0), 0.0);
        assert_eq!(capacity(1.0, 1.2, 2650.0, 9.81, 1.0), 0.0);
        assert!(capacity(15.0, 1.2, 2650.0, 9.81, 1.0) > 0.0);
    }
}
