//! The settling of the live world's edits as a job (`pcore::job::Job`, its parts in order: `work::seq`): the end of the
//! stroke under way where it ends (`Ending`), the core's settling (`pcore::edit::Settle`), then the answer of the call
//! that began it.

use super::stroke::{Ended, Ending};
use crate::work::follow::{self, Follows};
use crate::work::seq::{left, Part, Seq, Sequence};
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
/// (`Ending`); once it is made, the world before the stroke kept for an undo and the core's settling begun (it reads what
/// the stroke's end did); the cells' table following the samples built again ("table" and its shore's stages,
/// `follow`); then the answer ("answer", `text`).
pub(crate) struct Settling {
    ending: Option<Ending>,
    core: Option<Settle>,
    follows: Option<view::TableWork>,
    answer: Answer,
    /// the answer of the call, as JSON text (empty for a month, and before it is done)
    pub(crate) text: String,
}

impl Settling {
    /// The settling of `l`'s edits for the call `answer`.
    pub(crate) fn begin(l: &mut Live, answer: Answer) -> Seq<Settling> {
        let ending = matches!(answer, Answer::Stroke | Answer::Month).then(|| Ending::begin(l));
        Seq::new(Settling { ending, core: None, follows: None, answer, text: String::new() }, l)
    }

    /// The answer of the call that began it, from what the settling did (`done`).
    fn answer(&mut self, l: &mut Live, done: Settled) -> Option<String> {
        let ended = self.ending.take().map(|e| e.ended(l, done.clone()));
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

impl Follows for Settling {
    fn work(&mut self) -> &mut Option<view::TableWork> {
        &mut self.follows
    }
    fn work_held(&self) -> Option<&view::TableWork> {
        self.follows.as_ref()
    }
}

impl Sequence for Settling {
    type On = Live;
    const PARTS: &'static [Part<Settling, Live>] = &[
        Part::Job(
            |s| left(s.ending.as_ref()),
            |s, l| {
                if let Some(e) = s.ending.as_mut() {
                    e.step(l);
                }
            },
        ),
        Part::Set(|s, l| {
            if let Some(e) = s.ending.as_mut() {
                e.keep(l);
            }
            s.core = Some(Settle::new(&l.world));
        }),
        Part::Job(
            |s| left(s.core.as_ref()),
            |s, l| {
                if let Some(core) = s.core.as_mut() {
                    core.step(&mut l.world);
                }
            },
        ),
        Part::Stage("table", follow::begin),
        Part::Job(follow::left, follow::step),
        Part::Set(follow::end),
        Part::Stage("answer", |s, l| {
            let done = s.core.take().and_then(Settle::answer).expect("a settling done answers");
            s.text = s.answer(l, done).unwrap_or_default();
        }),
    ];
}
