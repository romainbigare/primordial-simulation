//! The settling of the live world's edits as a job (`pcore::job::Seq`): the end of the stroke under way where it ends
//! (`Ending`), the core's settling (`pcore::edit::Settle`), the cells' table following the samples built again, then
//! the answer of the call that began it.

use super::stroke::{Ended, Ending, Strokes};
use super::touched::touch_cells;
use crate::work::follow;
use crate::Live;
use pcore::edit::{Settle, Settled};
use pcore::job::{same, Entry, Seq};
use pcore::World;
use serde_json::{json, Value};

/// What a settling answers when it ends, by the call that began it.
pub(crate) enum Answer {
    /// the end of a stroke (`settle`): the full answer of `settle`
    Stroke,
    /// the end of a stroke before a month (`month`): nothing
    Month,
    /// the stroke's edits settled while it goes on (a fire lit while its event goes on, `settle_within`)
    Within,
    /// a blow of a boot or a finger (`stomp`, `flick`): whether one of its edits was made
    Blow { changed: bool },
}

/// The settling of the live world's edits (the module's doc): the stroke's end where `Answer::Stroke` or `Answer::Month`
/// (`Ending`, a job of its own), whose end keeps the world before the stroke for an undo; the core's settling, begun
/// once the stroke's end is made (it reads what the stroke's end did), a job of its own; the cells' table following
/// the samples built again (`work::follow`); then the answer ("answer", `Answering::text`).
pub(crate) struct Settling(Seq<Answering, Live>);

pcore::sequence_job!(Settling, Live);

/// What a settling passes on to its answer: the stroke's end, the call that began it, what the core's settling did,
/// and the answer of the call, as JSON text (empty for a month, and before it is done).
struct Answering {
    ending: Option<Strokes>,
    answer: Answer,
    done: Option<Settled>,
    text: String,
}

/// The live world, which the core's settling works on.
fn world<'a>(_: &'a mut Answering, l: &'a mut Live) -> &'a mut World {
    &mut l.world
}

impl Settling {
    /// The settling of `l`'s edits for the call `answer`.
    pub(crate) fn begin(l: &mut Live, answer: Answer) -> Settling {
        let mut entries = Vec::new();
        if matches!(answer, Answer::Stroke | Answer::Month) {
            entries.push(Entry::job(Ending::begin(l), same, |a: &mut Answering, ending: Ending, l: &mut Live| {
                a.ending = Some(ending.kept(l));
            }));
        }
        let settle = Settle::stages(&mut l.world);
        entries.extend([
            Entry::later(
                |_, l: &mut Live| Some(Settle::new(&mut l.world)),
                move |_| settle,
                world,
                |a: &mut Answering, settle: Settle, _| a.done = settle.answer(),
            ),
            follow(l),
            Entry::stage("answer", |a: &mut Answering, l: &mut Live| {
                let done = a.done.take().expect("a settling done answers");
                a.text = a.answer(l, done).unwrap_or_default();
            }),
        ]);
        Settling(Seq::new(Answering { ending: None, answer, done: None, text: String::new() }, entries, l))
    }

    /// The answer of the call that began it, as JSON text (empty for a month, and before it is done).
    pub(crate) fn text(self) -> String {
        self.0.into_state().text
    }
}

impl Answering {
    /// The answer of the call that began it, from what the settling did (`done`).
    fn answer(&mut self, l: &mut Live, done: Settled) -> Option<String> {
        let ended = self.ending.take().map(|e| e.ended(l, done.clone()));
        touch_cells(l, done.burnt.iter().map(|b| b.0 as usize));
        // (The squares of what the stroke's settling changed go with the stroke's, for its undo.)
        if ended.as_ref().is_some_and(|e| e.undo) {
            let after = std::mem::take(&mut l.stroked);
            if let Some(before) = l.before.as_mut() {
                before.2.extend(after);
            }
        }
        l.reread |= done.ground && !matches!(self.answer, Answer::Month);
        let squares = |l: &Live, burnt: &[(u32, f64)]| {
            let reached: std::collections::BTreeSet<usize> = burnt.iter().map(|b| b.0 as usize).collect();
            l.cells.squares_in(|i| reached.contains(&i))
        };
        let out = match (&self.answer, ended) {
            (Answer::Stroke, Some(e)) => stroke_answer(l, e, json!(squares(l, &done.burnt))),
            (Answer::Within, _) => {
                json!({"cells": [], "changed": false, "preview": "whole", "frame": true, "burnt": done.burnt, "slain": done.slain, "squares": squares(l, &done.burnt)})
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
