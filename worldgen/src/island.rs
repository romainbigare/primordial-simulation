//! A new island as a job (`pcore::job::Job`): its ground, the stages of its terrain's samples (`SeedSamples`), its
//! cells, its starting state and the planet's air it stands in, so the live page's worker can listen to the page while
//! the island is made. `ew run`, the page and the tests make an island with this one job (`terrain::new_island` runs
//! it straight through).

use crate::chemistry::chemistry0;
use crate::start::{balance, ground_on, Start};
use crate::terrain::{coarse_low, island, island_ground};
use pcore::job::Job;
use pcore::space::samples::SeedSamples;
use pcore::space::square::Square;
use pcore::space::terrain::{Shape, Terrain};
use pcore::{Config, World};

/// What the job has made so far.
enum Made {
    Nothing,
    /// the island's squares and its terrain, its worn samples under way (`SeedSamples`)
    Samples(Square, Terrain, Box<SeedSamples>),
    /// the island's squares and its terrain, its worn samples found (`Terrain::samples`)
    Ground(Square, Terrain),
    /// its cells (`coarse_low`) and its terrain
    Cells(Square, Terrain),
    /// the world on them, and what it lacks to start (`start::Start`)
    Started(Box<World>, Box<Start>),
    /// the world
    World(Box<World>),
}

/// A stage of a new island.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Makes {
    /// the island's ground: its squares and its terrain, then the stages of the terrain's samples (`SeedSamples`)
    Terrain,
    /// its low ground away from land in coarse cells (`terrain::coarse_low`)
    Cells,
    /// the world on them: chemistry 0, ground, bed and air (`start::ground_on`)
    Ground,
    /// its soil (`Start::soil`)
    Soil,
    /// its starting liquid (`Start::liquid`)
    Liquid,
    /// its liquid at balance with the air and the way its cells face (`start::balance`)
    Balance,
    /// the world stands in the planet's air (`planet::stand`)
    Air,
}

/// A new island of `size` squares (across, down) from a seed with the large shape `shape` (`space::rises`; `ew run` and
/// the page draw it from the seed unless one rise is asked for) and the settings `cfg`, its rows between the latitudes
/// `Config::lat_south` and `lat_north`, its low ground away from land in coarse cells: terrain, chemistry 0, ground,
/// liquid and air; standing in the planet's air where `planet`. One terrain, so its worn samples are found once.
pub struct NewIsland {
    seed: u64,
    size: (usize, usize),
    shape: Shape,
    cfg: Config,
    stages: Vec<Makes>,
    next: usize,
    at: usize,
    made: Made,
}

impl NewIsland {
    /// The job of the island (the type's doc).
    pub fn new(seed: u64, size: (usize, usize), shape: Shape, cfg: Config, planet: bool) -> NewIsland {
        let mut stages = vec![Makes::Terrain, Makes::Cells, Makes::Ground, Makes::Soil, Makes::Liquid, Makes::Balance];
        stages.extend(planet.then_some(Makes::Air));
        NewIsland { seed, size, shape, cfg, stages, next: 0, at: 0, made: Made::Nothing }
    }

    /// The latitudes of the island's rows.
    fn lat(&self) -> (f64, f64) {
        (self.cfg.lat_south, self.cfg.lat_north)
    }

    /// The island made; panics before the job is done.
    pub fn world(self) -> World {
        match (self.next == self.stages.len(), self.made) {
            (true, Made::World(w)) => *w,
            _ => panic!("the island is made only when its job is done"),
        }
    }
}

impl Job for NewIsland {
    type On = ();

    fn stage(&self) -> Option<&'static str> {
        if let Made::Samples(_, _, job) = &self.made {
            return job.stage();
        }
        self.stages.get(self.next).map(|s| match s {
            Makes::Terrain => "island",
            Makes::Cells => "cells",
            Makes::Ground => "ground",
            Makes::Soil => "soil",
            Makes::Liquid => "liquid",
            Makes::Balance => "balance",
            Makes::Air => "air",
        })
    }

    fn step(&mut self, _: &mut ()) {
        let Some(&stage) = self.stages.get(self.next) else { return };
        let (seed, lat) = (self.seed, self.lat());
        self.at += 1;
        self.made = match (stage, std::mem::replace(&mut self.made, Made::Nothing)) {
            (Makes::Terrain, Made::Nothing) => {
                let (squares, terrain) = island_ground(seed, self.size, self.shape, &self.cfg.phys);
                let job = Box::new(SeedSamples::new(seed, &squares, lat));
                Made::Samples(squares, terrain, job)
            }
            (Makes::Terrain, Made::Samples(squares, mut terrain, mut job)) => {
                job.step(&mut terrain);
                if job.stage().is_some() {
                    Made::Samples(squares, terrain, job)
                } else {
                    Made::Ground(squares, terrain)
                }
            }
            (Makes::Cells, Made::Ground(squares, terrain)) => Made::Cells(coarse_low(seed, squares, &terrain, &self.cfg), terrain),
            (Makes::Ground, Made::Cells(map, terrain)) => {
                let (chem, init) = chemistry0();
                let (world, start) = ground_on(seed, map, terrain, (chem, &init), self.cfg.clone());
                Made::Started(Box::new(world), Box::new(start))
            }
            (Makes::Soil, Made::Started(mut w, start)) => {
                start.soil(&mut w);
                Made::Started(w, start)
            }
            (Makes::Liquid, Made::Started(mut w, start)) => {
                start.liquid(&mut w);
                Made::World(w)
            }
            (Makes::Balance, Made::World(mut w)) => {
                balance(&mut w);
                Made::World(w)
            }
            (Makes::Air, Made::World(mut w)) => {
                crate::planet::stand(&mut w);
                Made::World(w)
            }
            _ => unreachable!("each stage finds what the one before it made"),
        };
        // (The island's ground is made while its samples are under way.)
        self.next += usize::from(!matches!(self.made, Made::Samples(..)));
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        // (Before the island's ground is made, its samples' stages as a job of its squares would know them.)
        let left = self.stages.len() - self.next;
        self.at
            + match &self.made {
                Made::Nothing => SeedSamples::new(self.seed, &island(self.size.0, self.size.1), self.lat()).of() + left,
                Made::Samples(_, _, job) => job.of() - job.at() + left - 1,
                _ => left,
            }
    }
}
