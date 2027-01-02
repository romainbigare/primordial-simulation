//! What records of situated bodies take from the cells and fetch in a month, on its way from the chunk that finds it to
//! the record that lives by it (`body`): the plans of the month and the visitors they send to the cells, and the chunks'
//! outbox. None of it is saved: it is made anew each month.

use super::holding::SORTS;
use super::{Holding, Life, NP};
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

/// What a record is given of the holding at its place `at` (`body::pile`): of each sort, the share of what is left of it
/// when its turn comes, in the order of the records.
#[derive(Debug)]
pub(crate) struct Grant {
    pub(crate) id: u64,
    pub(crate) at: [f64; 2],
    pub(crate) share: [f64; SORTS],
}

/// What the chunks of a pass wrote for the records: what they took, the liquid they fetched from far cells (the cell
/// it is taken from, the cell it is carried to, mol; `contract::fetched`), and what they lay down, for the landing to set
/// down (the cell it comes from, the holding at the place it is to lie, not yet numbered); and of each record with no
/// adult that was given something, its number and that of who gave it the most (`body::care`), for the landing.
#[derive(Debug, Default)]
pub struct Outbox {
    pub takes: Vec<Take>,
    pub fetch: Vec<(usize, usize, f64)>,
    pub(crate) laid: Vec<(usize, Holding)>,
    pub(crate) fed: Vec<(u64, u64)>,
}

impl Outbox {
    pub(crate) fn append(&mut self, other: &mut Outbox) {
        self.takes.append(&mut other.takes);
        self.fetch.append(&mut other.fetch);
        self.laid.append(&mut other.laid);
        self.fed.append(&mut other.fed);
    }
}

/// The plans of a month (`body::plan`): one a record, in the order of the cells and their records, and the visitors of each
/// cell and what its records are given of its holdings, in that order.
#[derive(Debug, Default)]
pub struct Gather {
    pub(crate) plans: Vec<Plan>,
    pub(crate) visitors: Vec<Vec<Visitor>>,
    pub(crate) grants: Vec<Vec<Grant>>,
}

impl Gather {
    /// The records that come to gather in cell `i`.
    pub(crate) fn visitors(&self, i: usize) -> &[Visitor] {
        self.visitors.get(i).map_or(&[], |v| v)
    }
    /// What the records of cell `i` are given of its holdings.
    pub(crate) fn grants(&self, i: usize) -> &[Grant] {
        self.grants.get(i).map_or(&[], |v| v)
    }
}

impl Life {
    /// The plans of the month under way (`body::plan`).
    pub fn plans(&self) -> &[Plan] {
        &self.gather.plans
    }
}
