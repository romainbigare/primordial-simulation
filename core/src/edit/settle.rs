//! The settling of edits (`World::settle`) as a job (`job::Job`): what the edits since the month began start that takes
//! no time runs at once, with no time on the world's clock (laws.md 0), in stages.

use super::anew::{anew, Anew};
use super::Settled;
use crate::job::{same, Entry, Job, Seq};
use crate::recell::Follow;
use crate::World;

/// The settling of the edits since the month began (`World::settle`) as a job: where edits shaped the ground
/// (`Relief::due`, known as it begins), it is read anew (`anew`: worn, the samples built again over it, the passes of a
/// month's start); the cells follow the ground as it stands (`recell::Follow`, which an edit that built the samples
/// itself is read by too); where the ground or the cells changed, the liquid settles over them ("liquid settled",
/// `flow::settle`); then the flames ("flames", `flame::now`), the strikes of edits and the heat they added burnt, whose
/// stage gives the answer (`answer`).
pub struct Settle(Seq<Settling, World>);

crate::sequence_job!(Settle, World);

/// What passes from one stage of a settling to the next: whether the ground or the cells changed, and once done, the
/// answer.
struct Settling {
    ground: bool,
    answer: Option<Settled>,
}

impl Settle {
    /// The settling of world `w`'s edits as they stand.
    pub fn new(w: &mut World) -> Settle {
        let ground = w.relief.due;
        let mut entries = if ground { anew(w) } else { Vec::new() };
        entries.push(Entry::job(Follow::new(w), same, |s: &mut Settling, follow: Follow, _| s.ground |= follow.cut()));
        entries.push(Entry::stage("liquid settled", |s: &mut Settling, w: &mut World| {
            if s.ground {
                crate::flow::settle(w);
            }
        }));
        entries.push(Entry::stage("flames", |s: &mut Settling, w: &mut World| {
            let burnt = if w.strikes.is_empty() && w.heated.is_empty() { Vec::new() } else { crate::flame::now(w) };
            // (The stroke ends: its train of waves is over.)
            w.laid.clear();
            let slain = std::mem::take(&mut w.counts.taker_slain);
            s.answer = Some(Settled { ground: s.ground, burnt, flooded: crate::flow::sheet_depths(w), slain });
        }));
        Settle(Seq::new(Settling { ground, answer: None }, entries, w))
    }

    /// The stages of the settling of world `w`'s edits as they stand: the ground read anew and the liquid settled where
    /// edits shaped it, the cells' following it and the flames. (A cut, not known before the rule is asked, adds its
    /// own.)
    pub fn stages(w: &mut World) -> usize {
        if w.relief.due {
            Anew::new(w).of() + 3
        } else {
            3
        }
    }

    /// What settling did (`Settled`), once it is done; none before.
    pub fn answer(self) -> Option<Settled> {
        self.0.into_state().answer
    }
}

impl World {
    /// Run at once what the edits since the month began start that takes no time, with no time on the world's clock
    /// (laws.md 0): the job `Settle` straight through. Returns what it did (`Settled`), and the record of the takers
    /// killed (`Counters::taker_slain`) starts again.
    pub fn settle(&mut self) -> Settled {
        let mut job = Settle::new(self);
        job.run(self);
        job.answer().expect("a settling done answers")
    }
}
