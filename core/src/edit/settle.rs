//! The settling of edits (`World::settle`) as a job (`job::Job`): what the edits since the month began start that takes
//! no time runs at once, with no time on the world's clock (laws.md 0), in stages.

use super::Settled;
use crate::flow::build::Rebuild;
use crate::job::{same, Entry, Job, Seq};
use crate::schedule::{entry, START};
use crate::World;

/// The settling of the edits since the month began (`World::settle`) as a job: where edits shaped the ground
/// (`Relief::due`, known as it begins), it is worn ("wear", `World::wear_edits`, where not yet), the samples are built
/// again over it (`Rebuild::reshape`, a job of its own), the passes of a month's start find the state of the ground
/// from them (`schedule::START`, each pass a stage), with the wet ground life's month finds ("wet",
/// `contract::wet_grounds`), and the liquid settles over it ("liquid settled", `flow::settle`); then the flames ("flames",
/// `flame::now`), the strikes of edits and the heat they added burnt, whose stage gives the answer (`answer`).
pub struct Settle(Seq<Option<Settled>, World>);

crate::sequence_job!(Settle, World);

impl Settle {
    /// The settling of world `w`'s edits as they stand.
    pub fn new(w: &mut World) -> Settle {
        let (mut entries, ground) = (Vec::new(), w.relief.due);
        if ground {
            let len = w.cfg.calendar().month as f64;
            entries.push(Entry::stage("wear", |_, w: &mut World| w.wear_edits()));
            entries.push(Entry::job(Rebuild::reshape(w), same, |_, _, _| {}));
            entries.extend(START.map(|pass| entry(w, pass, len)));
            entries.push(Entry::stage("wet", |_, w| crate::contract::wet_grounds(w)));
            entries.push(Entry::stage("liquid settled", |_, w| crate::flow::settle(w)));
        }
        entries.push(Entry::stage("flames", move |answer: &mut Option<Settled>, w: &mut World| {
            let burnt = if w.strikes.is_empty() && w.heated.is_empty() { Vec::new() } else { crate::flame::now(w) };
            // (The stroke ends: its train of waves is over.)
            w.laid.clear();
            let slain = std::mem::take(&mut w.counts.taker_slain);
            *answer = Some(Settled { ground, burnt, flooded: crate::flow::sheet_depths(w), slain });
        }));
        Settle(Seq::new(None, entries, w))
    }

    /// What settling did (`Settled`), once it is done; none before.
    pub fn answer(self) -> Option<Settled> {
        self.0.into_state()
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
