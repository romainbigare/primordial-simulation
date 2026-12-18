//! The build of the terrain's samples from what the running world's load laid (laws.md 1.3): every `build_years`
//! years, at a year's start, the samples stand at the seed's heights with the relief laid on them (`space::relief`),
//! each cell's at its ground; the ways, the ponds and the wetness index are found again over them
//! (`Terrain::built`), and with them each cell's ground as liquid stands on it (`curve`), the bodies, the key samples
//! of the load and their rooms (`bodies::Bodies::of`). First the load piled at the mouths since the last build is laid
//! out as lobes (`lay`): the only matter a build moves. What a cell's parts of the bodies held follows each part's pond
//! (`held`), and the state of the ground nodes is found again; the places of the ponds' list no pond holds are dropped
//! there where they are too many (`Samples::compact_keys`). After edits shaped the ground the same is done at once,
//! without the lobes and keeping every number (`reshape`). Each is a job of its steps (`Rebuild`).

mod lay;
mod ponds;

use super::{bodies::Bodies, close, curve, ground_now, open, scratch::Holding, Scratch};
use crate::job::{counted, stages_of, step_part, Job};
use crate::space::samples::{BuiltSamples, Samples};
use crate::World;
use std::sync::Arc;

/// Cells a stage that works cell by cell takes at most (`Step::Offsets`, `Step::Curves`): a slice of a rebuild's work
/// that keeps a stage short in a browser's worker.
const SLICE_CELLS: usize = 256;

/// Is a build of the samples due at the world's time now: a year's start, every `Config::build_years` years (none at the
/// start)?
pub fn due(w: &World) -> bool {
    let cal = w.cfg.calendar();
    let year = w.time / cal.year;
    w.time.is_multiple_of(cal.year) && year > 0 && year.is_multiple_of(w.cfg.build_years)
}

/// Build the samples anew (the module's doc): the job `Rebuild::build` straight through.
pub fn build(w: &mut World) {
    Rebuild::build(w).run(w);
}

/// The samples built anew after edits shaped the relief (`Relief::due`, `World::settle`): the job `Rebuild::reshape`
/// straight through.
pub fn reshape(w: &mut World) {
    Rebuild::reshape(w).run(w);
}

/// A step of a rebuild of the samples (`Rebuild`).
#[derive(Clone, Copy, Debug, PartialEq)]
enum Step {
    /// Flow's working memory taken out of the world, and the mouths of the load piled since the last build
    /// (`lay::Piles::of`)
    Mouths,
    /// the lobes the mouths lay, a stage each of their job (`lay::Piles::lobes`)
    Lobes,
    /// what the lobes laid, on the relief and by cell (`lay::Piles::lay`), and the ponds' list compacted
    Laid,
    /// the offsets over the samples the lobes join (`lay::offsets`) of the cells from this one on, `SLICE_CELLS` of them
    /// at most
    Offsets(usize),
    /// Flow's working memory taken out of the world, and the slow-changing ground's caches found again
    /// (`scratch::refresh`: the bed an edit moved)
    SlowGround,
    /// the version of the relief moves (`Relief::version`), then its samples are built, a stage each of their job
    /// (`World::samples_job`, which keeps them for `World::terrain_samples`)
    Samples,
    /// the curves of the cells from this one on, `SLICE_CELLS` of them at most (`curve::update`)
    Curves(usize),
    /// the bodies, the pond each pond came from (`ponds::came_from`) and what each cell's parts hold
    /// (`ponds::held_by_pond`)
    Bodies,
    /// the state of the ground nodes (`ground_now`)
    Ground,
    /// the discharge carried onto the new ways (`ponds::reroute`), and the lifts the new samples make paid by the outside
    Reroute,
    /// the lifts and falls booked and Flow's working memory back in the world, then the ground the cells' plants root in
    /// and the way they face (`after`)
    Book,
}

impl Step {
    fn name(self) -> &'static str {
        match self {
            Step::Mouths => "mouths",
            Step::Lobes => "lobes",
            Step::Laid => "laid",
            Step::Offsets(_) => "offsets",
            Step::SlowGround => "slow ground",
            Step::Samples => "samples",
            Step::Curves(_) => "curves",
            Step::Bodies => "bodies",
            Step::Ground => "ground",
            Step::Reroute => "reroute",
            Step::Book => "book",
        }
    }
}

