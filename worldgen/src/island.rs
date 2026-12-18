//! A new island as a job (`pcore::job::Job`): its ground, its cells, its starting state and the planet's air it stands
//! in, each a stage, so the live page's worker can listen to the page while the island is made. `ew run`, the page and
//! the tests make an island with this one job (`terrain::new_island` runs it straight through).

use crate::chemistry::chemistry0;
use crate::terrain::{build_on, coarse_low, island_ground};
use pcore::job::Job;
use pcore::space::square::Square;
use pcore::space::terrain::{Shape, Terrain};
use pcore::{Config, World};

/// What the job has made so far.
enum Made {
    Nothing,
    /// the island's squares and its terrain, its worn samples found (`Terrain::samples`)
    Ground(Square, Terrain),
    /// its cells (`coarse_low`) and its terrain
    Cells(Square, Terrain),
    /// the world
    World(Box<World>),
}

/// A stage of a new island.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Makes {
    /// the island's ground: its squares and its terrain, and the terrain's samples worn (`space::wear`), the long one
    Terrain,
    /// its low ground away from land in coarse cells (`terrain::coarse_low`)
    Cells,
    /// the world on them: chemistry 0, ground, liquid and air (`terrain::build_on`)
    Ground,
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
    at: usize,
    made: Made,
}

impl NewIsland {
    /// The job of the island (the type's doc).
    pub fn new(seed: u64, size: (usize, usize), shape: Shape, cfg: Config, planet: bool) -> NewIsland {
        let mut stages = vec![Makes::Terrain, Makes::Cells, Makes::Ground];
        stages.extend(planet.then_some(Makes::Air));
        NewIsland { seed, size, shape, cfg, stages, at: 0, made: Made::Nothing }
    }

    /// The island made; panics before the job is done.
    pub fn world(self) -> World {
        match (self.at == self.stages.len(), self.made) {
            (true, Made::World(w)) => *w,
            _ => panic!("the island is made only when its job is done"),
        }
    }
}

impl Job for NewIsland {
    type On = ();

    fn stage(&self) -> Option<&'static str> {
        self.stages.get(self.at).map(|s| match s {
            Makes::Terrain => "terrain",
            Makes::Cells => "cells",
            Makes::Ground => "ground",
            Makes::Air => "air",
        })
    }

    fn step(&mut self, _: &mut ()) {
        let Some(&stage) = self.stages.get(self.at) else { return };
        let (seed, lat) = (self.seed, (self.cfg.lat_south, self.cfg.lat_north));
        self.made = match (stage, std::mem::replace(&mut self.made, Made::Nothing)) {
            (Makes::Terrain, Made::Nothing) => {
                let (squares, terrain) = island_ground(seed, self.size, self.shape, &self.cfg.phys);
                terrain.samples(seed, &squares, lat);
                Made::Ground(squares, terrain)
            }
            (Makes::Cells, Made::Ground(squares, terrain)) => Made::Cells(coarse_low(seed, squares, &terrain, &self.cfg), terrain),
            (Makes::Ground, Made::Cells(map, terrain)) => {
                let (chem, init) = chemistry0();
                Made::World(Box::new(build_on(seed, map, terrain, (chem, &init), self.cfg.clone())))
            }
            (Makes::Air, Made::World(mut w)) => {
                crate::planet::stand(&mut w);
                Made::World(w)
            }
            _ => unreachable!("each stage finds what the one before it made"),
        };
        self.at += 1;
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.stages.len()
    }
}
