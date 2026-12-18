//! A job: long work on a world as a list of named stages, run in order, each whole (handover.md 7.3). A job keeps a
//! cursor (the next stage) and what passes from one stage to the next. Native runs (`ew`, the tests, the tape) run a
//! job straight through (`run`); the live page's worker runs it one stage at a time and listens to the page between
//! two, nothing else reading or changing the world while it is under way. Either way the same stages run in the same
//! order, so the world is the same bit for bit.
//!
//! A job that holds other jobs is a sequence (`Seq`): its entries run in order, each a stage of its own (`Entry::stage`,
//! `Entry::repeat`) or a child job (`Entry::job`, `Entry::later`), made when the sequence reaches it (from what the
//! entries before it left) and run on what the sequence's work reaches of it (`same`, `nothing`, or the entry's own
//! way); what the child leaves passes to the sequence's state as it ends. The stages of a sequence are its entries'
//! stages in order, the ones done and those left counted once here for every sequence. The month (`schedule::Month`),
//! the build of the samples (`flow::build::Rebuild`), the settling of edits (`edit::Settle`), the ground read anew
//! (`edit::Anew`), the edits that build the samples again (`edit::Fill`, `edit::CourseEnd`), the terrain's samples, a
//! new island (`worldgen`) and the shell's work on its live world are sequences.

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
    /// The stages of the whole job as it knows them now (at least `at`, and `at` once it is done): a job may learn of
    /// more or fewer as it runs.
    fn of(&self) -> usize;
    /// Run the job straight through, to its end.
    fn run(&mut self, on: &mut Self::On) {
        while self.stage().is_some() {
            self.step(on);
        }
    }
}

/// The slices `n` items take, `per` a slice: at least one (a stage that works in slices of a long loop).
pub fn slices(n: usize, per: usize) -> usize {
    n.div_ceil(per).max(1)
}

/// How a child job of a sequence reaches what it works on: from the sequence's state and what the sequence works on.
pub type Reach<S, On, To> = for<'a> fn(&'a mut S, &'a mut On) -> &'a mut To;

/// A child job that works on what its sequence works on.
pub fn same<'a, S, On: ?Sized>(_: &'a mut S, on: &'a mut On) -> &'a mut On {
    on
}

/// A child job that works on nothing (`()`, which holds nothing, so a new one serves; it takes no memory).
pub fn nothing<'a, S, On: ?Sized>(_: &'a mut S, _: &'a mut On) -> &'a mut () {
    Box::leak(Box::new(()))
}

/// One entry of a sequence (`Seq`) whose state is `S`, on `On`.
pub struct Entry<S, On: ?Sized>(Box<dyn Run<S, On>>);

/// What a sequence asks of an entry.
trait Run<S, On: ?Sized> {
    /// Its next stage; none once it is done (or, for a child, before it is made).
    fn stage(&self) -> Option<&'static str>;
    /// Its stages left as it knows them now (a child's estimate before it is made).
    fn left(&self, s: &S) -> usize;
    /// The sequence reached it: a child is made.
    fn reach(&mut self, s: &mut S, on: &mut On);
    /// Run its next stage.
    fn step(&mut self, s: &mut S, on: &mut On);
    /// It is done: a child's end passes what it leaves to the state.
    fn end(&mut self, s: &mut S, on: &mut On);
}

/// A stage of the sequence's own, run until `run` says it is done, `left` its stages left until then.
struct Own<F, L> {
    name: &'static str,
    run: F,
    left: L,
    done: bool,
}

impl<S, On: ?Sized, F: FnMut(&mut S, &mut On) -> bool, L: Fn(&S) -> usize> Run<S, On> for Own<F, L> {
    fn stage(&self) -> Option<&'static str> {
        (!self.done).then_some(self.name)
    }
    fn left(&self, s: &S) -> usize {
        if self.done {
            0
        } else {
            (self.left)(s)
        }
    }
    fn reach(&mut self, _: &mut S, _: &mut On) {}
    fn step(&mut self, s: &mut S, on: &mut On) {
        self.done = (self.run)(s, on);
    }
    fn end(&mut self, _: &mut S, _: &mut On) {}
}

/// A child job `J`: `make` makes it when the sequence reaches it (none: nothing to do), `estimate` its stages before;
/// `reach` finds what it works on, and `end` takes it once done.
struct Child<S, On: ?Sized, J: Job, M, G, E> {
    make: Option<M>,
    estimate: G,
    job: Option<J>,
    reach: Reach<S, On, J::On>,
    end: Option<E>,
}

impl<S, On: ?Sized, J, M, G, E> Run<S, On> for Child<S, On, J, M, G, E>
where
    J: Job,
    M: FnOnce(&mut S, &mut On) -> Option<J>,
    G: Fn(&S) -> usize,
    E: FnOnce(&mut S, J, &mut On),
{
    fn stage(&self) -> Option<&'static str> {
        self.job.as_ref()?.stage()
    }
    fn left(&self, s: &S) -> usize {
        match (&self.make, &self.job) {
            (Some(_), _) => (self.estimate)(s),
            (None, Some(j)) => j.of() - j.at(),
            (None, None) => 0,
        }
    }
    fn reach(&mut self, s: &mut S, on: &mut On) {
        if let Some(make) = self.make.take() {
            self.job = make(s, on);
        }
    }
    fn step(&mut self, s: &mut S, on: &mut On) {
        if let Some(job) = self.job.as_mut() {
            job.step((self.reach)(s, on));
        }
    }
    fn end(&mut self, s: &mut S, on: &mut On) {
        if let (Some(job), Some(end)) = (self.job.take(), self.end.take()) {
            end(s, job, on);
        }
    }
}

