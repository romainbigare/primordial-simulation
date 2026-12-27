//! The shell's jobs on its live world that are not edits' (`work`): a new world and a month, each a sequence of
//! entries (`pcore::job::Seq`).

use super::follow::follow;
use crate::edit::{Answer, Settling};
use crate::Live;
use pcore::job::{nothing, same, Entry, Job, Seq};
use pcore::schedule::Month;
use pcore::World;
use worldgen::island::NewIsland;
use worldgen::schedule::Schedule;

/// A new world as a job: the island (`NewIsland`, a job of its own), then Flow's state of its ground from its heat
/// ("state", `flow::state`, as `ew run` gives a new world's, so the same seed makes the same world in the page as on the
/// command line), then the cells' table made for it ("table", `view::Table::begin`, then the work on its shore, a job of
/// its own), then the live world made of them with its plan ("live", `Live::new`), which takes the place of the one
/// before.
pub(crate) struct NewWorld(Seq<Made, Option<Live>>);

pcore::sequence_job!(NewWorld, Option<Live>);

/// What a new world's job made so far: the world, its cells' table and the work on its shore, and the plan.
struct Made {
    world: Option<World>,
    table: Option<(view::Table, Option<view::TableWork>)>,
    plan: Option<Schedule>,
}

/// The new world's cells' table, which the work on its shore works on.
fn table<'a>(m: &'a mut Made, _: &'a mut Option<Live>) -> &'a mut view::Table {
    &mut m.table.as_mut().expect("the table made").0
}

impl NewWorld {
    /// The new world of the island `island` and the plan `plan`, begun on what holds the live world `live`; the work
    /// on its table's shore takes `shore` stages (`view::TableWork::stages`).
    pub(crate) fn begin(island: NewIsland, plan: Schedule, shore: usize, live: &mut Option<Live>) -> NewWorld {
        let entries = vec![
            Entry::job(island, nothing, |m: &mut Made, island: NewIsland, _| m.world = Some(island.world())),
            Entry::stage("state", |m: &mut Made, _: &mut Option<Live>| pcore::flow::state(m.world.as_mut().expect("a world"), true)),
            Entry::stage("table", |m: &mut Made, _: &mut Option<Live>| {
                let (table, work) = view::Table::begin(m.world.as_ref().expect("a world"));
                m.table = Some((table, Some(work)));
            }),
            Entry::later(
                |m: &mut Made, _: &mut Option<Live>| m.table.as_mut().and_then(|t| t.1.take()),
                move |_| shore,
                table,
                |_, _, _| {},
            ),
            Entry::stage("live", |m: &mut Made, live: &mut Option<Live>| {
                let (world, plan) = (m.world.take().expect("a world"), m.plan.take().expect("a plan"));
                let (kept, cells) = (tape::Kept::new(&world), m.table.take().expect("a table").0);
                *live = Some(Live::new(world, (plan, kept), cells));
            }),
        ];
        NewWorld(Seq::new(Made { world: None, table: None, plan: Some(plan) }, entries, live))
    }
}

/// A month of the live world as a job: a stroke still under way ends and settles first (`Settling`); then the last
/// stroke can no longer be undone (the one timeline goes on from it) and what the plan places at a year's start
/// (`worldgen::schedule::Founding`); the month's passes (`pcore::schedule::Month`); then the shell's work after it
/// ("after": the events drained, the takers' ways), and the cells' table following a build (`follow`).
pub(crate) struct Monthly(Seq<(), Live>);

pcore::sequence_job!(Monthly, Live);

/// The live world, which the core's jobs of a month work on.
fn world<'a>(_: &'a mut (), l: &'a mut Live) -> &'a mut World {
    &mut l.world
}

impl Monthly {
    /// The month of the live world `l` from its time now (a month's start).
    pub(crate) fn begin(l: &mut Live) -> Monthly {
        let mut entries = Vec::new();
        if l.stroke.is_some() {
            entries.push(Entry::job(Settling::begin(l, Answer::Month), same, |_, _, _| {}));
        }
        let founds = l.plan.founding(&l.world).of();
        entries.extend([
            Entry::later(
                |_, l: &mut Live| {
                    l.before = None;
                    l.replaced();
                    Some(l.plan.founding(&l.world))
                },
                move |_| founds,
                world,
                |_, _, _| {},
            ),
            Entry::job(Month::new(&mut l.world), world, |_, _, _| {}),
            // (Before the month's lots are added to the ways, which a cut of the cells renumbers.)
            follow(l),
            Entry::stage("after", |_, l: &mut Live| {
                l.world.drain_events();
                l.ways.month(&l.world);
            }),
        ]);
        Monthly(Seq::new((), entries, l))
    }
}
