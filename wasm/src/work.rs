//! The shell's work in stages (`pcore::job::Job`, handover.md 7.3): long work on the live world is a job, at most one
//! at a time (`WORK`), which the worker runs one stage a call (`work_step`) and between whose stages it listens to the
//! page. While one is under way no other export may read or change the world (`with` traps). The jobs: a new world
//! (`Making`), a month (`Monthly`) and a settling of edits (`Settling`); the answer of the last that ended waits in
//! `ANSWER` (`work_answer`).

use crate::edit::{Answer, Settling};
use crate::{give, Live, LIVE};
use pcore::job::Job;
use pcore::World;
use serde_json::json;
use std::cell::RefCell;
use worldgen::island::NewIsland;
use worldgen::schedule::{Founding, Schedule};

thread_local! {
    /// The job under way; none between jobs.
    static WORK: RefCell<Option<Work>> = const { RefCell::new(None) };
    /// The answer of the job that ended last, till `work_answer` takes it.
    static ANSWER: RefCell<String> = const { RefCell::new(String::new()) };
}

/// What a call answers when its long part runs as a job: its answer comes from `work_answer` when the job ends.
pub(crate) const WORKING: &str = r#"{"work":true}"#;

/// A job of the shell.
pub(crate) enum Work {
    World(Box<Making>),
    Month(Box<Monthly>),
    Settle(Box<Settling>),
}

impl Work {
    /// The job's name, as the page reads it (`work_stage`).
    fn name(&self) -> &'static str {
        match self {
            Work::World(_) => "world",
            Work::Month(_) => "month",
            Work::Settle(_) => "settle",
        }
    }

    fn stage(&self) -> Option<&'static str> {
        match self {
            Work::World(j) => j.stage(),
            Work::Month(j) => j.stage(),
            Work::Settle(j) => j.stage(),
        }
    }

    fn count(&self) -> (usize, usize) {
        match self {
            Work::World(j) => (j.at(), j.of()),
            Work::Month(j) => (j.at(), j.of()),
            Work::Settle(j) => (j.at(), j.of()),
        }
    }

    /// Run the next stage on the live world `live` (none before a new world is made).
    fn step(&mut self, live: &mut Option<Live>) {
        match self {
            Work::World(j) => j.step(live),
            Work::Month(j) => j.step(live.as_mut().expect("a month of a world")),
            Work::Settle(j) => j.step(live.as_mut().expect("a settling of a world")),
        }
    }

    /// What the job answers once it ended (empty for a new world and a month).
    fn answer(self) -> String {
        match self {
            Work::Settle(j) => j.text(),
            Work::World(_) | Work::Month(_) => String::new(),
        }
    }
}

impl From<Making> for Work {
    fn from(j: Making) -> Work {
        Work::World(Box::new(j))
    }
}
impl From<Monthly> for Work {
    fn from(j: Monthly) -> Work {
        Work::Month(Box::new(j))
    }
}
impl From<Settling> for Work {
    fn from(j: Settling) -> Work {
        Work::Settle(Box::new(j))
    }
}

/// Whether a job is under way.
pub(crate) fn busy() -> bool {
    WORK.with(|w| w.borrow().is_some())
}

/// Begin the job `work`; panics if one is under way (the worker runs one at a time).
pub(crate) fn begin(work: impl Into<Work>) {
    WORK.with(|w| {
        let mut slot = w.borrow_mut();
        assert!(slot.is_none(), "a job is in progress");
        *slot = Some(work.into());
    });
}

/// Run the next stage of the job under way. Returns 1 where no job remains (it just ended, or there was none), 0 where
/// stages remain.
#[no_mangle]
pub extern "C" fn work_step() -> u32 {
    let Some(mut work) = WORK.with(|w| w.borrow_mut().take()) else { return 1 };
    LIVE.with(|c| work.step(&mut c.borrow_mut()));
    if work.stage().is_some() {
        WORK.with(|w| *w.borrow_mut() = Some(work));
        return 0;
    }
    let text = work.answer();
    ANSWER.with(|a| *a.borrow_mut() = text);
    1
}

/// The next stage of the job under way, as JSON: `{"job", "stage", "at", "of"}` (its name, the stage's name, the stages
/// done and of how many as it knows them now); `{}` where none is under way.
#[no_mangle]
pub extern "C" fn work_stage() -> *const u8 {
    let out = WORK.with(|w| match w.borrow().as_ref() {
        Some(work) => {
            let (at, of) = work.count();
            json!({"job": work.name(), "stage": work.stage(), "at": at, "of": of})
        }
        None => json!({}),
    });
    give(out.to_string().into_bytes())
}

/// The answer of the job that ended last, taken once: the JSON a call that began it would have answered at once
/// (`settle`, `brush`, `stomp`, `flick`), or empty text (none, or a new world or a month).
#[no_mangle]
pub extern "C" fn work_answer() -> *const u8 {
    let text = ANSWER.with(|a| std::mem::take(&mut *a.borrow_mut()));
    give(text.into_bytes())
}

