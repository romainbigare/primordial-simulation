//! The terrain's samples found as jobs (`job::Job`, handover.md 7.3): the seed's (`SeedSamples`) and those of a
//! version of the relief (`samples::built`), their long loops in slices. Each job's end keeps what it found with the
//! terrain (`Terrain::samples`, `Terrain::built` then find it), so nothing reads samples half found; those calls run
//! the same jobs straight through where nothing is kept.

use super::build::{grid_of, leaf_at};
use super::found::{Found, Ground};
use super::Samples;
use crate::job::Job;
use crate::space::grid::Grid;
use crate::space::rises::Lift;
use crate::space::square::Square;
use crate::space::strata::Strata;
use crate::space::terrain::{Terrain, SAMPLE_DEPTH};
use crate::space::tree::BLOCK;
use crate::space::wear::noise_grid;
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
    pub(super) fn advance(&mut self, t: &Terrain) {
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
