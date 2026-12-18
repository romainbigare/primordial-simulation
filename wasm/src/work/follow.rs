//! The parts of a job of the shell (`seq::Sequence`) that make the cells' table follow the world's samples built anew
//! (`Live::follow` in stages): a stage ("table") that finds the table again where they were and begins the work on its
//! shore (`begin`, `Live::following`), the work's stages (`left`, `step`, `view::TableWork`), and its end (`end`,
//! `Live::followed`). A job that holds them keeps the work (`Follows`).

use super::seq::{self, Left};
use crate::Live;
use pcore::job::Job;
use view::TableWork;

/// A job of the shell that makes the cells' table follow: where it keeps the work under way.
pub(crate) trait Follows {
    fn work(&mut self) -> &mut Option<TableWork>;
    fn work_held(&self) -> Option<&TableWork>;
}

/// Begin the work, where the world built its samples anew since the table was found.
pub(crate) fn begin<J: Follows>(j: &mut J, l: &mut Live) {
    *j.work() = l.following();
}

/// How far the work is.
pub(crate) fn left<J: Follows>(j: &J) -> Left {
    seq::left(j.work_held())
}

/// Run the work's next stage on the table.
pub(crate) fn step<J: Follows>(j: &mut J, l: &mut Live) {
    if let Some(work) = j.work().as_mut() {
        work.step(&mut l.cells);
    }
}

/// End the work, where there was one: the table is of the samples now.
pub(crate) fn end<J: Follows>(j: &mut J, l: &mut Live) {
    if j.work().take().is_some() {
        l.followed();
    }
}