/// A rebuild of the samples as a job (`job::Job`): a build (`Rebuild::build`) or a reshape (`Rebuild::reshape`), its
/// steps in order (`Step`). Flow's working memory is out of the world from its first step to its last, as `flow::with`
/// holds it over its work (`open`, `close`), so the lifts and falls of the whole rebuild are booked once, at its end;
/// what passes from one step to the next stays in the job (`Carried`).
pub struct Rebuild {
    steps: Vec<Step>,
    at: usize,
    /// Flow's working memory while the job is under way
    flow: Option<Scratch>,
    carried: Carried,
}

/// What passes from one step of a rebuild to the next.
#[derive(Default)]
struct Carried {
    /// the samples before the rebuild
    old: Option<Arc<Samples>>,
    /// the load piled at the mouths, and its lobes (a build's)
    piles: lay::Piles,
    /// the ponds of each cell's parts of the bodies before, and what they held
    was: (Vec<Vec<u32>>, Vec<Holding>),
    /// the pond of the samples before each new pond came from (`ponds::came_from`)
    from: Vec<u32>,
    /// the build of the new version's samples (`Step::Samples`), from its first stage on
    samples: Option<BuiltSamples>,
}

/// What a step that reads Flow's working memory finds before the first step took it out of the world.
const NOT_OPEN: &str = "a rebuild's first step opens Flow";

impl Rebuild {
    /// The build of world `w`'s samples (the module's doc).
    pub fn build(w: &World) -> Rebuild {
        let offsets = slices(w).map(Step::Offsets);
        Rebuild::of(w, [Step::Mouths, Step::Lobes, Step::Laid].into_iter().chain(offsets), [])
    }

    /// The samples built anew after edits shaped the relief: as a build, but no lobes are laid, no build of the years is
    /// counted (`Relief::builds`; only the samples' version moves) and the cells' offsets stay those of the last build
    /// (found here only where there was none); the caches of the slow-changing ground are found again first. An edit
    /// moves a cell's ground and its samples' mean by the same volume, so its offset stays, to within the rounding of
    /// the areas, and the samples move only where edits shaped them. What the new samples lift or lower of the matter
    /// of the cells (where in a cell it lies) is the edits' work: the outside node pays it, not the cells' heat
    /// (`book_by`), so the outside pays all an edit changes of the potential energy (`World::cross` paid for its matter
    /// as the cells stood before).
    pub fn reshape(w: &World) -> Rebuild {
        Rebuild::of(w, [Step::SlowGround], [Step::Reroute])
    }

    /// The stages done and of the whole rebuild, the lobes' and the samples' counted by their own once begun
    /// (`job::counted`).
    fn counted(&self) -> [usize; 2] {
        let passed = |step: Step| self.steps[..self.at].contains(&step);
        let lobes = self.carried.piles.lobing().map(|job| (stages_of(job), passed(Step::Lobes)));
        let samples = self.carried.samples.as_ref().map(|job| (stages_of(job), passed(Step::Samples)));
        counted(self.steps.len(), self.at, lobes.into_iter().chain(samples))
    }

    /// The steps `first`, then those of every rebuild, then `last`, then the booking.
    fn of(w: &World, first: impl IntoIterator<Item = Step>, last: impl IntoIterator<Item = Step>) -> Rebuild {
        let mut steps: Vec<Step> = first.into_iter().collect();
        steps.push(Step::Samples);
        steps.extend(slices(w).map(Step::Curves));
        steps.extend([Step::Bodies, Step::Ground]);
        steps.extend(last);
        steps.push(Step::Book);
        Rebuild { steps, at: 0, flow: None, carried: Carried::default() }
    }
}

impl Job for Rebuild {
    type On = World;

