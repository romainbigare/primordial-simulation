//! The samples of a version of the relief found as a job (`BuiltSamples`, handover.md 7.3; the seed's: `jobs`). Its
//! end keeps them with the terrain it runs on (`Terrain::built` then finds them), so nothing reads samples half found.

use super::build::{grid_of, laid_ground};
use super::found::{Found, Ground};
use super::jobs::SeedSamples;
use super::Samples;
use crate::job::{nothing, same, Entry, Seq};
use crate::space::drain::open_from;
use crate::space::grid::Grid;
use crate::space::lift::{heights, Lift, Lifting};
use crate::space::mantle::edited;
use crate::space::ponds::renumber;
use crate::space::relief::Relief;
use crate::space::square::Square;
use crate::space::terrain::Terrain;
use crate::space::wear::STAND_M;
use std::sync::Arc;

/// The samples of `map` for `seed` (its rows between latitudes `lat`) as built from the relief `relief` (`Relief`) laid
/// over `years` since the start, which the job holds as it was when it was made (`Terrain::built`), as a job
/// (`job::Seq`): the seed's first where they are not kept (`SeedSamples`, a job of its own); how the cells' offsets
/// raise them ("lift", `lift::Lifting`, a blur a stage, kept for the offsets); their heights ("relief heights",
/// `lift::heights`), their open low ground ("open low", `drain::open_from`) and their laid ground ("laid ground",
/// `laid_ground`); the flood over them found again (`found::Found`, a job of its own; no grading: it would move ground
/// the books do not know); and the loose ground where edits shaped a sample (`mantle::edited`) and the ponds numbered
/// after those the relief keeps (`ponds::renumber`, "edited"). Where the relief has no version built from the running
/// world (a relief of no cells' offsets too: a world put back to before its first build, `Terrain::rename_built`) they
/// are the seed's; where the terrain keeps those of its version, they are those. Its end keeps them with the terrain it
/// runs on, which is the one it was made for, for the relief's version, where `Terrain::built` and
/// `World::terrain_samples` find them: a shell runs it on its world's terrain between its own stages
/// (`World::samples_job`).
pub struct BuiltSamples(Seq<BuiltRead, Terrain>);

crate::sequence_job!(BuiltSamples, Terrain);

/// What the job of a version's samples reads and finds as it goes: the seed, the map, its samples' grid and the area of
/// a sample of each row, m², the relief and the years it was laid over; the seed's samples, the lift under way and
/// found, the heights, open low ground and ground laid; the samples whose ways are found; and the samples found and
/// kept.
struct BuiltRead {
    seed: u64,
    map: Square,
    grid: Grid,
    rows: Vec<f64>,
    relief: Relief,
    years: f64,
    s0: Option<Arc<Samples>>,
    lifting: Option<Lifting>,
    lift: Option<Arc<Lift>>,
    laid: (Vec<f64>, Vec<bool>, Option<Ground>),
    found: Option<Samples>,
    samples: Option<Arc<Samples>>,
}

/// What a stage that reads the seed's samples finds before they are found.
const NO_SEED: &str = "the seed's samples come first";

impl BuiltSamples {
    /// The samples of the relief `relief` laid over `years` (the type's doc), begun on the terrain `t`: none left to
    /// find where `t` keeps them.
    pub fn new(t: &mut Terrain, seed: u64, map: &Square, lat: (f64, f64), relief: &Relief, years: f64) -> BuiltSamples {
        let (grid, rows, _) = grid_of(map, lat);
        let (s0, r) = (t.kept_seed(seed, map.sample_depth()), relief);
        let seeded = r.version == 0 || r.offset.is_empty();
        let kept = if seeded { s0.clone() } else { t.kept_built(seed, r.version, map.sample_depth()) };
        let (lift, laid) = (t.kept_lift(&r.offset, grid.n()), (Vec::new(), Vec::new(), None));
        let read = BuiltRead {
            seed,
            map: map.clone(),
            grid,
            rows,
            relief: r.clone(),
            years,
            s0,
            lifting: None,
            lift,
            laid,
            found: None,
            samples: kept,
        };
        let mut entries = Vec::new();
        if read.samples.is_none() {
            if read.s0.is_none() {
                entries.push(Entry::job(SeedSamples::new(seed, map, lat, t), same, move |b: &mut BuiltRead, job: SeedSamples, _| {
                    let s0 = job.samples();
                    b.samples = seeded.then(|| s0.clone());
                    b.s0 = Some(s0);
                }));
            }
            if !seeded {
                entries.extend(BuiltSamples::version(read.lift.is_none()));
            }
        }
        BuiltSamples(Seq::new(read, entries, t))
    }