impl<S: 'static, On: ?Sized + 'static> Entry<S, On> {
    /// A stage of the sequence's own, named `name`, that runs `run` once.
    pub fn stage(name: &'static str, run: impl FnOnce(&mut S, &mut On) + 'static) -> Entry<S, On> {
        let mut run = Some(run);
        Entry::repeat(
            name,
            move |s, on| {
                if let Some(run) = run.take() {
                    run(s, on);
                }
                true
            },
            |_| 1,
        )
    }

    /// A stage of the sequence's own, named `name`, run again and again (`run`) until it says it is done (a loop in
    /// slices), `left` its stages left until then as it knows them.
    pub fn repeat(
        name: &'static str,
        run: impl FnMut(&mut S, &mut On) -> bool + 'static,
        left: impl Fn(&S) -> usize + 'static,
    ) -> Entry<S, On> {
        Entry(Box::new(Own { name, run, left, done: false }))
    }

    /// A child job made when the sequence reaches it (`make`, from the state the entries before it left; none: nothing
    /// to do), `estimate` its stages before; run on what `reach` finds; `end` takes it once done.
    pub fn later<J: Job + 'static>(
        make: impl FnOnce(&mut S, &mut On) -> Option<J> + 'static,
        estimate: impl Fn(&S) -> usize + 'static,
        reach: Reach<S, On, J::On>,
        end: impl FnOnce(&mut S, J, &mut On) + 'static,
    ) -> Entry<S, On> {
        Entry(Box::new(Child { make: Some(make), estimate, job: None, reach, end: Some(end) }))
    }

    /// The child job `job`, made already (`later`).
    pub fn job<J: Job + 'static>(job: J, reach: Reach<S, On, J::On>, end: impl FnOnce(&mut S, J, &mut On) + 'static) -> Entry<S, On> {
        let left = job.of() - job.at();
        Entry::later(move |_, _| Some(job), move |_| left, reach, end)
    }
}

/// A job as a sequence of entries (the module's doc): its state `S`, its entries in order, each with a tag `T` its
/// parent reads (`tag`), the next entry, and the stages done. Between two stages the next entry has a stage to run
/// (`pass`), or none is left.
pub struct Seq<S, On: ?Sized, T = ()> {
    state: S,
    entries: Vec<(T, Entry<S, On>)>,
    next: usize,
    at: usize,
}

impl<S: 'static, On: ?Sized + 'static> Seq<S, On> {
    /// The sequence of `entries` from the state `state`, begun on `on` (`tagged`).
    pub fn new(state: S, entries: Vec<Entry<S, On>>, on: &mut On) -> Seq<S, On> {
        Seq::tagged(state, entries.into_iter().map(|e| ((), e)).collect(), on)
    }
}

impl<S, On: ?Sized, T> Seq<S, On, T> {
    /// The sequence of the tagged `entries` from the state `state`, begun on `on`: the entries reached before its first
    /// stage are passed (`pass`).
    pub fn tagged(state: S, entries: Vec<(T, Entry<S, On>)>, on: &mut On) -> Seq<S, On, T> {
        let mut seq = Seq { state, entries, next: 0, at: 0 };
        seq.pass(on);
        seq
    }

    /// The tag of the next entry; none once done.
    pub fn tag(&self) -> Option<&T> {
        self.entries.get(self.next).map(|e| &e.0)
    }

    /// The state.
    pub fn state(&self) -> &S {
        &self.state
    }

    /// The state, the sequence done or not.
    pub fn into_state(self) -> S {
        self.state
    }

    /// Reach the entries from the next on (a child is made) and end those with no stage left, up to one with a stage.
    fn pass(&mut self, on: &mut On) {
        while let Some((_, Entry(e))) = self.entries.get_mut(self.next) {
            e.reach(&mut self.state, on);
            if e.stage().is_some() {
                return;
            }
            e.end(&mut self.state, on);
            self.next += 1;
        }
    }
}

impl<S, On: ?Sized, T> Job for Seq<S, On, T> {
    type On = On;

    fn stage(&self) -> Option<&'static str> {
        self.entries.get(self.next)?.1 .0.stage()
    }

    fn step(&mut self, on: &mut On) {
        let Some((_, Entry(e))) = self.entries.get_mut(self.next) else { return };
        e.step(&mut self.state, on);
        self.at += 1;
        self.pass(on);
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.at + self.entries[self.next..].iter().map(|(_, Entry(e))| e.left(&self.state)).sum::<usize>()
    }
}

/// `Job` for a type `$t` that is its sequence (its one field, a `Seq` on `$on`).
#[macro_export]
macro_rules! sequence_job {
    ($t:ty, $on:ty) => {
        impl $crate::job::Job for $t {
            type On = $on;
            fn stage(&self) -> Option<&'static str> {
                self.0.stage()
            }
            fn step(&mut self, on: &mut $on) {
                self.0.step(on)
            }
            fn at(&self) -> usize {
                self.0.at()
            }
            fn of(&self) -> usize {
                self.0.of()
            }
        }
    };
}
