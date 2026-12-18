//! A job: long work on a world as a fixed list of named stages, run in order, each whole (handover.md 7.3). A job keeps
//! a cursor (the next stage) and what passes from one stage to the next. Native runs (`ew`, the tests, the tape) run a
//! job straight through (`run`); the live page's worker runs it one stage at a time and listens to the page between
//! two, nothing else reading or changing the world while it is under way. Either way the same stages run in the same
//! order, so the world is the same bit for bit. The month (`schedule::Month`), the build of the samples
//! (`flow::build::Rebuild`), the settling of edits (`edit::Settle`), a new island (`worldgen`) and the shell's work on
//! its live world are jobs.

/// A job (the module's doc) on what its stages change (`On`: a world, or nothing for a job that makes one).
pub trait Job {
    /// What each stage works on.
    type On: ?Sized;
    /// The name of the next stage; none once the job is done.
    fn stage(&self) -> Option<&'static str>;
    /// Run the next stage (nothing once the job is done).
    fn step(&mut self, on: &mut Self::On);
    /// The stages done.
    fn at(&self) -> usize;
    /// The stages of the whole job as it knows them now: a job may learn of more as it runs (the settling of what a
    /// stage before it did).
    fn of(&self) -> usize;
    /// Run the job straight through, to its end.
    fn run(&mut self, on: &mut Self::On) {
        while self.stage().is_some() {
            self.step(on);
        }
    }
}

/// Run the next stage of `part`, a job that stands as one entry in a longer list of stages (the build in a month, the
/// reshape in a settling, the samples in a rebuild): whether it has stages left, so its entry stays the next one.
pub fn step_part<J: Job>(part: &mut J, on: &mut J::On) -> bool {
    if part.stage().is_some() {
        part.step(on);
    }
    part.stage().is_some()
}

/// The stages done and of the whole (`[at, of]`) of a list of `entries` entries, `passed` of them done, where some
/// entries may be jobs of their own (`parts`: each one's stages done and of its whole, and whether its entry is done),
/// counted by their stages (`step_part`).
pub fn counted(entries: usize, passed: usize, parts: impl IntoIterator<Item = ([usize; 2], bool)>) -> [usize; 2] {
    parts.into_iter().fold([passed, entries], |[at, of], ([done_in, of_part], done)| [at - done as usize + done_in, of - 1 + of_part])
}

/// The stages done and of the whole of job `part` (`counted`).
pub fn stages_of<J: Job>(part: &J) -> [usize; 2] {
    [part.at(), part.of()]
}
