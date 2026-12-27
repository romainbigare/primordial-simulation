//! A new island as a job (`pcore::job::Seq`): its ground, the stages of its terrain's samples (`SeedSamples`), its
//! cells, its starting state and the planet's air it stands in, so the live page's worker can listen to the page while
//! the island is made. `ew run`, the page and the tests make an island with this one job (`terrain::new_island` runs
//! it straight through).

use crate::chemistry::chemistry0;
use crate::start::{balance, ground_on, Start};
use crate::terrain::{coarse_low, island, island_terrain};
use pcore::job::{Entry, Job, Seq};
use pcore::space::samples::SeedSamples;
use pcore::space::square::Square;
use pcore::space::terrain::{Shape, Terrain};
use pcore::{Config, World};

/// Reduced islands accumulate deposits for twice as long between scheduled terrain builds.
const REDUCED_BUILD_FACTOR: u64 = 2;

/// How an island groups its squares into simulation cells at creation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cells {
    /// Keep land in squares and merge whole air blocks of distant open liquid.
    Standard,
    /// Merge uniform regions, preserving shores, channels and sharp terrain changes.
    Adaptive,
}

impl Cells {
    /// The saved leaves of an island fully specify its grid. A layout identical to the standard grid
    /// can use the same reference routes, regardless of how the island was made.
    pub fn of(w: &World) -> Cells {
        let standard = coarse_low(w.seed, w.map.samples(), &w.terrain, &w.cfg);
        if w.map.leaves() == standard.leaves() {
            Cells::Standard
        } else {
            Cells::Adaptive
        }
    }
}

/// A new island of `size` squares (across, down) from a seed with the large shape `shape` (`space::rises`; `ew run` and
/// the page draw it from the seed unless one rise is asked for) and the settings `cfg`, its rows between the latitudes
/// `Config::lat_south` and `lat_north`, its low ground away from land in coarse cells, as a job: the island's ground
/// ("island": its squares and its terrain), the stages of the terrain's samples (`SeedSamples`, a job of its own; one
/// terrain, so its worn samples are found once), its simulation cells ("cells", `Cells`), the world on them
/// ("ground": chemistry 0, ground, bed and air, `start::ground_on`), its soil
/// ("start soil", `Start::soil`), its starting liquid ("start liquid", `Start::liquid`), at balance with the air with
/// the way its cells face ("balance", `start::balance`); and where `planet`, the world standing in the planet's air
/// ("air", `planet::stand`).
pub struct NewIsland(Seq<Making, ()>, bool);

pcore::sequence_job!(NewIsland, ());

/// What a new island has made so far: its squares and its terrain, its cells, the world on them and what it lacks to
/// start (`start::Start`).
#[derive(Default)]
struct Making {
    squares: Option<Square>,
    terrain: Option<Terrain>,
    map: Option<Square>,
    world: Option<Box<World>>,
    start: Option<Box<Start>>,
}

/// What a stage finds before the stage that makes it.
const NOT_MADE: &str = "each stage finds what the one before it made";

/// The island's terrain, which its samples' job works on.
fn terrain<'a>(m: &'a mut Making, _: &'a mut ()) -> &'a mut Terrain {
    m.terrain.as_mut().expect(NOT_MADE)
}

/// The world made so far.
fn world(m: &mut Making) -> &mut World {
    m.world.as_deref_mut().expect(NOT_MADE)
}

impl NewIsland {
    /// The job of the island (the type's doc).
    pub fn new(seed: u64, size: (usize, usize), shape: Shape, cfg: Config, planet: bool) -> NewIsland {
        Self::on(seed, island(size.0, size.1), shape, cfg, planet)
    }

    /// Build an island on its chosen grid. Reduced detail also doubles the interval between terrain rebuilds.
    pub fn on(seed: u64, squares: Square, shape: Shape, cfg: Config, planet: bool) -> NewIsland {
        Self::with_cells(seed, squares, shape, cfg, planet, Cells::Standard)
    }

    /// Choose the permanent cells after terrain wear and before allocating matter or life.
    pub fn with_cells(seed: u64, squares: Square, shape: Shape, mut cfg: Config, planet: bool, cells: Cells) -> NewIsland {
        if squares.is_reduced() {
            cfg.build_years *= REDUCED_BUILD_FACTOR;
        }
        let lat = (cfg.lat_south, cfg.lat_north);
        let samples = SeedSamples::stages(&squares, lat);
        let phys = cfg.phys;
        let mut entries = vec![
            Entry::stage("island", move |m: &mut Making, _: &mut ()| {
                m.terrain = Some(island_terrain(seed, shape, &phys));
            }),
            Entry::later(
                move |m: &mut Making, _: &mut ()| {
                    let (squares, terrain) = (m.squares.as_ref().expect(NOT_MADE), m.terrain.as_mut().expect(NOT_MADE));
                    Some(SeedSamples::new(seed, squares, lat, terrain))
                },
                move |_| samples,
                terrain,
                |_, _, _| {},
            ),
            Entry::stage("cells", {
                let cfg = cfg.clone();
                move |m: &mut Making, _: &mut ()| {
                    let (squares, terrain) = (m.squares.take().expect(NOT_MADE), m.terrain.as_ref().expect(NOT_MADE));
                    m.map = Some(match cells {
                        Cells::Standard => coarse_low(seed, squares, terrain, &cfg),
                        Cells::Adaptive => crate::adaptive::cells(seed, squares, terrain, &cfg),
                    });
                }
            }),
            Entry::stage("ground", move |m: &mut Making, _: &mut ()| {
                let (chem, init) = chemistry0();
                let (map, terrain) = (m.map.take().expect(NOT_MADE), m.terrain.take().expect(NOT_MADE));
                let (world, start) = ground_on(seed, map, terrain, (chem, &init), cfg);
                (m.world, m.start) = (Some(Box::new(world)), Some(Box::new(start)));
            }),
            Entry::stage("start soil", |m: &mut Making, _: &mut ()| {
                let start = m.start.take().expect(NOT_MADE);
                start.soil(world(m));
                m.start = Some(start);
            }),
            Entry::stage("start liquid", |m: &mut Making, _: &mut ()| m.start.take().expect(NOT_MADE).liquid(world(m))),
            Entry::stage("balance", |m: &mut Making, _: &mut ()| balance(world(m))),
        ];
        if planet {
            entries.push(Entry::stage("air", |m: &mut Making, _: &mut ()| crate::planet::stand(world(m))));
        }
        NewIsland(Seq::new(Making { squares: Some(squares), ..Making::default() }, entries, &mut ()), false)
    }

    /// Use air that has crossed high inland ground as the subtropical boundary source.
    pub fn continental(mut self) -> Self {
        self.1 = true;
        self
    }

    /// The island made; panics before the job is done.
    pub fn world(self) -> World {
        let done = self.0.stage().is_none();
        match (done, self.0.into_state().world) {
            (true, Some(w)) => {
                let mut w = *w;
                if self.1 {
                    if w.planet.is_none() {
                        crate::planet::stand(&mut w);
                    }
                    crate::planet::continental(&mut w);
                }
                w
            }
            _ => panic!("the island is made only when its job is done"),
        }
    }
}
