//! Optional measurements of the air's booked transfers. These are not part of the world's saved state.

/// Accumulate air-step observations for one substance until the caller drains `steps`.
#[derive(Clone, Debug)]
pub struct AirObservation {
    /// Substance index in the world's chemistry.
    pub substance: usize,
    /// One entry per booked air step, in order.
    pub steps: Vec<AirStep>,
    pub(in crate::flow) aside_up: Vec<f64>,
}

impl AirObservation {
    /// Observe the booked transfers of `substance`.
    pub fn new(substance: usize) -> Self {
        Self { substance, steps: Vec::new(), aside_up: Vec::new() }
    }
}

/// Integrated transfers over one air step. Signed link amounts are net over the step, not gross opposing flows.
#[derive(Clone, Debug)]
pub struct AirStep {
    /// Duration, s.
    pub dt: f64,
    /// Air-node endpoints of each internal link; positive amounts go from `a` to `b`.
    pub a: Vec<u32>,
    pub b: Vec<u32>,
    /// Net selected substance, mol, and sensible heat, J, per internal link (including block mixing).
    pub mol: Vec<f64>,
    pub heat: Vec<f64>,
    /// Outside link node and side (north, south, east, west); positive amounts enter the map.
    pub outside_node: Vec<u32>,
    pub outside_side: Vec<usize>,
    /// Net selected substance, mol, and booked heat including latent enthalpy, J, per outside link.
    pub outside_mol: Vec<f64>,
    pub outside_heat: Vec<f64>,
    /// Selected substance deposited on and evaporated from each ground cell, mol, positive in those directions.
    pub rain: Vec<f64>,
    /// Selected substance removed as rain from each air node, mol. Drift can move it to other ground cells.
    pub rain_air: Vec<f64>,
    pub evap: Vec<f64>,
    /// Low wind at the start of the air step, [east, south] m/s; it excludes daily weather wind.
    pub low_wind: Vec<[f64; 2]>,
    /// Weather wind at the map centre on each equal-duration day, [east, south] m/s.
    pub daily_weather: Vec<[f64; 2]>,
    /// Wind used for slope lift by day and air node, [east, south] m/s.
    pub lift_wind: Vec<Vec<[f64; 2]>>,
    /// Selected substance raised from aside nodes into each air node, mol.
    pub aside_up: Vec<f64>,
}
