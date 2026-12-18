//! Jobs in sequence: a job of the shell as a fixed list of parts run in order (`Sequence::PARTS`), each part a job of
//! its own that the shell's job holds, run stage by stage, or one named stage of the shell's own; and what the parts
//! after it start from, set as the job reaches it (no stage of its own). `Seq` runs the parts as one job
//! (`pcore::job::Job`): its stages are those of its parts, in order.

use pcore::job::Job;

/// How far a part is: its next stage (none: done, or not made yet) and its stages left.
pub(crate) type Left = (Option<&'static str>, usize);

/// One part of the shell's job `J` on what it changes (`On`).
pub(crate) enum Part<J, On> {
    /// a job `J` holds: how far it is (`left`), and its next stage run
    Job(fn(&J) -> Left, fn(&mut J, &mut On)),
    /// one stage of the shell, by name
    Stage(&'static str, fn(&mut J, &mut On)),
    /// what the parts after it start from, set as the job reaches it (no stage of its own)
    Set(fn(&mut J, &mut On)),
}

/// How far the job `job` is (`Left`), where there is one.
pub(crate) fn left<J: Job>(job: Option<&J>) -> Left {
    job.map_or((None, 0), |j| (j.stage(), j.of() - j.at()))
}

/// A job of the shell as parts in order (the module's doc).
pub(crate) trait Sequence: Sized + 'static {
    /// What its parts change.
    type On: 'static;
    /// Its parts, in order.
    const PARTS: &'static [Part<Self, Self::On>];
}

/// The job `J` run part after part: the part under way and the stages done. Between two stages the part under way has
/// a stage to run (the parts done passed, the `Set`s reached run), or none is left.
pub(crate) struct Seq<J> {
    job: J,
    part: usize,
    at: usize,
}

impl<J: Sequence> Seq<J> {
    /// The job `job` begun on `on` (its first parts set where they are `Set`s).
    pub(crate) fn new(job: J, on: &mut J::On) -> Seq<J> {
        let mut seq = Seq { job, part: 0, at: 0 };
        seq.pass(on);
        seq
    }

    /// The job itself, once done or not.
    pub(crate) fn job(self) -> J {
        self.job
    }

    /// Pass the parts done and run the `Set`s reached, up to a part with a stage to run.
    fn pass(&mut self, on: &mut J::On) {
        while let Some(part) = J::PARTS.get(self.part) {
            match part {
                Part::Job(left, _) if left(&self.job).0.is_some() => return,
                Part::Stage(..) => return,
                Part::Set(set) => set(&mut self.job, on),
                Part::Job(..) => {}
            }
            self.part += 1;
        }
    }
}

impl<J: Sequence> Job for Seq<J> {
    type On = J::On;

    fn stage(&self) -> Option<&'static str> {
        match J::PARTS.get(self.part)? {
            Part::Job(left, _) => left(&self.job).0,
            Part::Stage(name, _) => Some(*name),
            Part::Set(_) => None,
        }
    }

    fn step(&mut self, on: &mut J::On) {
        match J::PARTS.get(self.part) {
            Some(Part::Job(_, step)) => step(&mut self.job, on),
            Some(Part::Stage(_, step)) => {
                step(&mut self.job, on);
                self.part += 1;
            }
            Some(Part::Set(_)) | None => return,
        }
        self.at += 1;
        self.pass(on);
    }

    fn at(&self) -> usize {
        self.at
    }

    /// (A job a `Set` makes counts once it is made.)
    fn of(&self) -> usize {
        let parts = J::PARTS.get(self.part..).unwrap_or_default();
        self.at
            + parts
                .iter()
                .map(|p| match p {
                    Part::Job(left, _) => left(&self.job).1,
                    Part::Stage(..) => 1,
                    Part::Set(_) => 0,
                })
                .sum::<usize>()
    }
}