/// A new world as a job: the island (`NewIsland`), then Flow's state of its ground from its heat (`flow::state`, as `ew
/// run` gives a new world's, so the same seed makes the same world in the page as on the command line), then the live
/// world made of it with its plan (`Live::new`), which takes the place of the one before.
pub(crate) struct Making {
    island: Option<NewIsland>,
    world: Option<World>,
    plan: Option<Schedule>,
    /// the island's stages, and the stages done
    island_of: usize,
    at: usize,
}

/// The shell's stages of a new world, after the island's.
const MAKING: [&str; 2] = ["state", "live"];

impl Making {
    pub(crate) fn new(island: NewIsland, plan: Schedule) -> Making {
        Making { island_of: island.of(), island: Some(island), world: None, plan: Some(plan), at: 0 }
    }

    /// The shell's stages done (`MAKING`).
    fn after(&self) -> usize {
        self.at.saturating_sub(self.island_of)
    }
}

impl Job for Making {
    type On = Option<Live>;

    fn stage(&self) -> Option<&'static str> {
        self.island.as_ref().and_then(Job::stage).or_else(|| MAKING.get(self.after()).copied())
    }

    fn step(&mut self, live: &mut Option<Live>) {
        let after = self.after();
        match (self.island.as_mut().filter(|i| i.stage().is_some()), after) {
            (Some(island), _) => island.step(&mut ()),
            (None, 0) => {
                let mut world = self.island.take().expect("an island").world();
                pcore::flow::state(&mut world, true);
                self.world = Some(world);
            }
            (None, _) => {
                let (world, plan) = (self.world.take().expect("a world"), self.plan.take().expect("a plan"));
                let kept = tape::Kept::new(&world);
                *live = Some(Live::new(world, (plan, kept)));
            }
        }
        self.at += 1;
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.island_of + MAKING.len()
    }
}

/// A month of the live world as a job: a stroke still under way ends and settles first (`Settling`); then the last
/// stroke can no longer be undone (the one timeline goes on from it); what the plan places at a year's start
/// (`Founding`); the month's passes (`pcore::schedule::Month`); then the shell's work after it ("after": the events
/// drained, the takers' ways, the cells' table following a build).
pub(crate) struct Monthly {
    settling: Option<Settling>,
    founding: Founding,
    month: pcore::schedule::Month,
    began: bool,
    at: usize,
    done: bool,
}

impl Monthly {
    /// The month of the live world `l` from its time now (a month's start).
    pub(crate) fn begin(l: &mut Live) -> Monthly {
        let settling = l.stroke.is_some().then(|| Settling::begin(l, Answer::Month));
        let (founding, month) = (l.plan.founding(&l.world), pcore::schedule::Month::new(&l.world));
        Monthly { settling, founding, month, began: false, at: 0, done: false }
    }
}

impl Job for Monthly {
    type On = Live;

    fn stage(&self) -> Option<&'static str> {
        if self.done {
            return None;
        }
        let settling = self.settling.as_ref().and_then(Job::stage);
        settling.or_else(|| self.founding.stage()).or_else(|| self.month.stage()).or(Some("after"))
    }

    fn step(&mut self, l: &mut Live) {
        if let Some(s) = self.settling.as_mut().filter(|s| s.stage().is_some()) {
            s.step(l);
        } else {
            if !self.began {
                self.began = true;
                l.before = None;
                l.changing();
            }
            if self.founding.stage().is_some() {
                self.founding.step(&mut l.world);
            } else if self.month.stage().is_some() {
                self.month.step(&mut l.world);
            } else {
                l.world.drain_events();
                l.ways.month(&l.world);
                l.follow();
                self.done = true;
            }
        }
        self.at += 1;
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.settling.as_ref().map_or(0, Job::of) + self.founding.of() + self.month.of() + 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::OUT;

    /// The text the last call handed the page.
    fn text() -> String {
        OUT.with(|o| {
            let (at, len) = o.borrow().place();
            String::from_utf8(unsafe { std::slice::from_raw_parts(at, len) }.to_vec()).expect("text")
        })
    }

    /// A job runs to its end one stage a call, each stage named while it waits; then nothing is under way.
    fn finish(job: &str) {
        let mut at = 0;
        loop {
            work_stage();
            let stage: serde_json::Value = serde_json::from_str(&text()).expect("JSON");
            assert_eq!((stage["job"].as_str(), stage["at"].as_u64()), (Some(job), Some(at)), "{stage}");
            at += 1;
            if work_step() == 1 {
                break;
            }
        }
        assert!(!busy() && work_step() == 1);
    }

    /// The worker's round (the contract of `work`): a new world, a month and a settling each begin a job, which runs
    /// one stage a call; the world is there, a month on, and the settling's answer (`settle`'s) waits in `work_answer`.
    #[test]
    fn the_shells_work_runs_in_stages() {
        assert_eq!(crate::world::new_world(1, 8, 20.0, 65.0, 0, 4, 0), 0);
        finish("world");
        assert!(crate::world::cells() > 0);
        crate::world::month();
        assert!(busy());
        finish("month");
        assert_eq!(crate::world::day(), 30.0);
        begin(crate::with(|l| Settling::begin(l, Answer::Stroke)));
        finish("settle");
        work_answer();
        let answer: serde_json::Value = serde_json::from_str(&text()).expect("JSON");
        assert!(answer["undo"].is_boolean(), "{answer}");
    }
}
