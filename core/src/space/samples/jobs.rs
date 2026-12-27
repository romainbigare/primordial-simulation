//! The terrain's samples found as jobs (`job::Job`, handover.md 7.3): the seed's (`SeedSamples`) and those of a
//! version of the relief (`samples::built`), their long loops in slices. Each job's end keeps what it found with the
//! terrain it runs on (`Terrain::samples`, `Terrain::built` then find it), so nothing reads samples half found; those
//! calls run the same jobs straight through on a copy of the terrain where nothing is kept, and keep what it found.

use super::build::{grid_of, leaf_at};
use super::coarse::coarsen;
use super::found::{Found, Ground};
use super::Samples;
use crate::job::{nothing, slices, Entry, Seq};
use crate::space::dunes;
use crate::space::grid::Grid;
use crate::space::rises::Lift;
use crate::space::square::Square;
use crate::space::strata::Strata;
use crate::space::terrain::{Place, Shape, Terrain, SAMPLE_DEPTH};
use crate::space::tree::BLOCK;
use crate::space::wear::{noise_grid, Worn};
use crate::space::wearing::Wear;
use crate::space::Leaf;
use std::sync::Arc;

/// The points of the noise's grid a slice of the noise's read takes (`Terrain::sample`, `Strata::at`): about 25 ms in
/// the page's worker.
const NOISE_SLICE: usize = 1 << 14;
/// The samples a slice of the read of the bodies' rims takes (`Strata::rim`): about 15 ms in the page's worker.
const RIM_SLICE: usize = 1 << 16;

/// The samples of a map for `seed` (its rows between latitudes `lat`, `Samples`) as the seed gives them, as a job
/// (`job::Seq`). The ground is made at the finest spacing (`SAMPLE_DEPTH`): the island's rises ("rises",
/// `Terrain::lift`); the noise's heights (`Terrain::sample`) at the centres of the samples of the grid the wear reads it
/// on (`wear::noise_grid`), with the folds of the bed's layers and its bodies (`Strata::at`, "noise"), and the bodies'
/// rims at each sample (`Strata::rim`, "rims"), each read in slices; the wear (`wearing::Wear`, a job of its own) with
/// the open low ground held; then the flood over the worn ground from all the open low ground, the closed basins too
/// shallow to hold a pond graded (`ponds::grade`), the area that drains through each sample, and the ponds
/// (`found::Found`, a job of its own). Where the map's spacing is coarser, the ground is then read at it
/// (`coarse::coarsen`) and its ways found again. The last stage keeps the samples with the terrain the job runs on
/// (`Terrain::samples`), which is the one they were made for ("keep").
pub struct SeedSamples(Seq<SeedRead, Terrain>);

crate::sequence_job!(SeedSamples, Terrain);

/// What the seed's samples' job reads and finds as it goes: the seed, the map whose samples are wanted, the one the
/// ground is made on (the same squares at the finest spacing), its latitudes, the grid of the latter's samples and the
/// area of a sample of each row, m², the noise's grid (`by` samples a side to one); the rises, the noise and the rims
/// read so far; the ground worn; the samples found last; and those kept.
struct SeedRead {
    seed: u64,
    wanted: Square,
    map: Square,
    lat: (f64, f64),
    grid: Grid,
    rows: Vec<f64>,
    by: usize,
    lift: Option<Lift>,
    strata: Option<Strata>,
    noise: [Vec<f64>; 3],
    rim: Vec<f64>,
    worn: Option<Worn>,
    found: Option<Samples>,
    kept: Option<Arc<Samples>>,
}