    /// The stages that follow the seed's samples where the relief has a version built from the running world (the
    /// type's doc): the lift where it is not kept (`lift`).
    fn version(lift: bool) -> Vec<Entry<BuiltRead, Terrain>> {
        let mut entries = Vec::new();
        if lift {
            entries.push(Entry::repeat("lift", BuiltRead::lift, |b| b.lifting.as_ref().map_or(Lifting::STAGES, Lifting::left)));
        }
        entries.extend([
            Entry::stage("relief heights", |b: &mut BuiltRead, _: &mut Terrain| {
                let (s0, lift) = (b.s0.as_deref().expect(NO_SEED), b.lift.as_deref().expect("the lift"));
                b.laid.0 = heights(s0, &b.relief, lift);
            }),
            Entry::stage("open low", |b: &mut BuiltRead, _: &mut Terrain| {
                let s0 = b.s0.as_deref().expect(NO_SEED);
                b.laid.1 = open_from(&b.grid, &b.laid.0, STAND_M, &s0.open_samples());
            }),
            Entry::stage("laid ground", |b: &mut BuiltRead, _: &mut Terrain| {
                b.laid.2 = Some(laid_ground(b.s0.as_deref().expect(NO_SEED), &b.relief, b.years));
            }),
            Entry::later(
                |b: &mut BuiltRead, t: &mut Terrain| {
                    let (h, open, ground) = std::mem::take(&mut b.laid);
                    // (The wetness index is found again where it can differ from that of the samples last built, or the
                    // seed's.)
                    let was = t.kept_any_built(b.seed, b.map.sample_depth()).or_else(|| b.s0.clone()).expect(NO_SEED);
                    let (of, ways) = ((b.grid.clone(), b.rows.clone()), (t.draws(b.seed, b.grid.n()), t.channel));
                    Some(Found::new(
                        (b.seed, b.map.sample_depth()),
                        of,
                        (h, open, false),
                        (ground.expect("the laid ground"), Some(was)),
                        ways,
                    ))
                },
                |b| Found::stages(b.grid.n()),
                nothing,
                |b, found, _| b.found = Some(found.samples()),
            ),
            Entry::stage("edited", |b: &mut BuiltRead, t: &mut Terrain| {
                let (mut s, r, grid) = (b.found.take().expect("the ways found"), &b.relief, &b.grid);
                for (k, _) in r.shaped.some() {
                    [s.loose[k], s.settled[k]] = edited(grid, k, (&|j| s.h[j], s.up[k]), (s.loose[k], s.settled[k]), &|j| r.shaped[j]);
                }
                renumber(&mut s.pond, &mut s.ponds, &r.ponds);
                s.shaped = r.shaped.iter().copied().collect();
                b.samples = Some(t.keep_built(r.version, s));
            }),
        ]);
        entries
    }

    /// The stages of the job of a version's samples of `map` (its rows between latitudes `lat`) on the terrain `t`,
    /// for a relief of the cells' offsets `offset` (none: offsets not known yet, whose lift it keeps none of): the
    /// seed's where `t` keeps none (`SeedSamples::stages`), the lift where it keeps none for those offsets, the
    /// heights, the open low ground, the laid ground, the ways and the edited ground.
    pub fn stages(t: &Terrain, map: &Square, lat: (f64, f64), offset: Option<&[f64]>) -> usize {
        let seed = if t.kept_seed(t.seed, map.sample_depth()).is_some() { 0 } else { SeedSamples::stages(map, lat) };
        let lift = if offset.is_some_and(|o| t.kept_lift(o, grid_of(map, lat).0.n()).is_some()) { 0 } else { Lifting::STAGES };
        seed + lift + 4 + Found::stages(grid_of(map, lat).0.n())
    }

    /// The samples found and kept; panics before the job is done.
    pub fn samples(self) -> Arc<Samples> {
        self.0.into_state().samples.expect("the samples are found only when their job is done")
    }
}

impl BuiltRead {
    /// The next blur of the lift over the seed's samples (`Lifting`, begun at its first): whether it is done, and then
    /// kept with the terrain `t` for the offsets.
    fn lift(&mut self, t: &mut Terrain) -> bool {
        let s0 = self.s0.as_deref().expect(NO_SEED);
        let lifting = self.lifting.get_or_insert_with(|| Lifting::new(s0, &self.map, &self.relief));
        if lifting.step(s0) {
            return false;
        }
        let lifting = self.lifting.take().expect("the lift under way");
        self.lift = Some(t.keep_lift(lifting.end(s0)));
        true
    }
}
