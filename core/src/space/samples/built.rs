//! The samples of a version of the relief found as a job (`BuiltSamples`, handover.md 7.3; the seed's: `jobs`). Its
//! end keeps them with the terrain (`Terrain::built` then finds them), so nothing reads samples half found.

use super::build::{grid_of, laid_ground};
use super::found::Found;
use super::jobs::SeedSamples;
use super::Samples;
use crate::job::Job;
use crate::space::drain::open_from;
use crate::space::grid::Grid;
use crate::space::lift::{self, heights, Lifting};
use crate::space::mantle::edited;
use crate::space::ponds::renumber;
use crate::space::relief::Relief;
use crate::space::square::Square;
use crate::space::terrain::Terrain;
use crate::space::wear::STAND_M;
use std::sync::Arc;

/// The samples of `map` for `seed` (its rows between latitudes `lat`) as built from the relief `relief` (`Relief`) laid
/// over `years` since the start, which the job holds as it was when it was made (`Terrain::built`): the seed's first
/// where they are not kept (`SeedSamples`); how the cells' offsets raise them (`lift::Lifting`, a blur a stage, kept for the offsets);
/// their heights (`lift::heights`), their open low ground (`drain::open_from`) and their laid ground (`laid_ground`);
/// the flood over them found again (`found::Found`; no grading: it would move ground the books do not know); and the
/// loose ground where edits shaped a sample (`mantle::edited`) and the ponds numbered after those the relief keeps
/// (`ponds::renumber`). Its end keeps them with the terrain for the relief's version, where `Terrain::built` and
/// `World::terrain_samples` find them. Its stages read the terrain they are run on (`On`), which is the one it was made
/// for: a shell runs it on its world's terrain between its own stages (`World::samples_job`).
pub struct BuiltSamples {
    seed: u64,
    map: Square,
    grid: Grid,
    rows: Vec<f64>,
    relief: Relief,
    years: f64,
    part: Option<BuiltPart>,
    at: usize,
}

/// Where the samples of a version stand.
enum BuiltPart {
    /// the seed's samples under way
    Seed(Box<SeedSamples>),
    /// the lift under way over the seed's samples
    Lift(Arc<Samples>, Box<Lifting>),
    /// the heights, open low ground and laid ground over the seed's samples, lifted
    Laid(Arc<Samples>, Arc<lift::Lift>),
    /// the ways under way
    Found(Box<Found>),
    /// the edited loose ground and the ponds' numbers to find
    Edited(Box<Samples>),
    /// the samples found and kept
    Done(Arc<Samples>),
}

impl BuiltSamples {
    /// The samples of the relief `relief` laid over `years` (the type's doc) on the terrain `t`: none left to find where
    /// `t` keeps them.
    pub fn new(t: &Terrain, seed: u64, map: &Square, lat: (f64, f64), relief: &Relief, years: f64) -> BuiltSamples {
        let (grid, rows, _) = grid_of(map, lat);
        let mut job = BuiltSamples { seed, map: map.clone(), grid, rows, relief: relief.clone(), years, part: None, at: 0 };
        job.part = Some(match t.kept_seed(seed) {
            Some(s0) => job.after_seed(t, s0),
            None => BuiltPart::Seed(Box::new(SeedSamples::new(seed, map, lat))),
        });
        job
    }

    /// Run the job to its end on the terrain `t`: the samples, kept.
    pub fn finish(mut self, t: &Terrain) -> Arc<Samples> {
        while self.stage().is_some() {
            self.advance(t);
        }
        match self.part {
            Some(BuiltPart::Done(s)) => s,
            _ => unreachable!("a job with no stage left is done"),
        }
    }

