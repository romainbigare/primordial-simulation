//! The cells' table following the world's samples built anew (a build, a reshape, an undo), as an entry of a job of the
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
/// Its stages are known as it is made: the table's, and those of the work on the shore (`TableWork::stages`, as many for
/// every version of the samples), which it drops where the table is of the version now.
pub(crate) fn follow<S: 'static>(l: &Live) -> Entry<S, Live> {
    let shore = TableWork::stages(&l.world.map);
    Entry::later(
        move |_, l: &mut Live| {
            let entries = vec![
                Entry::stage("table", |work: &mut Option<TableWork>, l: &mut Live| *work = l.following()),
                Entry::later(
                    |work: &mut Option<TableWork>, _: &mut Live| work.take(),
                    move |_| shore,
                    cells,
                    |_, _, l: &mut Live| l.followed(),
                ),
            ];
            Some(Following(Seq::new(None, entries, l)))
        },
        move |_| 1 + shore,
        same,
        |_, _, _| {},
    )
}
