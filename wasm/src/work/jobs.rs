//! The shell's jobs on its live world that are not edits' (`work`): a new world and a month, each its parts in order
//! (`Seq`).

use super::follow::{self, Follows};
use super::seq::{left, Part, Seq, Sequence};
use crate::edit::{Answer, Settling};
use crate::Live;
use pcore::job::Job;
use pcore::World;
use worldgen::island::NewIsland;
use worldgen::schedule::{Founding, Schedule};

/// A new world as a job: the island (`NewIsland`), then Flow's state of its ground from its heat ("state",
/// `flow::state`, as `ew run` gives a new world's, so the same seed makes the same world in the page as on the command
/// line), then the cells' table made for it ("table", `view::Table::begin`, then its shore's stages), then the live
/// world made of them with its plan ("live", `Live::new`), which takes the place of the one before.
pub(crate) struct NewWorld {
    island: Option<NewIsland>,
    world: Option<World>,
    table: Option<(view::Table, view::TableWork)>,
    plan: Option<Schedule>,
}

impl NewWorld {
    /// The new world of the island `island` and the plan `plan`, begun on what holds the live world `live`.
    pub(crate) fn begin(island: NewIsland, plan: Schedule, live: &mut Option<Live>) -> Seq<NewWorld> {
        Seq::new(NewWorld { island: Some(island), world: None, table: None, plan: Some(plan) }, live)
    }
}

impl Sequence for NewWorld {
    type On = Option<Live>;
    const PARTS: &'static [Part<NewWorld, Option<Live>>] = &[
        Part::Job(
            |n| left(n.island.as_ref()),
            |n, _| {
                if let Some(island) = n.island.as_mut() {
                    island.step(&mut ());
                }
            },
        ),
        Part::Stage("state", |n, _| {
            let mut world = n.island.take().expect("an island").world();
            pcore::flow::state(&mut world, true);
            n.world = Some(world);
        }),
        Part::Stage("table", |n, _| n.table = n.world.as_ref().map(view::Table::begin)),
        Part::Job(
            |n| left(n.table.as_ref().map(|t| &t.1)),
            |n, _| {
                if let Some((table, work)) = n.table.as_mut() {
                    work.step(table);
                }
            },
        ),
        Part::Stage("live", |n, live| {
            let (world, plan) = (n.world.take().expect("a world"), n.plan.take().expect("a plan"));
            let (kept, cells) = (tape::Kept::new(&world), n.table.take().expect("a table").0);
            *live = Some(Live::new(world, (plan, kept), cells));
        }),
    ];
}

/// A month of the live world as a job: a stroke still under way ends and settles first (`Settling`); then the last
/// stroke can no longer be undone (the one timeline goes on from it); what the plan places at a year's start
/// (`Founding`); the month's passes (`pcore::schedule::Month`); then the shell's work after it ("after": the events
/// drained, the takers' ways), and the cells' table following a build ("table" and its shore's stages, `follow`).
pub(crate) struct Monthly {
    settling: Option<Seq<Settling>>,
    founding: Founding,
    month: pcore::schedule::Month,
    follows: Option<view::TableWork>,
}

impl Follows for Monthly {
    fn work(&mut self) -> &mut Option<view::TableWork> {
        &mut self.follows
    }
    fn work_held(&self) -> Option<&view::TableWork> {
        self.follows.as_ref()
    }
}

impl Monthly {
    /// The month of the live world `l` from its time now (a month's start).
    pub(crate) fn begin(l: &mut Live) -> Seq<Monthly> {
        let settling = l.stroke.is_some().then(|| Settling::begin(l, Answer::Month));
        let (founding, month) = (l.plan.founding(&l.world), pcore::schedule::Month::new(&l.world));
        Seq::new(Monthly { settling, founding, month, follows: None }, l)
    }
}

impl Sequence for Monthly {
    type On = Live;
    const PARTS: &'static [Part<Monthly, Live>] = &[
        Part::Job(
            |m| left(m.settling.as_ref()),
            |m, l| {
                if let Some(settling) = m.settling.as_mut() {
                    settling.step(l);
                }
            },
        ),
        Part::Set(|_, l| {
            l.before = None;
            l.changing();
        }),
        Part::Job(|m| left(Some(&m.founding)), |m, l| m.founding.step(&mut l.world)),
        Part::Job(|m| left(Some(&m.month)), |m, l| m.month.step(&mut l.world)),
        Part::Stage("after", |_, l| {
            l.world.drain_events();
            l.ways.month(&l.world);
        }),
        Part::Stage("table", follow::begin),
        Part::Job(follow::left, follow::step),
        Part::Set(follow::end),
    ];
}
