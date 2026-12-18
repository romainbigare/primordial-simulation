//! The terrain's samples found as jobs (`job::Job`, handover.md 7.3): the seed's (`SeedSamples`) and those of a
//! version of the relief (`BuiltSamples`), their long loops in slices. Each job's end keeps what it found with the
//! terrain (`Terrain::samples`, `Terrain::built` then find it), so nothing reads samples half found; those calls run
//! the same jobs straight through where nothing is kept.

use super::build::{grid_of, laid_ground, leaf_at};
use super::found::{Found, Ground};
use super::Samples;
use crate::job::Job;
use crate::space::drain::open_from;
use crate::space::grid::Grid;
use crate::space::mantle::edited;
use crate::space::ponds::renumber;
use crate::space::relief::{self, Relief};
use crate::space::rises::Lift;
use crate::space::square::Square;
use crate::space::strata::Strata;
use crate::space::terrain::{Terrain, SAMPLE_DEPTH};
use crate::space::tree::BLOCK;
use crate::space::wear::{noise_grid, STAND_M};
use crate::space::wearing::{slices, Wear};
use crate::space::Leaf;
use std::sync::Arc;

/// The points of the noise's grid a slice of the noise's read takes (`Terrain::sample`, `Strata::at`): about 25 ms in
/// the page's worker.
const NOISE_SLICE: usize = 1 << 14;
/// The samples a slice of the read of the bodies' rims takes (`Strata::rim`): about 15 ms in the page's worker.
const RIM_SLICE: usize = 1 << 16;

/// The samples of `map` for `seed` (its rows between latitudes `lat`, `Samples`) as the seed gives them: the island's
/// rises (`Terrain::lift`); the noise's heights (`Terrain::sample`) at the centres of the samples of the grid the wear
/// reads it on (`wear::noise_grid`), with the folds of the bed's layers and its bodies (`Strata::at`), and the bodies'
/// rims at each sample (`Strata::rim`), each read in slices; the wear (`wearing::Wear`) with the open low ground held;
/// then the flood over the worn ground from all the open low ground, the closed basins too shallow to hold a pond
/// graded (`ponds::grade`), the area that drains through each sample, and the ponds (`found::Found`). Its end keeps
/// them with the terrain (`Terrain::samples`). Its stages read the terrain they are run on (`On`), which is the one it
/// was made for.
pub struct SeedSamples {
    seed: u64,
    map: Square,
    lat: (f64, f64),
    grid: Grid,
    rows: Vec<f64>,
    by: usize,
    part: Option<SeedPart>,
    at: usize,
}

/// Where the seed's samples stand.
enum SeedPart {
    /// the island's rises to find
    Rises,
    /// the noise read so far on its grid, under the rises: heights, folds and bodies
    Noise(Lift, [Vec<f64>; 3]),
    /// the bodies' rims read so far, after the noise
    Rims([Vec<f64>; 3], Vec<f64>),
    /// the wear under way
    Wear(Box<Wear>),
    /// the ways under way
    Found(Box<Found>),
    /// the samples found and kept
    Done(Arc<Samples>),
}

impl SeedSamples {
    /// The seed's samples of `map` for `seed` (the type's doc), none of them found yet.
    pub fn new(seed: u64, map: &Square, lat: (f64, f64)) -> SeedSamples {
        let (grid, rows, _) = grid_of(map, lat);
        let by = noise_grid(&grid);
        SeedSamples { seed, map: map.clone(), lat, grid, rows, by, part: Some(SeedPart::Rises), at: 0 }
    }

    /// Run the job to its end on the terrain `t`: the samples, kept.
    pub fn finish(mut self, t: &Terrain) -> Arc<Samples> {
        while self.stage().is_some() {
            self.advance(t);
        }
        match self.part {
            Some(SeedPart::Done(s)) => s,
            _ => unreachable!("a job with no stage left is done"),
        }
    }

    /// The points of the noise's grid.
    fn points(&self) -> usize {
        (self.grid.across / self.by) * (self.grid.down / self.by)
    }

    /// The place of point `k` of the noise's grid: the centre of its leaf, `by` samples a side.
    fn place(&self, k: usize) -> crate::space::terrain::Place {
        let (side, wide) = (BLOCK >> SAMPLE_DEPTH, self.grid.across / self.by);
        let depth = SAMPLE_DEPTH - self.by.trailing_zeros() as u8;
        let leaf = Leaf { x: (k % wide) as u64 * side * self.by as u64, y: (k / wide) as u64 * side * self.by as u64, depth };
        self.map.place_of(&leaf, self.lat.0, self.lat.1).1
    }

