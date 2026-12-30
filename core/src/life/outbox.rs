//! What records of situated bodies take from the cells and fetch in a month, on its way from the chunk that finds it to
//! the record that lives by it (`body`): the plans of the month and the visitors they send to the cells, and the chunks'
//! outbox. None of it is saved: it is made anew each month.

use super::{Life, NP};
use crate::body::Plan;
use crate::fauna::Visitor;

/// What a record took from one cell in a month: mol of each of life's parts and of that what lay inside cells with walls,
/// the heat that came with it, J, the time a day its adults are out searching there, s (by the share of their days spent
/// there), and the kg of cover and of prey it ate.
#[derive(Debug)]
pub struct Take {
    pub id: u64,
    pub cell: usize,
    pub took: [f64; NP],
    pub walled: [f64; NP],
    pub heat: f64,
    pub searching: f64,
    pub cover_kg: f64,
    pub prey_kg: f64,
}

/// What the chunks of a pass wrote for the records: what they took, and the liquid they fetched from far cells (the cell
/// it is taken from, the cell it is carried to, mol; `contract::fetched`).
#[derive(Debug, Default)]
pub struct Outbox {
    pub takes: Vec<Take>,
    pub fetch: Vec<(usize, usize, f64)>,
}

impl Outbox {
    pub(crate) fn append(&mut self, other: &mut Outbox) {
        self.takes.append(&mut other.takes);
        self.fetch.append(&mut other.fetch);
    }
}

/// The plans of a month (`body::plan`): one a record, in the order of the cells and their records, and the visitors of each
/// cell in that order.
#[derive(Debug, Default)]
pub struct Gather {
    pub(crate) plans: Vec<Plan>,
    pub(crate) visitors: Vec<Vec<Visitor>>,
}

impl Gather {
    /// The records that come to gather in cell `i`.
    pub(crate) fn visitors(&self, i: usize) -> &[Visitor] {
        self.visitors.get(i).map_or(&[], |v| v)
    }
}

impl Life {
    /// The plans of the month under way (`body::plan`).
    pub fn plans(&self) -> &[Plan] {
        &self.gather.plans
    }
}
