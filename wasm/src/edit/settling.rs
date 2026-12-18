//! The settling of the live world's edits as a job (`pcore::job::Job`): the end of the stroke under way where it ends
//! (`Ending`), the core's settling (`pcore::edit::Settle`), each a stage, then the answer of the call that began it.

use super::stroke::{Ended, Ending};
use crate::Live;
use pcore::edit::{Settle, Settled};
use pcore::job::Job;
use serde_json::{json, Value};

/// What a settling answers when it ends, by the call that began it.
pub(crate) enum Answer {
    /// the end of a stroke (`settle`): the full answer of `settle`
    Stroke,
    /// the end of a stroke before a month (`month`): nothing
    Month,
    /// a shower of meteors settled at once (`brush`, `impact`): whether one was made and whether each place was afloat
    Impact { changed: bool, afloat: Vec<bool> },
    /// a blow of a boot or a finger (`stomp`, `flick`): whether one of its edits was made
    Blow { changed: bool },
}

/// The settling of the live world's edits (the module's doc): the stroke's end where `Answer::Stroke` or `Answer::Month`
/// (`Ending`), then the core's settling, begun once the stroke's end is made (it reads what the stroke's end did),
/// then the answer (`answer`, its stage named "answer"): the live world follows the samples built again (`Live::follow`).
pub(crate) struct Settling {
    ending: Option<Ending>,
    core: Option<Settle>,
    answer: Answer,
    at: usize,
    text: Option<String>,
}

impl Settling {
    /// The settling of `l`'s edits for the call `answer`.
    pub(crate) fn begin(l: &mut Live, answer: Answer) -> Settling {
        let ending = matches!(answer, Answer::Stroke | Answer::Month).then(|| Ending::begin(l));
        let mut s = Settling { ending, core: None, answer, at: 0, text: None };
        s.ready(l);
        s
    }

    /// The core's settling begun once the stroke's end is made, the world before the stroke kept for an undo first.
    fn ready(&mut self, l: &mut Live) {
        if self.core.is_some() || self.ending.as_ref().is_some_and(|e| e.stage().is_some()) {
            return;
        }
        if let Some(e) = self.ending.as_mut() {
            e.keep(l);
        }
        self.core = Some(Settle::new(&l.world));
    }

    /// The answer of the call, as JSON text (empty for a month, and before it is done).
    pub(crate) fn text(self) -> String {
        self.text.unwrap_or_default()
    }

    /// The answer of the call that began it, from what the settling did (`done`).
    fn answer(&mut self, l: &mut Live, done: Settled) -> Option<String> {
        let ended = self.ending.take().map(|e| e.ended(l, done.clone()));
        if ended.is_none() {
            l.follow();
        }
        let squares = |l: &Live, burnt: &[(u32, f64)]| {
            let reached: std::collections::BTreeSet<usize> = burnt.iter().map(|b| b.0 as usize).collect();
            l.cells.squares_in(|i| reached.contains(&i))
        };
        let out = match (&self.answer, ended) {
            (Answer::Stroke, Some(e)) => stroke_answer(l, e, json!(squares(l, &done.burnt))),
            (Answer::Impact { changed, afloat }, _) => {
                json!({"cells": [], "changed": changed, "preview": "whole", "frame": true, "afloat": afloat, "burnt": done.burnt, "slain": done.slain, "squares": squares(l, &done.burnt)})
            }
            (Answer::Blow { changed }, _) => json!({"changed": changed, "slain": done.slain, "marks": true}),
            _ => return None,
        };
        Some(out.to_string())
    }
}

/// What `settle` answers (its doc) of the stroke's end `e`, the squares of the cells the flames reached `squares`.
fn stroke_answer(l: &Live, e: Ended, squares: Value) -> Value {
    let frame = l.unframed || e.done.ground || !e.done.burnt.is_empty() || !e.done.flooded.is_empty();
    let mut out = json!(e.done);
    (out["squares"], out["unplanted"], out["unrained"], out["planted"], out["roots"]) =
        (squares, json!(e.unplanted), json!(e.unrained), json!(e.planted), json!(e.roots));
    (out["undo"], out["filled"], out["frame"]) = (json!(e.undo), json!(e.filled), json!(frame));
    out
}

impl Job for Settling {
    type On = Live;

    fn stage(&self) -> Option<&'static str> {
        if self.text.is_some() {
            return None;
        }
        self.ending.as_ref().and_then(Ending::stage).or_else(|| self.core.as_ref().and_then(Job::stage)).or(Some("answer"))
    }

    fn step(&mut self, l: &mut Live) {
        if let Some(e) = self.ending.as_mut().filter(|e| e.stage().is_some()) {
            e.step(l);
            self.ready(l);
        } else if let Some(core) = self.core.as_mut().filter(|c| c.stage().is_some()) {
            core.step(&mut l.world);
        } else if let Some(core) = self.core.take() {
            let done = core.answer().expect("a settling done answers");
            self.text = Some(self.answer(l, done).unwrap_or_default());
        }
        self.at += 1;
    }

    fn at(&self) -> usize {
        self.at
    }

    /// (The core's settling counts one stage till it begins: it learns its stages then.)
    fn of(&self) -> usize {
        if self.text.is_some() {
            return self.at;
        }
        self.ending.as_ref().map_or(0, Ending::of) + self.core.as_ref().map_or(1, Job::of) + 1
    }
}
