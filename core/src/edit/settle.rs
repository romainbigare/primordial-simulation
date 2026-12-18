//! The settling of edits (`World::settle`) as a job (`job::Job`): what the edits since the month began start that takes
//! no time runs at once, with no time on the world's clock (laws.md 0), in stages.

use super::Settled;
use crate::flow::build::Rebuild;
use crate::job::{counted, stages_of, step_part, Job};
use crate::schedule::{Pass, START};
use crate::World;

/// A stage of a settling.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Settles {
    /// the ground edits shaped worn (`World::wear_edits`, where not yet)
    Wear,
    /// a stage of the samples built again over it (`flow::build::Rebuild::reshape`)
    Reshape,
    /// a pass of a month's start (`schedule::START`), which finds the state of the ground from them
    Start(Pass),
    /// the wet ground life's month finds (`contract::wet_grounds`)
    Wet,
    /// the liquid settled over the ground (`flow::settle`)
    Liquid,
    /// the strikes of edits and the heat they added burnt (`flame::now`), and the answer (`Settled`)
    Flames,
}

impl Settles {
    /// The stage's name (a stage of the reshape's, `reshape`).
    fn name(self, reshape: Option<&Rebuild>) -> Option<&'static str> {
        Some(match self {
            Settles::Wear => "wear",
            Settles::Reshape => return reshape?.stage(),
            Settles::Start(pass) => pass.name(),
            Settles::Wet => "wet",
            Settles::Liquid => "liquid",
            Settles::Flames => "flames",
        })
    }
}

/// The settling of the edits since the month began (`World::settle`) as a job: where edits shaped the ground
/// (`Relief::due`, known as it begins), it is worn, the samples are built again over it (a job of its own, each of its
/// stages one of the settling's), the passes of a month's start
/// find the state of the ground from them (`month_start`, each pass a stage) and the liquid settles over it; then the
/// flames, whose stage gives the answer (`answer`).
pub struct Settle {
    stages: Vec<Settles>,
    at: usize,
    /// the samples built again, where edits shaped the ground
    reshape: Option<Rebuild>,
    answer: Option<Settled>,
}

impl Settle {
    /// The settling of world `w`'s edits as they stand.
    pub fn new(w: &World) -> Settle {
        let (mut stages, reshape) = (Vec::new(), w.relief.due.then(|| Rebuild::reshape(w)));
        if reshape.is_some() {
            stages.push(Settles::Wear);
            stages.push(Settles::Reshape);
            stages.extend(START.map(Settles::Start));
            stages.extend([Settles::Wet, Settles::Liquid]);
        }
        stages.push(Settles::Flames);
        Settle { stages, at: 0, reshape, answer: None }
    }

    /// The stages done and of the whole settling, the reshape's counted by its own (`job::counted`).
    fn counted(&self) -> [usize; 2] {
        let reshape = self.reshape.as_ref().map(|r| (stages_of(r), self.stages[..self.at].contains(&Settles::Reshape)));
        counted(self.stages.len(), self.at, reshape)
    }

    /// What settling did (`Settled`), once it is done; none before.
    pub fn answer(self) -> Option<Settled> {
        self.answer
    }
}

impl Job for Settle {
    type On = World;

    fn stage(&self) -> Option<&'static str> {
        self.stages.get(self.at).and_then(|p| p.name(self.reshape.as_ref()))
    }

    fn step(&mut self, w: &mut World) {
        let Some(&stage) = self.stages.get(self.at) else { return };
        match stage {
            Settles::Wear => w.wear_edits(),
            Settles::Reshape => {
                if step_part(self.reshape.as_mut().expect("a reshape where the ground was shaped"), w) {
                    return;
                }
            }
            Settles::Start(pass) => crate::schedule::run(w, pass, w.cfg.calendar().month as f64),
            Settles::Wet => crate::contract::wet_grounds(w),
            Settles::Liquid => crate::flow::settle(w),
            Settles::Flames => {
                let burnt = if w.strikes.is_empty() && w.heated.is_empty() { Vec::new() } else { crate::flame::now(w) };
                // (The stroke ends: its train of waves is over.)
                w.laid.clear();
                let slain = std::mem::take(&mut w.counts.taker_slain);
                self.answer = Some(Settled { ground: self.reshape.is_some(), burnt, flooded: crate::flow::sheet_depths(w), slain });
            }
        }
        self.at += 1;
    }

    fn at(&self) -> usize {
        self.counted()[0]
    }

    fn of(&self) -> usize {
        self.counted()[1]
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
