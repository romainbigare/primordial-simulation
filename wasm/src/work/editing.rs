//! A call of the page whose long part is a job of the core on the live world (a lake, a flood's beginning or end, an
//! undo), as a job of the shell (`Editing`), whose last entry writes the call's answer.

use super::{begin, WORKING};
use crate::Live;
use pcore::edit::Anew;
use pcore::job::{Entry, Job, Seq};
use pcore::World;
use serde_json::Value;

/// A call's work on the live world as a job (`pcore::job::Seq`): its entries in order, the last of which writes the
/// answer the call gives (its state, `Value::Null` till then).
pub(crate) struct Editing(Seq<Value, Live>);

pcore::sequence_job!(Editing, Live);

impl Editing {
    /// The call's answer, as JSON text (`null` before its last entry ran).
    pub(crate) fn text(self) -> String {
        self.0.into_state().to_string()
    }
}

/// The live world, which the core's jobs of a call work on.
pub(crate) fn world<'a>(_: &'a mut Value, l: &'a mut Live) -> &'a mut World {
    &mut l.world
}

/// The ground of the live world `l` read anew where its samples are stale (`World::stale`, `Anew`), as the entries of a
/// call's job: before a flood reads them (`World::begin_course`, `World::join_course`), which then finds nothing to do.
pub(crate) fn anew(l: &mut Live) -> Vec<Entry<Value, Live>> {
    if !l.world.stale() {
        return Vec::new();
    }
    vec![Entry::job(Anew::new(&mut l.world), world, |_, _, _| {})]
}

/// The call whose work is `entries` on the live world `l`: run at once where it is one stage at most (its answer then
/// the call's), else begun as the worker's job (`work::begin`; the call answers `{"work":true}`, and its answer comes
/// from `work_answer` when it ends).
pub(crate) fn answer(l: &mut Live, entries: Vec<Entry<Value, Live>>) -> Value {
    let mut job = Editing(Seq::new(Value::Null, entries, l));
    if job.of() - job.at() <= 1 {
        job.run(l);
        return job.0.into_state();
    }
    begin(job);
    serde_json::from_str(WORKING).expect("JSON")
}
