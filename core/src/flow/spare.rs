//! Room the passes of Flow keep from step to step (`Spare`): no state, each pass writes all it reads of it first.

/// Room for the rows of passes over every cell, kept so that a step does not ask the allocator for megabytes anew (at
/// 128 x 128 a column of the cells is 128 kB). It holds nothing a pass reads before it writes it.
#[derive(Debug, Default)]
pub(super) struct Spare {
    /// The rows of the state of ground nodes (`land::ground_state`)
    pub(super) state: Vec<f64>,
    /// The rows of the cells' response to the air (`air::cells::Response`)
    pub(super) response: Vec<f64>,
    /// What runs through each of the terrain's samples in the runoff's pass, mol and kg (`runoff::surface`)
    pub(super) samples: Vec<[f64; 2]>,
    /// What each cell picks up in the runoff's pass, a row of the solids then the heat (`runoff::pick_up`)
    pub(super) picked: Vec<f64>,
    /// The pools of the load's key samples, all none between passes (`runoff::load::Pools`)
    pub(super) pools: super::runoff::Pools,
    /// The runoff's moves as the store books them, in columns (`runoff::moves::book_all`)
    pub(super) columns: Vec<f64>,
    /// The ground nodes a booking of liquid moves changes and what they held before it (`liquid::Booked`)
    pub(super) booked: super::liquid::Booked,
}
