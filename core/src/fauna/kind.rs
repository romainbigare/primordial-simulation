//! What members alike are to the laws of a body (laws.md 3b): their genes, the starting kind they descend from, and
//! their `Rates`, the numbers two sets of bodies differ by. The formulas are one for both.

use super::{NG, N_WHOLE};
use crate::params::Physics;

/// The numbers of a body's laws that differ between the takers of the cells and the situated bodies (`life::situated`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rates {
    /// Upkeep of a `STRENGTH` gene of 1, J per kg^`upkeep_exp` per day at `t_cat` (`Physics::c_strength`)
    pub strength: f64,
    /// Upkeep of the gut's capacity, a share of the fuel it could free (`Physics::c_capacity`)
    pub capacity: f64,
    /// The share of the field line (`Physics::c_field`) a free-living body burns
    pub field: f64,
    /// The share of the intake line (`Physics::c_intake`) a gut takes up
    pub intake: f64,
    /// Most fuel stored, kg per kg of living mass
    pub store_most: f64,
    /// The share of the building cap a body builds at
    pub build: f64,
    /// Under this many members their count is whole and changes by draws
    pub whole: f64,
}

impl Rates {
    /// The takers of the cells: the numbers of `Physics`, the whole of the field line, of the intake line and of the
    /// building cap.
    pub fn animals(ph: &Physics) -> Rates {
        Rates {
            strength: ph.c_strength,
            capacity: ph.c_capacity,
            field: 1.0,
            intake: 1.0,
            store_most: ph.store_most,
            build: 1.0,
            whole: N_WHOLE,
        }
    }
    /// Situated bodies: their strength and their gut are inside their measured resting rate, so they cost no more; their
    /// share of the field line and of the intake line, their store and their pace of building are their own; their count is whole at any size.
    pub fn situated(ph: &Physics) -> Rates {
        Rates {
            strength: 0.0,
            capacity: 0.0,
            field: ph.situated_field,
            intake: ph.situated_intake,
            store_most: ph.situated_store,
            build: ph.situated_build,
            whole: f64::INFINITY,
        }
    }
}

/// Members alike to the laws: their genes, the starting kind they descend from (`Fauna::root`) and their rates.
#[derive(Clone, Copy, Debug)]
pub struct Kind {
    pub genes: [f32; NG],
    pub root: u32,
    pub rates: Rates,
}