    /// What follows the seed's samples `s0` on the terrain `t`: they are the samples where there was no build (no
    /// version, or a relief of no cells' offsets: a world put back to before its first build, `Terrain::rename_built`);
    /// those kept for the version where it has them; else the lift, where it is not kept for the offsets.
    fn after_seed(&self, t: &Terrain, s0: Arc<Samples>) -> BuiltPart {
        let r = &self.relief;
        if r.version == 0 || r.offset.is_empty() {
            return BuiltPart::Done(s0);
        }
        match (t.kept_built(self.seed, r.version), t.kept_lift(&r.offset)) {
            (Some(b), _) => BuiltPart::Done(b),
            (None, Some(lift)) => BuiltPart::Laid(s0, lift),
            (None, None) => {
                let lifting = Lifting::new(&s0, &self.map, r);
                BuiltPart::Lift(s0, Box::new(lifting))
            }
        }
    }

    /// Run the next stage on the terrain `t`.
    fn advance(&mut self, t: &Terrain) {
        let (seed, r, grid) = (self.seed, &self.relief, &self.grid);
        let part = self.part.take().expect("the built samples' part");
        let done = matches!(part, BuiltPart::Done(_));
        self.part = Some(match part {
            BuiltPart::Seed(mut job) => {
                job.advance(t);
                if job.stage().is_some() {
                    BuiltPart::Seed(job)
                } else {
                    self.after_seed(t, job.finish(t))
                }
            }
            BuiltPart::Lift(s0, mut lifting) => {
                if lifting.step(&s0) {
                    BuiltPart::Lift(s0, lifting)
                } else {
                    let lift = t.keep_lift(lifting.end(&s0));
                    BuiltPart::Laid(s0, lift)
                }
            }
            BuiltPart::Laid(s0, lift) => {
                let h = heights(&s0, r, &lift);
                let open = open_from(grid, &h, STAND_M, &s0.open_samples());
                let ground = laid_ground(&s0, r, self.years);
                // (The wetness index is found again where it can differ from that of the samples last built, or the
                // seed's.)
                let was = t.kept_any_built(seed).unwrap_or(s0);
                let (of, ways) = ((grid.clone(), self.rows.clone()), (t.draws(seed, grid.n()), t.channel));
                BuiltPart::Found(Box::new(Found::new(seed, of, (h, open, false), (ground, Some(was)), ways)))
            }
            BuiltPart::Found(mut found) => {
                found.step(&mut ());
                if found.stage().is_some() {
                    BuiltPart::Found(found)
                } else {
                    BuiltPart::Edited(Box::new(found.samples()))
                }
            }
            BuiltPart::Edited(mut s) => {
                for (k, _) in r.shaped.some() {
                    [s.loose[k], s.settled[k]] = edited(grid, k, (&|j| s.h[j], s.up[k]), (s.loose[k], s.settled[k]), &|j| r.shaped[j]);
                }
                renumber(&mut s.pond, &mut s.ponds, &r.ponds);
                s.shaped = r.shaped.iter().copied().collect();
                BuiltPart::Done(t.keep_built(r.version, *s))
            }
            done @ BuiltPart::Done(_) => done,
        });
        self.at += usize::from(!done);
    }
}

impl Job for BuiltSamples {
    type On = Terrain;

    fn stage(&self) -> Option<&'static str> {
        Some(match self.part.as_ref()? {
            BuiltPart::Seed(job) => job.stage()?,
            BuiltPart::Lift(..) => "lift",
            BuiltPart::Laid(..) => "laid",
            BuiltPart::Found(f) => f.stage()?,
            BuiltPart::Edited(_) => "edited",
            BuiltPart::Done(_) => return None,
        })
    }

    fn step(&mut self, t: &mut Terrain) {
        self.advance(t);
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        let found = Found::stages(self.grid.n());
        self.at
            + match self.part.as_ref().expect("the built samples' part") {
                BuiltPart::Seed(job) => job.of() - job.at() + Lifting::STAGES + 2 + found,
                BuiltPart::Lift(_, l) => l.left() + 2 + found,
                BuiltPart::Laid(..) => 2 + found,
                BuiltPart::Found(f) => f.of() - f.at() + 1,
                BuiltPart::Edited(_) => 1,
                BuiltPart::Done(_) => 0,
            }
    }
}
