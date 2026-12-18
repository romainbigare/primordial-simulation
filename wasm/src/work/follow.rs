//! The cells' table following the world's samples built anew (`Live::follow` in stages), as an entry of a job of the
//! shell (`follow`): a stage ("table") that finds the table again where they were (`Live::following`), the work on its
//! shore (`view::TableWork`, a job of its own on the table), and its end (`Live::followed`).

use crate::Live;
use pcore::job::{same, Entry, Seq};
use view::{Table, TableWork};

/// The cells' table following the world's samples (the module's doc), as a job.
struct Following(Seq<Option<TableWork>, Live>);

pcore::sequence_job!(Following, Live);

/// The cells' table of the live world, which the work on its shore works on.
fn cells<'a>(_: &'a mut Option<TableWork>, l: &'a mut Live) -> &'a mut Table {
    &mut l.cells
}

/// The table following the world's samples (the module's doc), as an entry of a job of the shell whose state is `S`.
pub(crate) fn follow<S: 'static>() -> Entry<S, Live> {
    Entry::later(
        |_, l: &mut Live| {
            let entries = vec![
                Entry::stage("table", |work: &mut Option<TableWork>, l: &mut Live| *work = l.following()),
                Entry::later(|work: &mut Option<TableWork>, _: &mut Live| work.take(), |_| 0, cells, |_, _, l: &mut Live| l.followed()),
            ];
            Some(Following(Seq::new(None, entries, l)))
        },
        |_| 1,
        same,
        |_, _, _| {},
    )
}