    fn stage(&self) -> Option<&'static str> {
        let step = self.steps.get(self.at)?;
        Some(match (step, self.carried.piles.lobing(), &self.carried.samples) {
            (Step::Lobes, Some(job), _) => job.stage().unwrap_or("lobes"),
            (Step::Samples, _, Some(job)) => job.stage().unwrap_or("samples"),
            _ => step.name(),
        })
    }

    fn step(&mut self, w: &mut World) {
        let Some(&step) = self.steps.get(self.at) else { return };
        self.at += 1;
        match step {
            Step::Mouths => {
                let s = self.flow.insert(open(w, true));
                let old = w.terrain_samples();
                self.carried.piles = lay::Piles::of(w, s, &old);
                self.carried.old = Some(old);
            }
            Step::SlowGround => {
                let n = w.mesh.cells().n();
                if w.relief.offset.len() != n {
                    w.relief.offset = lay::offsets(w, 0..n);
                }
                let s = self.flow.insert(open(w, true));
                super::scratch::refresh(w, s);
                self.carried.old = Some(w.terrain_samples());
            }
            Step::Lobes => {
                let old = self.carried.old.clone().expect("the samples before");
                // (The step stays the next one until the lobes' job is done.)
                if self.carried.piles.lobes(w, &old) {
                    self.at -= 1;
                }
            }
            Step::Samples => {
                let s = self.flow.as_mut().expect(NOT_OPEN);
                if self.carried.samples.is_none() {
                    self.carried.samples = Some(self.carried.version(w, s));
                }
                let job = self.carried.samples.as_mut().expect("the samples' job");
                // (The step stays the next one until the samples' job is done.)
                if step_part(job, &mut w.terrain) {
                    self.at -= 1;
                }
            }
            Step::Book => {
                close(w, self.flow.take().expect(NOT_OPEN));
                after(w);
            }
            step => self.carried.run(w, self.flow.as_mut().expect(NOT_OPEN), step),
        }
    }

    fn at(&self) -> usize {
        self.counted()[0]
    }

    fn of(&self) -> usize {
        self.counted()[1]
    }
}

impl Carried {
    /// The relief's version moved on `w` and the ponds each cell's parts held kept from Flow's working memory `s`: the
    /// job that builds the new version's samples (`World::samples_job`).
    fn version(&mut self, w: &mut World, s: &mut Scratch) -> BuiltSamples {
        w.relief.version += 1;
        w.relief.due = false;
        let ponds = s.curves.iter().map(|c| c.ponds().iter().map(|p| p.pond).collect()).collect();
        self.was = (ponds, std::mem::take(&mut s.state.held));
        w.samples_job()
    }

    /// Run the step `step` between the first and the last (`Step`) on `w` and Flow's working memory `s`.
    fn run(&mut self, w: &mut World, s: &mut Scratch, step: Step) {
        let old = self.old.clone().expect("the samples before");
        match step {
            Step::Laid => {
                self.piles.lay(w, s, &old);
                w.relief.built = w.relief.laid.clone();
                w.relief.builds += 1;
                w.relief.ponds = old.compact_keys(&w.relief.ponds);
            }
            Step::Offsets(first) => {
                let cells = slice(w, first);
                w.relief.offset.resize(w.mesh.cells().n(), 0.0);
                let offsets = lay::offsets(w, cells.clone());
                w.relief.offset[cells].copy_from_slice(&offsets);
            }
            Step::Curves(first) => curve::update(w, s, &old, slice(w, first)),
            Step::Bodies => {
                s.bodies = Bodies::of(w, &s.curves);
                let new = w.terrain_samples();
                w.relief.ponds = new.pond_keys(&w.relief.ponds);
                self.from = ponds::came_from(&old, &new);
                let (was, held) = std::mem::take(&mut self.was);
                s.state.held = ponds::held_by_pond(s, &self.from, (&was, held));
            }
            Step::Ground => ground_now(w, s, true),
            Step::Reroute => {
                let full = ponds::spilling(w, s);
                ponds::reroute(w, (&old, &w.terrain_samples()), (&self.from, &full));
                super::book_by(w, s, Some(crate::store::Boundary::Outside));
            }
            Step::Mouths | Step::Lobes | Step::SlowGround | Step::Samples | Step::Book => unreachable!("these steps run in `step`"),
        }
    }
}

/// The first cell of each slice of world `w`'s cells (`SLICE_CELLS`).
fn slices(w: &World) -> impl Iterator<Item = usize> {
    (0..w.mesh.cells().n()).step_by(SLICE_CELLS)
}

/// The cells of the slice from cell `first` on.
fn slice(w: &World, first: usize) -> std::ops::Range<usize> {
    first..(first + SLICE_CELLS).min(w.mesh.cells().n())
}

/// The ground the cells' plants root in and the way they face, from the samples as built.
fn after(w: &mut World) {
    w.loose_bins = crate::cover::loose_bins(w);
    w.rise_south = w.rise_at_build();
}
