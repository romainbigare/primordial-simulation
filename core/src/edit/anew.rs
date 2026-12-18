//! The ground read anew after edits shaped it (handover.md 11): what edits shaped is worn, the samples are built again
//! over it, and the passes of a month's start find the state of the ground from them. The settling of edits does it
//! where edits shaped the ground (`Settle`); an edit that reads the samples (a basin filled, a flood) does it first where they
//! do not stand over the ground as it is (`World::stale`). It is a run of entries of a job (`anew`) and, for the shell
//! to run before a flood, a job of its own (`Anew`).

use crate::flow::build::Rebuild;
use crate::job::{same, Entry, Job, Seq};
use crate::schedule::{entry, START};
use crate::World;

impl World {
    /// Whether the samples do not stand over the ground as it is: edits shaped it since they were built
    /// (`Relief::due`), or they are the seed's (version 0: never built from the running world). An edit that reads them
    /// reads them anew first (`anew`).
    pub fn stale(&self) -> bool {
        self.relief.due || self.relief.version == 0
    }

    /// The ground read anew (the module's doc) where the samples are stale (`stale`), the job `Anew` straight through.
    pub(super) fn read_anew(&mut self) {
        if self.stale() {
            Anew::new(self).run(self);
        }
    }
}

/// The ground read anew, as entries of a job whose state is `S`: what edits shaped worn ("wear", `World::wear_edits`,
/// where not yet), the samples built again over it (`Rebuild::reshape`, a job of its own), and the passes of a month's
/// start (`schedule::START`, each a stage) with the wet ground life's month finds ("wet", `contract::wet_grounds`):
/// `month_start`, in stages.
pub(crate) fn anew<S: 'static>(w: &mut World) -> Vec<Entry<S, World>> {
    let len = w.cfg.calendar().month as f64;
    let mut entries = vec![Entry::stage("wear", |_, w: &mut World| w.wear_edits()), Entry::job(Rebuild::reshape(w), same, |_, _, _| {})];
    entries.extend(START.map(|pass| entry(w, pass, len)));
    entries.push(Entry::stage("wet", |_, w| crate::contract::wet_grounds(w)));
    entries
}

/// The ground read anew (the module's doc) as a job of its own.
pub struct Anew(Seq<(), World>);

crate::sequence_job!(Anew, World);

impl Anew {
    /// The ground of world `w` read anew.
    pub fn new(w: &mut World) -> Anew {
        let entries = anew(w);
        Anew(Seq::new((), entries, w))
    }
}
