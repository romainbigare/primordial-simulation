//! The shell's work in stages (`pcore::job::Job`, handover.md 7.3): long work on the live world is a job, at most one
//! at a time (`WORK`), which the worker runs one stage a call (`work_step`) and between whose stages it listens to the
//! page. While one is under way no other export may read or change the world (`with` traps). The jobs: a new world
//! (`NewWorld`), a month (`Monthly`), a settling of edits (`Settling`) and a call's work on the world (`Editing`: a
//! lake, a flood's beginning or end, an undo), each a sequence of entries (`pcore::job::Seq`); the answer of the last
//! that ended waits in `ANSWER` (`work_answer`).

mod editing;
mod follow;
mod jobs;

pub(crate) use editing::{anew, answer, world, Editing};
pub(crate) use follow::follow;
pub(crate) use jobs::{Monthly, NewWorld};

use crate::edit::Settling;
use crate::{give, Live, LIVE};
use pcore::job::Job;
use serde_json::json;
use std::cell::RefCell;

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
    World(Box<NewWorld>),
    Month(Box<Monthly>),
    Settle(Box<Settling>),
    Edit(Box<Editing>),
}

impl Work {
    /// The job's name, as the page reads it (`work_stage`).
    fn name(&self) -> &'static str {
        match self {
            Work::World(_) => "world",
            Work::Month(_) => "month",
            Work::Settle(_) => "settle",
            Work::Edit(_) => "edit",
        }
    }

    fn stage(&self) -> Option<&'static str> {
        match self {
            Work::World(j) => j.stage(),
            Work::Month(j) => j.stage(),
            Work::Settle(j) => j.stage(),
            Work::Edit(j) => j.stage(),
        }
    }

    fn count(&self) -> (usize, usize) {
        match self {
            Work::World(j) => (j.at(), j.of()),
            Work::Month(j) => (j.at(), j.of()),
            Work::Settle(j) => (j.at(), j.of()),
            Work::Edit(j) => (j.at(), j.of()),
        }
    }

    /// Run the next stage on the live world `live` (none before a new world is made).
    fn step(&mut self, live: &mut Option<Live>) {
        match self {
            Work::World(j) => j.step(live),
            Work::Month(j) => j.step(live.as_mut().expect("a month of a world")),
            Work::Settle(j) => j.step(live.as_mut().expect("a settling of a world")),
            Work::Edit(j) => j.step(live.as_mut().expect("an edit of a world")),
        }
    }

    /// What the job answers once it ended (empty for a new world and a month).
    fn answer(self) -> String {
        match self {
            Work::Settle(j) => j.text(),
            Work::Edit(j) => j.text(),
            Work::World(_) | Work::Month(_) => String::new(),
        }
    }
}

impl From<NewWorld> for Work {
    fn from(j: NewWorld) -> Work {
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
impl From<Editing> for Work {
    fn from(j: Editing) -> Work {
        Work::Edit(Box::new(j))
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
/// (`settle`, `brush`, `stomp`, `flick`, `course_begin`, `course_join`, `course_rain`, `course_end`, `undo`), or empty
/// text (none, or a new world or a month).
#[no_mangle]
pub extern "C" fn work_answer() -> *const u8 {
    let text = ANSWER.with(|a| std::mem::take(&mut *a.borrow_mut()));
    give(text.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::edit::Answer;
    use crate::OUT;

    /// The text the last call handed the page.
    fn text() -> String {
        OUT.with(|o| {
            let (at, len) = o.borrow().place();
            String::from_utf8(unsafe { std::slice::from_raw_parts(at, len) }.to_vec()).expect("text")
        })
    }

    /// A job runs to its end one stage a call, each stage named while it waits, the stages it knows of more than those
    /// done; then nothing is under way. Returns the name of its last stage.
    fn finish(job: &str) -> String {
        let mut at = 0;
        loop {
            work_stage();
            let stage: serde_json::Value = serde_json::from_str(&text()).expect("JSON");
            assert_eq!((stage["job"].as_str(), stage["at"].as_u64()), (Some(job), Some(at)), "{stage}");
            assert!(stage["of"].as_u64() > Some(at), "{stage}");
            at += 1;
            if work_step() == 1 {
                assert!(!busy() && work_step() == 1);
                break stage["stage"].as_str().expect("a stage's name").to_string();
            }
        }
    }

    /// The worker's round (the contract of `work`): a new world, a month and a settling each begin a job, which runs
    /// one stage a call; the world is there, a month on, and the settling's answer (`settle`'s) waits in `work_answer`.
    #[test]
    fn the_shells_work_runs_in_stages() {
        assert_eq!(crate::world::new_world(1, 8, 20.0, 65.0, 0, 4, 0, 0, 0, 0), 0);
        assert_eq!(finish("world"), "live");
        assert!(crate::world::cells() > 0);
        crate::world::month();
        assert!(busy());
        assert_eq!(finish("month"), "after");
        assert_eq!(crate::world::day(), 30.0);
        begin(crate::with(|l| Settling::begin(l, Answer::Stroke)));
        assert_eq!(finish("settle"), "answer");
        work_answer();
        let answer: serde_json::Value = serde_json::from_str(&text()).expect("JSON");
        assert!(answer["undo"].is_boolean(), "{answer}");
    }
}