    /// Run the next stage on the terrain `t`.
    fn advance(&mut self, t: &Terrain) {
        let (seed, map) = (self.seed, &self.map);
        let part = self.part.take().expect("the seed's samples' part");
        let done = matches!(part, SeedPart::Done(_));
        self.part = Some(match part {
            SeedPart::Rises => SeedPart::Noise(t.lift(seed, map), [Vec::new(), Vec::new(), Vec::new()]),
            SeedPart::Noise(lift, [mut rise, mut fold, mut body]) => {
                let (from, points) = (rise.len(), self.points());
                let read = crate::par::map_n((points - from).min(NOISE_SLICE), crate::par::UNCOUNTED, |i| {
                    let place = self.place(from + i);
                    (t.sample(seed, map, &lift, place), Strata::at(seed, map, place))
                });
                for (r, (f, b)) in read {
                    rise.push(r);
                    fold.push(f);
                    body.push(b);
                }
                if rise.len() < points {
                    SeedPart::Noise(lift, [rise, fold, body])
                } else {
                    SeedPart::Rims([rise, fold, body], Vec::new())
                }
            }
            SeedPart::Rims(noise, mut rim) => {
                let (from, (south, north)) = (rim.len(), self.lat);
                let place = |k: usize| map.place_of(&leaf_at(self.grid.across, k), south, north).1;
                rim.extend(crate::par::map_n((self.grid.n() - from).min(RIM_SLICE), crate::par::UNCOUNTED, |i| {
                    Strata::rim(seed, map, place(from + i))
                }));
                if rim.len() < self.grid.n() {
                    SeedPart::Rims(noise, rim)
                } else {
                    let [rise, fold, body] = noise;
                    let strata = Strata::of(seed, &t.makes);
                    SeedPart::Wear(Box::new(Wear::new(seed, &self.grid, (self.by, rise), (fold, [body, rim], strata), t.channel)))
                }
            }
            SeedPart::Wear(mut wear) => {
                wear.step(&mut ());
                if wear.stage().is_some() {
                    SeedPart::Wear(wear)
                } else {
                    let worn = (*wear).worn();
                    let ground = Ground { make: worn.make, loose: worn.loose, settled: worn.settled, age: worn.age, books: worn.books };
                    let (of, ways) = ((self.grid.clone(), self.rows.clone()), (t.draws(seed, self.grid.n()), t.channel));
                    SeedPart::Found(Box::new(Found::new(seed, of, (worn.h, worn.open, true), (ground, None), ways)))
                }
            }
            SeedPart::Found(mut found) => {
                found.step(&mut ());
                if found.stage().is_some() {
                    SeedPart::Found(found)
                } else {
                    SeedPart::Done(t.keep_seed(found.samples()))
                }
            }
            done @ SeedPart::Done(_) => done,
        });
        self.at += usize::from(!done);
    }
}

impl Job for SeedSamples {
    type On = Terrain;

    fn stage(&self) -> Option<&'static str> {
        Some(match self.part.as_ref()? {
            SeedPart::Rises => "rises",
            SeedPart::Noise(..) => "noise",
            SeedPart::Rims(..) => "rims",
            SeedPart::Wear(w) => w.stage()?,
            SeedPart::Found(f) => f.stage()?,
            SeedPart::Done(_) => return None,
        })
    }

    fn step(&mut self, t: &mut Terrain) {
        self.advance(t);
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        let (n, found) = (self.grid.n(), Found::stages(self.grid.n()));
        let (wear, rims) = (Wear::stages(&self.grid, self.by) + found, slices(n, RIM_SLICE));
        self.at
            + match self.part.as_ref().expect("the seed's samples' part") {
                SeedPart::Rises => 1 + slices(self.points(), NOISE_SLICE) + rims + wear,
                SeedPart::Noise(_, [rise, ..]) => slices(self.points() - rise.len(), NOISE_SLICE) + rims + wear,
                SeedPart::Rims(_, rim) => slices(n - rim.len(), RIM_SLICE) + wear,
                SeedPart::Wear(w) => w.of() - w.at() + found,
                SeedPart::Found(f) => f.of() - f.at(),
                SeedPart::Done(_) => 0,
            }
    }
}

/// The samples of `map` for `seed` (its rows between latitudes `lat`) as built from the relief `relief` (`Relief`) laid
/// over `years` since the start, which the job holds as it was when it was made (`Terrain::built`): the seed's first
/// where they are not kept (`SeedSamples`); how the cells' offsets raise them (`relief::lift`, kept for the offsets);
/// their heights (`relief::heights`), their open low ground (`drain::open_from`) and their laid ground (`laid_ground`);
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
    /// the lift to find over the seed's samples
    Lift(Arc<Samples>),
    /// the heights, open low ground and laid ground over the seed's samples, lifted
    Laid(Arc<Samples>, Arc<relief::Lift>),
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
    /// those kept for the version where it has them; else the lift.
    fn after_seed(&self, t: &Terrain, s0: Arc<Samples>) -> BuiltPart {
        if self.relief.version == 0 || self.relief.offset.is_empty() {
            return BuiltPart::Done(s0);
        }
        match t.kept_built(self.seed, self.relief.version) {
            Some(b) => BuiltPart::Done(b),
            None => BuiltPart::Lift(s0),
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
            BuiltPart::Lift(s0) => {
                let lift = t.lift_of(&s0, &self.map, r);
                BuiltPart::Laid(s0, lift)
            }
            BuiltPart::Laid(s0, lift) => {
                let h = relief::heights(&s0, r, &lift);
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
            BuiltPart::Lift(_) => "lift",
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
                BuiltPart::Seed(job) => job.of() - job.at() + 3 + found,
                BuiltPart::Lift(_) => 3 + found,
                BuiltPart::Laid(..) => 2 + found,
                BuiltPart::Found(f) => f.of() - f.at() + 1,
                BuiltPart::Edited(_) => 1,
                BuiltPart::Done(_) => 0,
            }
    }
}