impl SeedSamples {
    /// The seed's samples of `map` for `seed` (the type's doc), begun on the terrain `t`.
    pub fn new(seed: u64, map: &Square, lat: (f64, f64), t: &mut Terrain) -> SeedSamples {
        let made = made_on(map);
        let (grid, rows, _) = grid_of(&made, lat);
        let by = noise_grid(&grid);
        let read = SeedRead {
            seed,
            wanted: map.clone(),
            map: made,
            lat,
            grid,
            rows,
            by,
            lift: None,
            strata: Some(Strata::of(seed, &t.makes)),
            noise: Default::default(),
            rim: Vec::new(),
            worn: None,
            found: None,
            kept: None,
        };
        let mut entries = vec![
            Entry::stage("rises", |r: &mut SeedRead, t: &mut Terrain| r.lift = Some(t.lift(r.seed, &r.map))),
            Entry::repeat("noise", SeedRead::noise, |r| slices(r.points() - r.noise[0].len(), NOISE_SLICE)),
            Entry::repeat("rims", SeedRead::rims, |r| slices(r.grid.n() - r.rim.len(), RIM_SLICE)),
            Entry::later(
                |r: &mut SeedRead, t: &mut Terrain| {
                    let [rise, fold, body] = std::mem::take(&mut r.noise);
                    let (strata, rim) = (r.strata.take().expect("the bed"), std::mem::take(&mut r.rim));
                    Some(Wear::new(r.seed, &r.grid, (r.by, rise), (fold, [body, rim], strata), t.channel))
                },
                |r| Wear::stages(&r.grid, r.by),
                nothing,
                |r, wear, _| r.worn = Some(wear.worn()),
            ),
            Entry::later(
                |r: &mut SeedRead, t: &mut Terrain| {
                    let mut worn = r.worn.take().expect("the ground worn");
                    let draws = t.draws(r.seed, r.grid.n());
                    let dune = if t.shape == Shape::Dunes { dunes::deposit(r.seed, &r.grid, &mut worn, &draws) } else { Vec::new() };
                    let ground =
                        Ground { make: worn.make, loose: worn.loose, settled: worn.settled, age: worn.age, dune, books: worn.books };
                    let (of, ways) = ((r.grid.clone(), r.rows.clone()), (draws, t.channel));
                    Some(Found::new((r.seed, r.map.sample_depth()), of, (worn.h, worn.open, true), (ground, None), ways))
                },
                |r| Found::stages(r.grid.n()),
                nothing,
                |r, found, _| r.found = Some(found.samples()),
            ),
        ];
        if map.coarse_ground() {
            entries.push(Entry::later(
                |r: &mut SeedRead, t: &mut Terrain| {
                    let fine = r.found.take().expect("the samples of the ground as made");
                    let (grid, rows, _) = grid_of(&r.wanted, r.lat);
                    let draws = t.draws(r.seed, grid.n());
                    let (h, open, ground) = coarsen(&r.grid, &grid, &fine, &draws);
                    let ways = (draws, t.channel);
                    Some(Found::new((r.seed, r.wanted.sample_depth()), (grid, rows), (h, open, false), (ground, None), ways))
                },
                |r| Found::stages(grid_of(&r.wanted, r.lat).0.n()),
                nothing,
                |r, found, _| r.found = Some(found.samples()),
            ));
        }
        entries.push(Entry::stage("keep", |r: &mut SeedRead, t: &mut Terrain| {
            r.kept = Some(t.keep_seed(r.found.take().expect("the samples found")));
        }));
        SeedSamples(Seq::new(read, entries, t))
    }

    /// The stages of the job of the seed's samples of `map` (its rows between latitudes `lat`) before it begins.
    pub fn stages(map: &Square, lat: (f64, f64)) -> usize {
        let (grid, _, _) = grid_of(&made_on(map), lat);
        let by = noise_grid(&grid);
        let points = (grid.across / by) * (grid.down / by);
        let again = if map.coarse_ground() { Found::stages(grid_of(map, lat).0.n()) } else { 0 };
        1 + slices(points, NOISE_SLICE) + slices(grid.n(), RIM_SLICE) + Wear::stages(&grid, by) + Found::stages(grid.n()) + again + 1
    }

    /// The samples found and kept; panics before the job is done.
    pub fn samples(self) -> Arc<Samples> {
        self.0.into_state().kept.expect("the samples are found only when their job is done")
    }
}

/// The map the ground of `map`'s samples is made on: its squares and cells, read at the finest spacing.
fn made_on(map: &Square) -> Square {
    map.clone().sampled(SAMPLE_DEPTH)
}

impl SeedRead {
    /// The points of the noise's grid.
    fn points(&self) -> usize {
        (self.grid.across / self.by) * (self.grid.down / self.by)
    }

    /// The place of point `k` of the noise's grid: the centre of its leaf, `by` samples a side.
    fn place(&self, k: usize) -> Place {
        let (sample, wide) = (self.map.sample_depth(), self.grid.across / self.by);
        let (side, depth) = (BLOCK >> sample, sample - self.by.trailing_zeros() as u8);
        let leaf = Leaf { x: (k % wide) as u64 * side * self.by as u64, y: (k / wide) as u64 * side * self.by as u64, depth };
        self.map.place_of(&leaf, self.lat.0, self.lat.1).1
    }

    /// The next slice of the noise's read on the terrain `t`, under the rises: whether it is all read.
    fn noise(&mut self, t: &mut Terrain) -> bool {
        let (from, points) = (self.noise[0].len(), self.points());
        let lift = self.lift.as_ref().expect("the rises");
        let strata = self.strata.as_ref().expect("the bed");
        let read = crate::par::map_n((points - from).min(NOISE_SLICE), crate::par::UNCOUNTED, |i| {
            let place = self.place(from + i);
            let (height, cap) = t.sample(self.seed, &self.map, lift, place);
            (height, strata.at(self.seed, &self.map, place, cap))
        });
        let [rise, fold, body] = &mut self.noise;
        for (r, (f, b)) in read {
            rise.push(r);
            fold.push(f);
            body.push(b);
        }
        rise.len() == points
    }

    /// The next slice of the read of the bodies' rims: whether they are all read.
    fn rims(&mut self, _: &mut Terrain) -> bool {
        let (from, (south, north), (seed, map)) = (self.rim.len(), self.lat, (self.seed, &self.map));
        let place = |k: usize| map.place_of(&leaf_at(self.grid.across, k, map.sample_depth()), south, north).1;
        let read =
            crate::par::map_n((self.grid.n() - from).min(RIM_SLICE), crate::par::UNCOUNTED, |i| Strata::rim(seed, map, place(from + i)));
        self.rim.extend(read);
        self.rim.len() == self.grid.n()
    }
}
