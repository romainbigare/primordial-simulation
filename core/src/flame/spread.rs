//! How fast a flame spreads: the speed over the wind and the crowns, and the size of the flame and its scorch.

use super::*;

/// Rothermel's (1972) wind factor φ_w = C U^B (β / β_op)^−E, U in feet a minute and the particles' surface to volume
/// ratio σ in 1/ft: C = `WIND_C` e^(`WIND_C_EXP` σ^`WIND_C_POW`), B = `WIND_B` σ^`WIND_B_POW`, E = `WIND_E`
/// e^(`WIND_E_EXP` σ), β_op = `PACK_OP` σ^`PACK_OP_POW`.
pub(super) const WIND_C: f64 = 7.47;
pub(super) const WIND_C_EXP: f64 = -0.133;
pub(super) const WIND_C_POW: f64 = 0.55;
pub(super) const WIND_B: f64 = 0.02526;
pub(super) const WIND_B_POW: f64 = 0.54;
pub(super) const WIND_E: f64 = 0.715;
pub(super) const WIND_E_EXP: f64 = -3.59e-4;
pub(super) const PACK_OP: f64 = 3.348;
pub(super) const PACK_OP_POW: f64 = -0.8189;
/// Metres in a foot, and seconds in a minute, for Rothermel's fits.
pub(super) const M_PER_FT: f64 = 0.3048;
pub(super) const S_PER_MIN: f64 = 60.0;

/// How many times its speed with no wind a flame through `bed` moves along the unit way `way` [east, south] under the
/// wind `wind`, m/s [east, south]: 1 + φ_w times the share of the wind along the way (none against it; Rothermel 1972,
/// the factor of the wind along the way), φ_w of the wind's speed along it, the particles' σ = 4 / `fine_d` (round
/// fine particles) and the packing of what flames, its bulk density (`Bed::flames` over `Bed::depth`) over the
/// particles' (the frame's density).
pub fn downwind(ph: &crate::Physics, bed: &Bed, wind: [f64; 2], way: [f64; 2]) -> f64 {
    let along = wind[0] * way[0] + wind[1] * way[1];
    if along <= 0.0 || bed.depth(ph) <= 0.0 {
        return 1.0;
    }
    let sigma = 4.0 / ph.fine_d * M_PER_FT;
    let packing = bed.flames() / bed.depth(ph) / bed.particle_rho;
    let c = WIND_C * (WIND_C_EXP * sigma.powf(WIND_C_POW)).exp();
    let (b, e) = (WIND_B * sigma.powf(WIND_B_POW), WIND_E * (WIND_E_EXP * sigma).exp());
    let u = along / M_PER_FT * S_PER_MIN;
    1.0 + c * u.powf(b) * (packing / (PACK_OP * sigma.powf(PACK_OP_POW))).powf(-e)
}

/// Cruz, Alexander and Wakimoto's (2005) speed of an active crown flame: `CROWN_A` U^`CROWN_U` CBD^`CROWN_CBD`
/// e^(`CROWN_M` M) m a minute, U the wind at 10 m in km/h, CBD the canopy's bulk density in kg/m³ and M the moisture of
/// the fine dead fuel on the ground in %.
pub(super) const CROWN_A: f64 = 11.02;
pub(super) const CROWN_U: f64 = 0.90;
pub(super) const CROWN_CBD: f64 = 0.19;
pub(super) const CROWN_M: f64 = -0.17;
/// km/h in a m/s, and % in a share, for their fit.
pub(super) const KMH_PER_M_S: f64 = 3.6;
pub(super) const PERCENT: f64 = 100.0;
/// Van Wagner's (1977) least flow of crown fuel through an active crown flame's front, kg a m² of front a second (3 kg
/// a m² a minute).
pub(super) const CROWN_FLOW: f64 = 0.05;

/// How fast a crown flame, once its crowns are lit, runs through the crowns over `bed` along a way the wind `along` m/s
/// blows (its share along the way), over a flame on the ground beneath that moves `beneath` m/s along it, m/s (none
/// with no crowns): Cruz, Alexander and Wakimoto's (2005) speed R of an active crown flame before the wind (none against
/// it or across it) by the canopy's bulk density (`Bed::canopy`) and the moisture of the remains (`Bed::moist`), where R
/// times the bulk density reaches Van Wagner's (1977) least flow (`CROWN_FLOW`); short of it the crowns torch one by one
/// (a passive crown flame), at R e^(−C), C that product over the least flow (Cruz, Alexander and Wakimoto 2005). The
/// crowns torch as the flame beneath reaches them, so it is never slower than that flame (Van Wagner 1977), in calm air
/// too.
pub fn crown_speed(bed: &Bed, along: f64, beneath: f64) -> Option<f64> {
    if bed.canopy <= 0.0 {
        return None;
    }
    let mut speed = 0.0;
    if along > 0.0 {
        let per_min = CROWN_A * (along * KMH_PER_M_S).powf(CROWN_U) * bed.canopy.powf(CROWN_CBD) * (CROWN_M * bed.moist * PERCENT).exp();
        let active = per_min / S_PER_MIN * bed.canopy / CROWN_FLOW;
        speed = per_min / S_PER_MIN * if active >= 1.0 { 1.0 } else { (-active).exp() };
    }
    Some(speed.max(beneath))
}

/// Byram's (1959) flame: L = `FLAME_K` I^`FLAME_EXP` m, I the intensity in kW a m of front.
pub const FLAME_K: f64 = 0.0775;
pub const FLAME_EXP: f64 = 0.46;
/// Van Wagner's (1973) scorch height: `SCORCH_K` I^`SCORCH_EXP` m, I in kW a m (his 13 burns of 70 to 1,250 kW/m).
pub const SCORCH_K: f64 = 0.1483;
pub const SCORCH_EXP: f64 = 2.0 / 3.0;
/// W in a kW, for the fits in kW a m.
pub const W_PER_KW: f64 = 1e3;
/// Work a cell's bed takes to find, in instructions, for the pool (`par::map_n`).
pub(super) const BED_WORK: usize = 2_000;
